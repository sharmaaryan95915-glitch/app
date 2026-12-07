"""Admin: staff login, overview dashboard, analytics, exports, staff, audit log, settings."""

from __future__ import annotations

import csv
import io
from collections import Counter as Tally
from datetime import datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...db import get_db, utcnow
from ...i18n import LANGUAGES
from ...models import (
    AnalyticsEvent,
    AppInstall,
    Application,
    ApplicationEvent,
    AuditLog,
    Conversation,
    Customer,
    Lender,
    LenderClick,
    Notification,
    StaffUser,
    Ticket,
)
from ...schemas import SETTING_MODELS, SettingIn, StaffCreate, StaffLoginIn, StaffPatch
from ...security import (
    ROLE_PERMISSIONS,
    ROLES,
    client_ip,
    create_token,
    current_staff,
    has_perm,
    hash_password,
    mask_email,
    mask_phone,
    require,
    verify_password,
)
from ...serializers import iso, staff_view
from ...services import agent
from ...services.common import (
    DEFAULT_SETTINGS,
    IST,
    all_settings,
    audit,
    get_setting,
    set_setting,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])
DB = Annotated[AsyncSession, Depends(get_db)]
Staff = Annotated[StaffUser, Depends(current_staff)]

ALL_PERMS = sorted({p for perms in ROLE_PERMISSIONS.values() for p in perms if p != "*"} | {"staff", "settings"})
OFFER_STATUSES = ("offers_ready", "redirected", "applied", "approved", "disbursed", "rejected")
CLICKED_STATUSES = ("redirected", "applied", "approved", "disbursed", "rejected")


def perms_for(role: str) -> list[str]:
    return ALL_PERMS if "*" in ROLE_PERMISSIONS.get(role, set()) else sorted(ROLE_PERMISSIONS.get(role, set()))


def day_key(dt: datetime) -> str:
    return dt.astimezone(IST).strftime("%Y-%m-%d")


def day_range(days: int) -> list[str]:
    today = utcnow().astimezone(IST).date()
    return [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]


# ---------------------------------------------------------------- auth
@router.post("/auth/login")
async def staff_login(body: StaffLoginIn, request: Request, db: DB) -> dict:
    staff = (await db.execute(select(StaffUser).where(StaffUser.email == body.email.strip().lower()))).scalar_one_or_none()
    if staff is None or not staff.is_active or not verify_password(body.password, staff.password_hash):
        await audit(db, actor_type="staff", actor_id=None, actor_name=body.email[:120], action="login_failed",
                    ip=client_ip(request))
        await db.commit()
        raise HTTPException(401, "Wrong email or password")
    staff.last_login_at = utcnow()
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="login", ip=client_ip(request))
    await db.commit()
    return {"token": create_token(staff.id, "staff", {"role": staff.role}), "staff": staff_view(staff),
            "permissions": perms_for(staff.role)}


@router.get("/me")
async def staff_me(staff: Staff) -> dict:
    return {"staff": staff_view(staff), "permissions": perms_for(staff.role)}


# ---------------------------------------------------------------- overview
@router.get("/overview")
async def overview(db: DB, staff: Annotated[StaffUser, Depends(require("dashboard"))],
                   days: int = Query(30, ge=1, le=365)) -> dict:
    now = utcnow()
    since = now - timedelta(days=days)
    labels = day_range(days)

    installs = (await db.execute(select(AppInstall.first_open_at, AppInstall.platform).where(AppInstall.first_open_at >= since))).all()
    customers = (await db.execute(select(Customer.created_at, Customer.is_guest).where(Customer.created_at >= since,
                                                                                         Customer.status != "merged"))).all()
    apps = (await db.execute(select(Application).where(Application.created_at >= since))).scalars().all()
    clicks = (await db.execute(select(LenderClick).where(LenderClick.created_at >= since))).scalars().all()
    tickets_open = (await db.execute(select(Ticket).where(Ticket.status.in_(("open", "in_progress", "waiting_customer")))))\
        .scalars().all()
    notes = (await db.execute(select(Notification.channel, Notification.status, Notification.clicked_at, Notification.template)
                              .where(Notification.created_at >= since, Notification.template != "otp"))).all()
    conv_counts = dict((await db.execute(select(Conversation.status, func.count()).group_by(Conversation.status))).all())

    started = len(apps)
    complete = sum(1 for a in apps if a.progress_pct >= 90 or a.status not in ("draft", "in_progress", "expired"))
    consented = sum(1 for a in apps if a.consent_share)
    offers_shown = sum(1 for a in apps if a.status in OFFER_STATUSES)
    no_offers = sum(1 for a in apps if a.status == "no_offers")
    to_lender = sum(1 for a in apps if a.status in CLICKED_STATUSES)
    disbursed_apps = sum(1 for a in apps if a.status == "disbursed")
    open_apps = [a for a in apps if a.status in ("draft", "in_progress")]
    stuck = [a for a in open_apps if (now - a.last_activity_at) > timedelta(minutes=30)]

    funnel = [
        {"key": "installs", "label": "App installs", "value": len(installs)},
        {"key": "started", "label": "Applications started", "value": started},
        {"key": "complete", "label": "Details complete", "value": complete},
        {"key": "consent", "label": "Consent given", "value": consented},
        {"key": "offers", "label": "Offers shown", "value": offers_shown},
        {"key": "lender", "label": "Went to lender", "value": to_lender},
        {"key": "disbursed", "label": "Disbursed", "value": disbursed_apps},
    ]
    step_order = ["loan", "personal", "work", "credit", "review"]
    dropoff = Tally(a.current_step for a in stuck)

    series: dict[str, dict[str, int]] = {d: {"installs": 0, "started": 0, "offers": 0, "lender": 0} for d in labels}
    for (at, _platform) in installs:
        if (k := day_key(at)) in series:
            series[k]["installs"] += 1
    for a in apps:
        if (k := day_key(a.created_at)) in series:
            series[k]["started"] += 1
        if a.submitted_at and (k := day_key(a.submitted_at)) in series and a.status in OFFER_STATUSES:
            series[k]["offers"] += 1
    for c in clicks:
        if (k := day_key(c.created_at)) in series:
            series[k]["lender"] += 1

    disbursed_amount = sum(c.disbursed_amount or 0 for c in clicks if c.status == "disbursed")
    nudges_sent = sum(1 for n in notes if n.template.startswith("resume_") or n.template == "offers_ready")
    nudges_clicked = sum(1 for n in notes if (n.template.startswith("resume_") or n.template == "offers_ready") and n.clicked_at)
    sla_breached = sum(1 for t in tickets_open if t.sla_due_at and t.sla_due_at < now)

    return {
        "period_days": days,
        "kpis": {
            "installs": len(installs),
            "new_customers": sum(1 for c in customers),
            "registered_customers": sum(1 for c in customers if not c.is_guest),
            "applications_started": started,
            "offers_shown": offers_shown,
            "no_offers": no_offers,
            "went_to_lender": to_lender,
            "disbursed": disbursed_apps,
            "disbursed_amount": disbursed_amount,
            "completion_rate": round(100 * complete / started, 1) if started else 0,
            "stuck_now": len(stuck),
            "open_tickets": len(tickets_open),
            "sla_breached": sla_breached,
            "complaints_open": sum(1 for t in tickets_open if t.category in ("complaint", "grievance")),
            "conversations_waiting": int(conv_counts.get("escalated", 0)),
            "conversations_human": int(conv_counts.get("human", 0)),
            "nudges_sent": nudges_sent,
            "nudge_click_rate": round(100 * nudges_clicked / nudges_sent, 1) if nudges_sent else 0,
            "voice_share": round(100 * sum(1 for a in apps if "voice" in (a.channels_used or [])) / started, 1) if started else 0,
        },
        "funnel": funnel,
        "dropoff_by_step": [{"step": s, "count": dropoff.get(s, 0)} for s in step_order],
        "series": [{"date": d, **series[d]} for d in labels],
        "channels": dict(Tally(a.channel for a in apps)),
        "languages": dict(Tally(a.language for a in apps).most_common()),
        "purposes": dict(Tally(a.loan_purpose or "unknown" for a in apps).most_common()),
        "employment": dict(Tally(a.employment_type or "unknown" for a in apps).most_common()),
        "tiers": {f"Tier {k}" if k else "Unknown": v for k, v in Tally(a.city_tier for a in apps).most_common()},
        "top_cities": [{"city": c, "count": n} for c, n in Tally(a.city for a in apps if a.city).most_common(8)],
        "platforms": dict(Tally(p for _, p in installs)),
    }


@router.get("/live")
async def live_feed(db: DB, staff: Annotated[StaffUser, Depends(require("dashboard"))], limit: int = Query(25, le=100)) -> dict:
    rows = (await db.execute(select(ApplicationEvent, Application.ref_no, Application.city)
                             .join(Application, Application.id == ApplicationEvent.application_id)
                             .where(ApplicationEvent.type.not_in(("screen_view", "fields_updated")))
                             .order_by(ApplicationEvent.created_at.desc()).limit(limit))).all()
    return {"events": [{"id": e.id, "type": e.type, "step": e.step, "payload": e.payload, "ref_no": ref, "city": city,
                        "application_id": e.application_id, "at": iso(e.created_at)} for e, ref, city in rows]}


# ---------------------------------------------------------------- analytics
@router.get("/analytics/installs")
async def install_analytics(db: DB, staff: Annotated[StaffUser, Depends(require("dashboard"))],
                            days: int = Query(30, ge=1, le=365)) -> dict:
    since = utcnow() - timedelta(days=days)
    rows = (await db.execute(select(AppInstall).where(AppInstall.first_open_at >= since))).scalars().all()
    labels = day_range(days)
    by_day = {d: 0 for d in labels}
    for r in rows:
        if (k := day_key(r.first_open_at)) in by_day:
            by_day[k] += 1
    linked = sum(1 for r in rows if r.customer_id)
    with_app = 0
    if rows:
        ids = [r.customer_id for r in rows if r.customer_id]
        if ids:
            with_app = len(set((await db.execute(select(Application.customer_id).where(Application.customer_id.in_(ids)))).scalars().all()))
    active_7d = sum(1 for r in rows if r.last_open_at >= utcnow() - timedelta(days=7))
    return {
        "total": len(rows),
        "series": [{"date": d, "installs": by_day[d]} for d in labels],
        "platforms": dict(Tally(r.platform for r in rows)),
        "sources": dict(Tally(r.utm_source or "organic" for r in rows).most_common(10)),
        "campaigns": dict(Tally(r.utm_campaign for r in rows if r.utm_campaign).most_common(10)),
        "languages": dict(Tally(r.language or "unknown" for r in rows).most_common()),
        "app_versions": dict(Tally(r.app_version or "unknown" for r in rows).most_common(6)),
        "conversion": {"installs": len(rows), "signed_in": linked, "started_application": with_app},
        "active_last_7_days": active_7d,
    }


@router.get("/analytics/events")
async def event_analytics(db: DB, staff: Annotated[StaffUser, Depends(require("dashboard"))],
                          days: int = Query(7, ge=1, le=90)) -> dict:
    since = utcnow() - timedelta(days=days)
    rows = (await db.execute(select(AnalyticsEvent.name, func.count()).where(AnalyticsEvent.created_at >= since)
                             .group_by(AnalyticsEvent.name).order_by(func.count().desc()).limit(30))).all()
    errors = (await db.execute(select(ApplicationEvent.payload).where(ApplicationEvent.type == "field_error",
                                                                     ApplicationEvent.created_at >= since))).scalars().all()
    return {
        "events": [{"name": n, "count": c} for n, c in rows],
        "field_errors": dict(Tally((p or {}).get("field", "unknown") for p in errors).most_common(10)),
    }


# ---------------------------------------------------------------- exports
EXPORTS = ("applications", "customers", "tickets", "clicks", "installs")


@router.get("/exports/{kind}.csv")
async def export_csv(kind: str, request: Request, db: DB, staff: Annotated[StaffUser, Depends(require("exports"))],
                     days: int = Query(30, ge=1, le=3650)):
    if kind not in EXPORTS:
        raise HTTPException(404, "Unknown export")
    pii = has_perm(staff.role, "pii")
    since = utcnow() - timedelta(days=days)
    buf = io.StringIO()
    w = csv.writer(buf)
    if kind == "applications":
        w.writerow(["ref_no", "created_at", "status", "step", "progress_pct", "channel", "language", "purpose", "amount",
                    "employment", "monthly_income", "city", "state", "tier", "eligible_lenders", "best_offer",
                    "nudges_sent", "customer_phone"])
        rows = (await db.execute(select(Application, Customer.phone).join(Customer, Customer.id == Application.customer_id)
                                 .where(Application.created_at >= since).order_by(Application.created_at))).all()
        for a, phone in rows:
            w.writerow([a.ref_no, iso(a.created_at), a.status, a.current_step, a.progress_pct, a.channel, a.language,
                        a.loan_purpose, a.loan_amount, a.employment_type, a.monthly_income, a.city, a.state, a.city_tier,
                        a.eligible_count, a.best_offer_amount, a.nudge_count, phone if pii else mask_phone(phone)])
    elif kind == "customers":
        w.writerow(["id", "created_at", "name", "phone", "email", "guest", "language", "city", "state", "status"])
        rows = (await db.execute(select(Customer).where(Customer.created_at >= since, Customer.status != "merged")
                                 .order_by(Customer.created_at))).scalars().all()
        for c in rows:
            w.writerow([c.id, iso(c.created_at), c.name, c.phone if pii else mask_phone(c.phone),
                        c.email if pii else mask_email(c.email), c.is_guest, c.language, c.city, c.state, c.status])
    elif kind == "tickets":
        w.writerow(["ref_no", "created_at", "category", "priority", "status", "subject", "channel", "sla_due_at",
                    "resolved_at", "csat"])
        rows = (await db.execute(select(Ticket).where(Ticket.created_at >= since).order_by(Ticket.created_at))).scalars().all()
        for t in rows:
            w.writerow([t.ref_no, iso(t.created_at), t.category, t.priority, t.status, t.subject, t.channel,
                        iso(t.sla_due_at), iso(t.resolved_at), t.csat])
    elif kind == "clicks":
        w.writerow(["click_id", "created_at", "lender", "application_ref", "amount", "status", "source", "disbursed_amount"])
        rows = (await db.execute(select(LenderClick, Lender.name, Application.ref_no)
                                 .join(Lender, Lender.id == LenderClick.lender_id)
                                 .join(Application, Application.id == LenderClick.application_id)
                                 .where(LenderClick.created_at >= since).order_by(LenderClick.created_at))).all()
        for c, lname, ref in rows:
            w.writerow([c.id, iso(c.created_at), lname, ref, c.amount, c.status, c.status_source, c.disbursed_amount])
    else:
        w.writerow(["device_id", "first_open_at", "platform", "app_version", "language", "utm_source", "utm_medium",
                    "utm_campaign", "open_count", "signed_in"])
        rows = (await db.execute(select(AppInstall).where(AppInstall.first_open_at >= since)
                                 .order_by(AppInstall.first_open_at))).scalars().all()
        for r in rows:
            w.writerow([r.device_id[:8] + "…", iso(r.first_open_at), r.platform, r.app_version, r.language, r.utm_source,
                        r.utm_medium, r.utm_campaign, r.open_count, bool(r.customer_id)])
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="export",
                entity_type=kind, details={"days": days, "pii": pii}, ip=client_ip(request))
    await db.commit()
    filename = f"creditpaisa-{kind}-{utcnow().astimezone(IST):%Y%m%d}.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ---------------------------------------------------------------- staff
@router.get("/staff")
async def list_staff(db: DB, staff: Annotated[StaffUser, Depends(require("staff"))]) -> dict:
    rows = (await db.execute(select(StaffUser).order_by(StaffUser.created_at))).scalars().all()
    return {"staff": [staff_view(s) for s in rows], "roles": ROLES,
            "role_permissions": {r: perms_for(r) for r in ROLES}}


@router.post("/staff")
async def create_staff(body: StaffCreate, request: Request, db: DB,
                       staff: Annotated[StaffUser, Depends(require("staff"))]) -> dict:
    if body.role == "super_admin" and staff.role != "super_admin":
        raise HTTPException(403, "Only a super admin can create another super admin")
    exists = (await db.execute(select(StaffUser.id).where(StaffUser.email == body.email))).first()
    if exists:
        raise HTTPException(409, "A staff account with this email already exists")
    member = StaffUser(name=body.name.strip(), email=body.email, password_hash=hash_password(body.password), role=body.role)
    db.add(member)
    await db.flush()
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="staff_created",
                entity_type="staff", entity_id=member.id, details={"role": body.role, "email": body.email},
                ip=client_ip(request))
    await db.commit()
    return {"staff": staff_view(member)}


@router.patch("/staff/{staff_id}")
async def update_staff(staff_id: str, body: StaffPatch, request: Request, db: DB,
                       staff: Annotated[StaffUser, Depends(require("staff"))]) -> dict:
    member = await db.get(StaffUser, staff_id)
    if member is None:
        raise HTTPException(404, "Staff member not found")
    if (member.role == "super_admin" or body.role == "super_admin") and staff.role != "super_admin":
        raise HTTPException(403, "Only a super admin can change a super admin")
    if member.id == staff.id and body.is_active is False:
        raise HTTPException(400, "You cannot deactivate your own account")
    changes: dict[str, Any] = {}
    if body.name is not None:
        member.name = body.name.strip()
        changes["name"] = member.name
    if body.role is not None:
        member.role = body.role
        changes["role"] = body.role
    if body.is_active is not None:
        member.is_active = body.is_active
        changes["is_active"] = body.is_active
    if body.password:
        member.password_hash = hash_password(body.password)
        changes["password"] = "reset"
    # Tele-calling. The assignment engine reads these; see services/leads.py.
    if body.languages is not None:
        member.languages = [lang for lang in dict.fromkeys(body.languages) if lang in LANGUAGES]
        changes["languages"] = member.languages
    if body.daily_lead_cap is not None:
        member.daily_lead_cap = body.daily_lead_cap
        changes["daily_lead_cap"] = body.daily_lead_cap
    if body.max_uncontacted is not None:
        member.max_uncontacted = body.max_uncontacted
        changes["max_uncontacted"] = body.max_uncontacted
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="staff_updated",
                entity_type="staff", entity_id=member.id, details=changes, ip=client_ip(request))
    await db.commit()
    return {"staff": staff_view(member)}


# ---------------------------------------------------------------- audit + settings
@router.get("/audit")
async def audit_log(db: DB, staff: Annotated[StaffUser, Depends(require("audit"))],
                    action: str | None = None, actor: str | None = None,
                    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)) -> dict:
    q = select(AuditLog)
    if action:
        q = q.where(AuditLog.action == action)
    if actor:
        q = q.where(AuditLog.actor_name.ilike(f"%{actor}%"))
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    rows = (await db.execute(q.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    actions = (await db.execute(select(AuditLog.action).distinct())).scalars().all()
    return {
        "total": total, "page": page, "page_size": page_size, "actions": sorted(actions),
        "items": [{"id": r.id, "actor_type": r.actor_type, "actor_name": r.actor_name, "action": r.action,
                   "entity_type": r.entity_type, "entity_id": r.entity_id, "details": r.details, "ip": r.ip,
                   "at": iso(r.created_at)} for r in rows],
    }


@router.get("/settings")
async def get_settings_all(db: DB, staff: Staff) -> dict:
    return {"settings": await all_settings(db), "editable": has_perm(staff.role, "settings"),
            "ai_available": agent.claude_client() is not None}  # API key or Console sign-in present on the server


@router.put("/settings/{key}")
async def put_setting(key: str, body: SettingIn, request: Request, db: DB,
                      staff: Annotated[StaffUser, Depends(require("settings"))]) -> dict:
    model = SETTING_MODELS.get(key)
    if key not in DEFAULT_SETTINGS or model is None:
        raise HTTPException(404, "Unknown setting")
    if not isinstance(body.value, dict):
        raise HTTPException(422, "Expected an object")
    current = await get_setting(db, key)
    try:  # a partial object updates only the keys it names
        value = model.model_validate({**current, **body.value}).model_dump()
    except ValidationError as exc:
        raise HTTPException(422, "; ".join(
            f"{'.'.join(str(p) for p in e['loc']) or key}: {e['msg'].removeprefix('Value error, ')}" for e in exc.errors()
        )) from None
    await set_setting(db, key, value, staff.name)
    changes = {k: {"from": current.get(k), "to": v} for k, v in value.items() if current.get(k) != v}
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="setting_changed",
                entity_type="setting", entity_id=key, details=changes, ip=client_ip(request))
    await db.commit()
    return {"settings": await all_settings(db)}
