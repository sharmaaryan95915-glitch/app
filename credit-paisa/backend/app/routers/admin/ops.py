"""Admin operations: applications, customers, drop-offs & reminders, notifications,
live conversations (human takeover) and support tickets."""

from __future__ import annotations

from collections import Counter as Tally
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...db import get_db, utcnow
from ...models import (
    AppInstall,
    Application,
    ApplicationEvent,
    Conversation,
    Customer,
    Lender,
    LenderClick,
    LenderTask,
    Message,
    Notification,
    StaffUser,
    Ticket,
    TicketMessage,
)
from ...schemas import (
    AppAdminPatch,
    ConversationMessageIn,
    CustomerAdminPatch,
    LenderTaskPatch,
    LenderTasksIn,
    NudgeIn,
    StaffReplyIn,
    TicketAdminPatch,
)
from ...security import client_ip, has_perm, mask_phone, require
from ...serializers import (
    application_admin,
    click_view,
    conversation_self,
    customer_admin,
    iso,
    notification_view,
    ticket_message_view,
    ticket_self,
)
from ...services import lender_tasks as lt
from ...services import nudges as nudge_service
from ...services.agent import staff_message_content
from ...services.common import audit, get_setting, is_quiet_hours, log_event
from ...services.matching import load_offers, offer_payload
from ...services.notify import dispatch, notify_customer

router = APIRouter(prefix="/api/admin", tags=["admin"])
DB = Annotated[AsyncSession, Depends(get_db)]


def page_args(page: int, page_size: int) -> tuple[int, int]:
    return (page - 1) * page_size, page_size


async def paged(db: AsyncSession, q, page: int, page_size: int):
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    offset, limit = page_args(page, page_size)
    rows = (await db.execute(q.offset(offset).limit(limit))).all()
    return total, rows


# ---------------------------------------------------------------- applications
@router.get("/applications")
async def list_applications(
    db: DB, staff: Annotated[StaffUser, Depends(require("applications"))],
    status: str | None = None, step: str | None = None, channel: str | None = None, language: str | None = None,
    purpose: str | None = None, q: str | None = None, days: int | None = Query(None, ge=1, le=3650),
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
) -> dict:
    pii = has_perm(staff.role, "pii")
    query = select(Application, Customer).join(Customer, Customer.id == Application.customer_id)
    if status:
        query = query.where(Application.status.in_(status.split(",")))
    if step:
        query = query.where(Application.current_step == step)
    if channel:
        query = query.where(Application.channel == channel)
    if language:
        query = query.where(Application.language == language)
    if purpose:
        query = query.where(Application.loan_purpose == purpose)
    if days:
        query = query.where(Application.created_at >= utcnow() - timedelta(days=days))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Application.ref_no.ilike(like), Customer.name.ilike(like), Customer.phone.ilike(like),
                                Customer.email.ilike(like), Application.city.ilike(like)))
    total, rows = await paged(db, query.order_by(Application.last_activity_at.desc()), page, page_size)
    return {"total": total, "page": page, "page_size": page_size,
            "items": [application_admin(a, c, pii=pii) for a, c in rows]}


@router.get("/applications/{app_id}")
async def application_detail(app_id: str, request: Request, db: DB,
                             staff: Annotated[StaffUser, Depends(require("applications"))]) -> dict:
    app = await db.get(Application, app_id)
    if app is None:
        raise HTTPException(404, "Application not found")
    pii = has_perm(staff.role, "pii")
    customer = await db.get(Customer, app.customer_id)
    events = (await db.execute(select(ApplicationEvent).where(ApplicationEvent.application_id == app.id)
                               .order_by(ApplicationEvent.created_at))).scalars().all()
    eligible, others = await load_offers(db, app)
    clicks = (await db.execute(select(LenderClick).where(LenderClick.application_id == app.id)
                               .order_by(LenderClick.created_at))).scalars().all()
    for c in clicks:
        c.lender = await db.get(Lender, c.lender_id)
    steps = await lt.for_clicks(db, [c.id for c in clicks])
    notes = (await db.execute(select(Notification).where(Notification.application_id == app.id)
                              .order_by(Notification.created_at.desc()))).scalars().all()
    convs = (await db.execute(select(Conversation).where(Conversation.application_id == app.id))).scalars().all()
    tickets = (await db.execute(select(Ticket).where(Ticket.application_id == app.id))).scalars().all()
    if pii:
        await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="view_application",
                    entity_type="application", entity_id=app.id, ip=client_ip(request))
        await db.commit()
    return {
        "application": application_admin(app, customer, pii=pii),
        "events": [{"id": e.id, "type": e.type, "step": e.step, "payload": e.payload, "at": iso(e.created_at)} for e in events],
        "offers": [offer_payload(o, i + 1) for i, o in enumerate(eligible)],
        "not_eligible": [offer_payload(o) for o in others],
        "clicks": [click_view(c) | {"steps": [lt.task_view(t, for_staff=True) for t in steps.get(c.id, [])]}
                   for c in clicks],
        "notifications": [notification_view(n, pii=pii) for n in notes],
        "conversations": [conversation_self(c) for c in convs],
        "tickets": [ticket_self(t) for t in tickets],
        "resume_link": nudge_service.resume_link(app) if pii else None,
    }

# ---------------------------------------------------------------- lender journey steps
# What ops does after a lender approves: paste the KYC / NACH / agreement links the lender
# sent, press Notify, and the customer sees them in the app. See services/lender_tasks.py.
@router.post("/clicks/{click_id}/steps")
async def add_lender_steps(click_id: str, body: LenderTasksIn, request: Request, db: DB,
                           staff: Annotated[StaffUser, Depends(require("applications:write"))]) -> dict:
    click = await db.get(LenderClick, click_id)
    if click is None:
        raise HTTPException(404, "Lender hand-off not found")
    try:
        tasks = await lt.upsert(db, click, [t.model_dump() for t in body.tasks], source="staff", actor=staff.name)
    except lt.TaskError as e:
        raise HTTPException(422, str(e)) from e
    notes = await lt.notify(db, click, tasks) if body.notify else []
    app = await db.get(Application, click.application_id)
    if app is not None:
        app.last_activity_at = utcnow()
        await log_event(db, app, "lender_steps_added", step="offers",
                        payload={"click_id": click.id, "kinds": [t.kind for t in tasks], "by": staff.name,
                                 "notified": [n.channel for n in notes]})
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_steps_added",
                entity_type="click", entity_id=click.id, ip=client_ip(request),
                details={"kinds": [t.kind for t in tasks], "notified": bool(notes)})
    await db.commit()
    return {"steps": [lt.task_view(t, for_staff=True) for t in lt.sort_tasks(tasks)],
            "notified": [{"channel": n.channel, "status": n.status} for n in notes]}


@router.post("/clicks/{click_id}/steps/notify")
async def notify_lender_steps(click_id: str, request: Request, db: DB,
                              staff: Annotated[StaffUser, Depends(require("applications:write"))]) -> dict:
    """Send the pending list again — the customer lost the message, or ops wants to chase."""
    click = await db.get(LenderClick, click_id)
    if click is None:
        raise HTTPException(404, "Lender hand-off not found")
    tasks = (await lt.for_clicks(db, [click.id])).get(click.id, [])
    pending = [t for t in tasks if t.status in lt.OPEN_STATUSES]
    if not pending:
        raise HTTPException(409, "Nothing is pending with this lender")
    notes = await lt.notify(db, click, pending, reminder=True)
    if not notes:
        raise HTTPException(409, "No channel is both reachable for this customer and switched on in Integrations.")
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_steps_notified",
                entity_type="click", entity_id=click.id, ip=client_ip(request),
                details={"kinds": [t.kind for t in pending]})
    await db.commit()
    return {"notified": [{"channel": n.channel, "status": n.status} for n in notes]}


@router.patch("/lender-steps/{task_id}")
async def update_lender_step(task_id: str, body: LenderTaskPatch, request: Request, db: DB,
                             staff: Annotated[StaffUser, Depends(require("applications:write"))]) -> dict:
    task = await db.get(LenderTask, task_id)
    if task is None:
        raise HTTPException(404, "Step not found")
    changes: dict[str, Any] = {}
    if body.url is not None:
        try:
            task.url = lt.clean_url(body.url)
        except lt.TaskError as e:
            raise HTTPException(422, str(e)) from e
        changes["url"] = True
    for field in ("label", "instructions", "due_at"):
        value = getattr(body, field)
        if value is not None:
            setattr(task, field, value)
            changes[field] = True
    if body.status is not None and body.status != task.status:
        task.status = body.status
        task.completed_at = utcnow() if body.status in lt.DONE_STATUSES else None
        changes["status"] = body.status
    task.updated_at = utcnow()
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_step_updated",
                entity_type="lender_step", entity_id=task.id, ip=client_ip(request),
                details={"kind": task.kind} | changes)
    await db.commit()
    return {"step": lt.task_view(task, for_staff=True)}


@router.delete("/lender-steps/{task_id}")
async def delete_lender_step(task_id: str, request: Request, db: DB,
                             staff: Annotated[StaffUser, Depends(require("applications:write"))]) -> dict:
    """For a step added by mistake. One the customer finished is kept as a record instead."""
    task = await db.get(LenderTask, task_id)
    if task is None:
        raise HTTPException(404, "Step not found")
    if task.status in lt.DONE_STATUSES:
        raise HTTPException(409, "This step is already finished; mark it 'not needed' instead of deleting it.")
    await db.delete(task)
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_step_deleted",
                entity_type="lender_step", entity_id=task_id, ip=client_ip(request), details={"kind": task.kind})
    await db.commit()
    return {"ok": True}


@router.patch("/applications/{app_id}")
async def update_application(app_id: str, body: AppAdminPatch, request: Request, db: DB,
                             staff: Annotated[StaffUser, Depends(require("applications:write"))]) -> dict:
    app = await db.get(Application, app_id)
    if app is None:
        raise HTTPException(404, "Application not found")
    changes: dict[str, Any] = {}
    if body.staff_notes is not None:
        app.staff_notes = body.staff_notes
        changes["staff_notes"] = True
    if body.nudges_paused is not None:
        app.nudges_paused = body.nudges_paused
        changes["nudges_paused"] = body.nudges_paused
        await log_event(db, app, "nudges_paused" if body.nudges_paused else "nudges_resumed", payload={"by": staff.name})
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="application_updated",
                entity_type="application", entity_id=app.id, details=changes, ip=client_ip(request))
    await db.commit()
    customer = await db.get(Customer, app.customer_id)
    return {"application": application_admin(app, customer, pii=has_perm(staff.role, "pii"))}


@router.post("/applications/{app_id}/nudge")
async def nudge_now(app_id: str, body: NudgeIn, request: Request, db: DB,
                    staff: Annotated[StaffUser, Depends(require("nudges"))]) -> dict:
    app = await db.get(Application, app_id)
    if app is None:
        raise HTTPException(404, "Application not found")
    if app.status not in ("draft", "in_progress", "offers_ready"):
        raise HTTPException(409, "Reminders are only for unfinished applications or unused offers")
    try:
        notes = await nudge_service.send_resume_nudge(db, app, manual=True, staff_name=staff.name, channels=body.channels)
    except nudge_service.NudgeError as e:
        raise HTTPException(409, e.message) from e
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="nudge_sent",
                entity_type="application", entity_id=app.id, details={"channels": [n.channel for n in notes]},
                ip=client_ip(request))
    await db.commit()
    return {"sent": [notification_view(n, pii=has_perm(staff.role, "pii")) for n in notes]}


# ---------------------------------------------------------------- customers
@router.get("/customers")
async def list_customers(db: DB, staff: Annotated[StaffUser, Depends(require("customers"))],
                         q: str | None = None, kind: str | None = Query(None, pattern="^(guest|registered)$"),
                         page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)) -> dict:
    pii = has_perm(staff.role, "pii")
    apps_count = select(Application.customer_id, func.count().label("n")).group_by(Application.customer_id).subquery()
    query = (select(Customer, apps_count.c.n).outerjoin(apps_count, apps_count.c.customer_id == Customer.id)
             .where(Customer.status != "merged"))
    if kind:
        query = query.where(Customer.is_guest.is_(kind == "guest"))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Customer.name.ilike(like), Customer.phone.ilike(like), Customer.email.ilike(like),
                                Customer.city.ilike(like)))
    total, rows = await paged(db, query.order_by(Customer.created_at.desc()), page, page_size)
    return {"total": total, "page": page, "page_size": page_size,
            "items": [{**customer_admin(c, pii=pii), "applications": n or 0} for c, n in rows]}


@router.get("/customers/{customer_id}")
async def customer_detail(customer_id: str, request: Request, db: DB,
                          staff: Annotated[StaffUser, Depends(require("customers"))]) -> dict:
    c = await db.get(Customer, customer_id)
    if c is None:
        raise HTTPException(404, "Customer not found")
    pii = has_perm(staff.role, "pii")
    apps = (await db.execute(select(Application).where(Application.customer_id == c.id)
                             .order_by(Application.created_at.desc()))).scalars().all()
    tickets = (await db.execute(select(Ticket).where(Ticket.customer_id == c.id).order_by(Ticket.created_at.desc()))).scalars().all()
    installs = (await db.execute(select(AppInstall).where(AppInstall.customer_id == c.id))).scalars().all()
    convs = (await db.execute(select(Conversation).where(Conversation.customer_id == c.id)
                              .order_by(Conversation.last_message_at.desc()))).scalars().all()
    if pii:
        await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="view_customer",
                    entity_type="customer", entity_id=c.id, ip=client_ip(request))
        await db.commit()
    return {
        "customer": customer_admin(c, pii=pii),
        "applications": [application_admin(a, None, pii=pii) for a in apps],
        "tickets": [ticket_self(t) for t in tickets],
        "conversations": [conversation_self(x) for x in convs],
        "devices": [{"platform": i.platform, "app_version": i.app_version, "device_model": i.device_model,
                     "first_open_at": iso(i.first_open_at), "last_open_at": iso(i.last_open_at),
                     "open_count": i.open_count, "utm_source": i.utm_source} for i in installs],
    }


@router.patch("/customers/{customer_id}")
async def update_customer(customer_id: str, body: CustomerAdminPatch, request: Request, db: DB,
                          staff: Annotated[StaffUser, Depends(require("customers:write"))]) -> dict:
    c = await db.get(Customer, customer_id)
    if c is None:
        raise HTTPException(404, "Customer not found")
    if body.status:
        c.status = body.status
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="customer_updated",
                entity_type="customer", entity_id=c.id, details=body.model_dump(exclude_none=True), ip=client_ip(request))
    await db.commit()
    return {"customer": customer_admin(c, pii=has_perm(staff.role, "pii"))}


# ---------------------------------------------------------------- drop-offs
@router.get("/dropoffs")
async def dropoffs(db: DB, staff: Annotated[StaffUser, Depends(require("dropoffs"))],
                   step: str | None = None, idle_minutes: int = Query(30, ge=0, le=60 * 24 * 60),
                   contactable: bool | None = None, page: int = Query(1, ge=1),
                   page_size: int = Query(25, ge=1, le=100)) -> dict:
    """Customers who stopped mid-journey: where they stopped, whether we can reach them, reminders sent."""
    pii = has_perm(staff.role, "pii")
    now = utcnow()
    reach = or_(and_(Customer.phone.is_not(None), Customer.phone_verified.is_(True)), Customer.email.is_not(None),
                Customer.push_token.is_not(None))
    base = (select(Application, Customer).join(Customer, Customer.id == Application.customer_id)
            .where(Application.status.in_(("draft", "in_progress")),
                   Application.last_activity_at <= now - timedelta(minutes=idle_minutes)))
    summary_rows = (await db.execute(base)).all()
    if step:
        base = base.where(Application.current_step == step)
    if contactable is not None:
        base = base.where(reach if contactable else ~reach)
    total, rows = await paged(db, base.order_by(Application.last_activity_at.desc()), page, page_size)

    ids = [a.id for a, _ in rows]
    last_errors: dict[str, str] = {}
    if ids:
        errs = (await db.execute(select(ApplicationEvent.application_id, ApplicationEvent.payload)
                                 .where(ApplicationEvent.application_id.in_(ids), ApplicationEvent.type == "field_error")
                                 .order_by(ApplicationEvent.created_at))).all()
        last_errors = {aid: (p or {}).get("field") for aid, p in errs}
    convs = {}
    if ids:
        for conv in (await db.execute(select(Conversation).where(Conversation.application_id.in_(ids)))).scalars().all():
            convs[conv.application_id] = (conv.state or {}).get("pending_field")

    def is_reachable(c: Customer) -> bool:
        return bool((c.phone and c.phone_verified) or c.email or c.push_token)

    items = []
    for a, c in rows:
        view = application_admin(a, c, pii=pii)
        items.append({
            **view,
            "idle_minutes": int((now - a.last_activity_at).total_seconds() // 60),
            "contactable": is_reachable(c),
            "stuck_on_field": convs.get(a.id) or view["next_field"],
            "last_error_field": last_errors.get(a.id),
        })
    by_step = Tally(a.current_step for a, _ in summary_rows)
    errors_all = (await db.execute(select(ApplicationEvent.payload).where(
        ApplicationEvent.type == "field_error", ApplicationEvent.created_at >= now - timedelta(days=30)))).scalars().all()
    cfg = await get_setting(db, "nudges")
    return {
        "total": total, "page": page, "page_size": page_size, "items": items,
        "summary": {
            "stuck": len(summary_rows),
            "contactable": sum(1 for _, c in summary_rows if is_reachable(c)),
            "by_step": [{"step": s, "count": by_step.get(s, 0)} for s in ("loan", "personal", "work", "credit", "review")],
            "by_channel": dict(Tally(a.channel for a, _ in summary_rows)),
            "reminders_sent": sum(a.nudge_count for a, _ in summary_rows if a.nudge_count <= 5),
            "top_error_fields": dict(Tally((p or {}).get("field") for p in errors_all).most_common(6)),
            "quiet_hours_now": is_quiet_hours(now, cfg["quiet_start_hour"], cfg["quiet_end_hour"]),
        },
    }


@router.get("/nudges/settings")
async def nudge_settings(db: DB, staff: Annotated[StaffUser, Depends(require("nudges"))]) -> dict:
    return {"settings": await get_setting(db, "nudges")}


@router.post("/nudges/run")
async def run_nudges(request: Request, db: DB, staff: Annotated[StaffUser, Depends(require("nudges"))]) -> dict:
    result = await nudge_service.run_due_nudges(db)
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="nudges_run",
                details=result, ip=client_ip(request))
    await db.commit()
    return result


# ---------------------------------------------------------------- notifications outbox
@router.get("/notifications")
async def outbox(db: DB, staff: Annotated[StaffUser, Depends(require("notifications"))],
                 channel: str | None = None, status: str | None = None, template: str | None = None,
                 days: int = Query(7, ge=1, le=365), page: int = Query(1, ge=1),
                 page_size: int = Query(50, ge=1, le=200)) -> dict:
    pii = has_perm(staff.role, "pii")
    since = utcnow() - timedelta(days=days)
    query = select(Notification).where(Notification.created_at >= since)
    if channel:
        query = query.where(Notification.channel == channel)
    if status:
        query = query.where(Notification.status == status)
    if template:
        query = query.where(Notification.template == template)
    total, rows = await paged(db, query.order_by(Notification.created_at.desc()), page, page_size)
    stats = (await db.execute(select(Notification.channel, Notification.status, func.count(),
                                     func.count(Notification.clicked_at))
                              .where(Notification.created_at >= since).group_by(Notification.channel, Notification.status))).all()
    by_channel: dict[str, dict[str, int]] = {}
    for ch, st, n, clicked in stats:
        entry = by_channel.setdefault(ch, {"sent": 0, "failed": 0, "queued": 0, "skipped": 0, "clicked": 0})
        entry[st] = entry.get(st, 0) + n
        entry["clicked"] += clicked
    return {"total": total, "page": page, "page_size": page_size,
            "items": [notification_view(n, pii=pii) for (n,) in rows], "by_channel": by_channel}


# ---------------------------------------------------------------- conversations (Saathi monitor + takeover)
@router.get("/conversations")
async def list_conversations(db: DB, staff: Annotated[StaffUser, Depends(require("conversations"))],
                             status: str | None = None, channel: str | None = None,
                             page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)) -> dict:
    pii = has_perm(staff.role, "pii")
    query = (select(Conversation, Customer, Application.ref_no, Application.current_step)
             .outerjoin(Customer, Customer.id == Conversation.customer_id)
             .outerjoin(Application, Application.id == Conversation.application_id))
    if status:
        query = query.where(Conversation.status.in_(status.split(",")))
    if channel:
        query = query.where(Conversation.channel == channel)
    total, rows = await paged(db, query.order_by(Conversation.last_message_at.desc()), page, page_size)
    items = []
    for conv, cust, ref, step in rows:
        last = (await db.execute(select(Message.text, Message.role).where(
            Message.conversation_id == conv.id, Message.role.in_(("user", "assistant", "staff")), Message.text != "")
            .order_by(Message.created_at.desc()).limit(1))).first()
        items.append({**conversation_self(conv), "escalation_reason": conv.escalation_reason,
                      "assigned_staff_id": conv.assigned_staff_id,
                      "customer": {"id": cust.id, "name": cust.name,
                                   "phone": cust.phone if pii else mask_phone(cust.phone)} if cust else None,
                      "application_ref": ref, "current_step": step,
                      "last_message": {"text": last[0][:160], "role": last[1]} if last else None})
    counts = dict((await db.execute(select(Conversation.status, func.count()).group_by(Conversation.status))).all())
    return {"total": total, "page": page, "page_size": page_size, "items": items, "counts": counts}


@router.get("/conversations/{conv_id}")
async def conversation_detail(conv_id: str, db: DB,
                              staff: Annotated[StaffUser, Depends(require("conversations"))]) -> dict:
    conv = await db.get(Conversation, conv_id)
    if conv is None:
        raise HTTPException(404, "Conversation not found")
    pii = has_perm(staff.role, "pii")
    msgs = (await db.execute(select(Message).where(Message.conversation_id == conv.id)
                             .order_by(Message.created_at, Message.id))).scalars().all()
    app = await db.get(Application, conv.application_id) if conv.application_id else None
    cust = await db.get(Customer, conv.customer_id) if conv.customer_id else None
    out = []
    for m in msgs:
        if m.role == "tool":
            out.append({"id": m.id, "role": "tool", "tool_calls": m.tool_calls, "created_at": iso(m.created_at)})
        elif m.text and m.text != "-":
            out.append({"id": m.id, "role": m.role, "text": m.text, "input_mode": m.input_mode,
                        "staff_id": m.staff_id, "created_at": iso(m.created_at)})
    return {
        "conversation": {**conversation_self(conv), "escalation_reason": conv.escalation_reason,
                         "assigned_staff_id": conv.assigned_staff_id},
        "messages": out,
        "application": application_admin(app, None, pii=pii) if app else None,
        "customer": customer_admin(cust, pii=pii) if cust else None,
    }


@router.post("/conversations/{conv_id}/takeover")
async def takeover(conv_id: str, request: Request, db: DB,
                   staff: Annotated[StaffUser, Depends(require("conversations:write"))]) -> dict:
    conv = await db.get(Conversation, conv_id)
    if conv is None:
        raise HTTPException(404, "Conversation not found")
    conv.status = "human"
    conv.assigned_staff_id = staff.id
    db.add(Message(conversation_id=conv.id, role="system", text=f"{staff.name} joined the conversation",
                   created_at=utcnow()))
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="conversation_takeover",
                entity_type="conversation", entity_id=conv.id, ip=client_ip(request))
    await db.commit()
    return {"conversation": conversation_self(conv)}


@router.post("/conversations/{conv_id}/messages")
async def staff_message(conv_id: str, body: ConversationMessageIn, request: Request, db: DB,
                        staff: Annotated[StaffUser, Depends(require("conversations:write"))]) -> dict:
    conv = await db.get(Conversation, conv_id)
    if conv is None:
        raise HTTPException(404, "Conversation not found")
    if conv.status != "human":
        conv.status = "human"
        conv.assigned_staff_id = staff.id
    now = utcnow()
    text = body.text.strip()
    db.add(Message(conversation_id=conv.id, role="staff", text=text, api_content=staff_message_content(text),
                   staff_id=staff.id, language=conv.language, created_at=now))
    conv.message_count += 1
    conv.last_message_at = now
    cust = await db.get(Customer, conv.customer_id) if conv.customer_id else None
    if cust and cust.push_token:
        await dispatch(db, channel="push", to=cust.push_token, template="staff_reply", body=text[:180],
                       customer_id=cust.id, application_id=conv.application_id, language=conv.language)
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="conversation_reply",
                entity_type="conversation", entity_id=conv.id, ip=client_ip(request))
    await db.commit()
    return {"ok": True}


@router.post("/conversations/{conv_id}/release")
async def release(conv_id: str, request: Request, db: DB,
                  staff: Annotated[StaffUser, Depends(require("conversations:write"))],
                  close: bool = False) -> dict:
    conv = await db.get(Conversation, conv_id)
    if conv is None:
        raise HTTPException(404, "Conversation not found")
    conv.status = "closed" if close else "bot"
    db.add(Message(conversation_id=conv.id, role="system",
                   text=f"{staff.name} {'closed the conversation' if close else 'handed back to Saathi'}",
                   created_at=utcnow()))
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name,
                action="conversation_closed" if close else "conversation_released",
                entity_type="conversation", entity_id=conv.id, ip=client_ip(request))
    await db.commit()
    return {"conversation": conversation_self(conv)}


# ---------------------------------------------------------------- tickets
@router.get("/tickets")
async def list_tickets(db: DB, staff: Annotated[StaffUser, Depends(require("tickets"))],
                       status: str | None = None, category: str | None = None, priority: str | None = None,
                       assigned: str | None = None, sla_breached: bool = False, q: str | None = None,
                       page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)) -> dict:
    pii = has_perm(staff.role, "pii")
    now = utcnow()
    query = select(Ticket, Customer).outerjoin(Customer, Customer.id == Ticket.customer_id)
    if status:
        query = query.where(Ticket.status.in_(status.split(",")))
    if category:
        query = query.where(Ticket.category == category)
    if priority:
        query = query.where(Ticket.priority == priority)
    if assigned == "me":
        query = query.where(Ticket.assigned_staff_id == staff.id)
    elif assigned == "none":
        query = query.where(Ticket.assigned_staff_id.is_(None))
    if sla_breached:
        query = query.where(Ticket.sla_due_at < now, Ticket.status.in_(("open", "in_progress", "waiting_customer")))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Ticket.ref_no.ilike(like), Ticket.subject.ilike(like), Customer.name.ilike(like),
                                Customer.phone.ilike(like)))
    total, rows = await paged(db, query.order_by(Ticket.created_at.desc()), page, page_size)
    staff_names = dict((await db.execute(select(StaffUser.id, StaffUser.name))).all())
    counts = dict((await db.execute(select(Ticket.status, func.count()).group_by(Ticket.status))).all())
    return {
        "total": total, "page": page, "page_size": page_size, "counts": counts,
        "items": [{**ticket_self(t), "sla_due_at": iso(t.sla_due_at),
                   "sla_breached": bool(t.sla_due_at and t.sla_due_at < now and t.status in ("open", "in_progress", "waiting_customer")),
                   "assigned_to": staff_names.get(t.assigned_staff_id),
                   "customer": {"id": c.id, "name": c.name, "phone": c.phone if pii else mask_phone(c.phone)} if c else None}
                  for t, c in rows],
    }


@router.get("/tickets/{ticket_id}")
async def ticket_detail(ticket_id: str, db: DB, staff: Annotated[StaffUser, Depends(require("tickets"))]) -> dict:
    t = await db.get(Ticket, ticket_id)
    if t is None:
        raise HTTPException(404, "Ticket not found")
    pii = has_perm(staff.role, "pii")
    msgs = (await db.execute(select(TicketMessage).where(TicketMessage.ticket_id == t.id)
                             .order_by(TicketMessage.created_at))).scalars().all()
    cust = await db.get(Customer, t.customer_id) if t.customer_id else None
    app = await db.get(Application, t.application_id) if t.application_id else None
    staff_rows = (await db.execute(select(StaffUser).where(StaffUser.is_active.is_(True)))).scalars().all()
    return {
        "ticket": {**ticket_self(t), "sla_due_at": iso(t.sla_due_at), "assigned_staff_id": t.assigned_staff_id,
                   "conversation_id": t.conversation_id},
        "messages": [ticket_message_view(m) for m in msgs],
        "customer": customer_admin(cust, pii=pii) if cust else None,
        "application": application_admin(app, None, pii=pii) if app else None,
        "assignable": [{"id": s.id, "name": s.name, "role": s.role} for s in staff_rows],
    }


@router.patch("/tickets/{ticket_id}")
async def update_ticket(ticket_id: str, body: TicketAdminPatch, request: Request, db: DB,
                        staff: Annotated[StaffUser, Depends(require("tickets:write"))]) -> dict:
    t = await db.get(Ticket, ticket_id)
    if t is None:
        raise HTTPException(404, "Ticket not found")
    changes = body.model_dump(exclude_none=True)
    if body.status:
        t.status = body.status
        t.resolved_at = utcnow() if body.status in ("resolved", "closed") else None
    if body.priority:
        t.priority = body.priority
    if body.category:
        t.category = body.category
    if "assigned_staff_id" in body.model_fields_set:
        t.assigned_staff_id = body.assigned_staff_id or None
    t.updated_at = utcnow()
    if changes:
        db.add(TicketMessage(ticket_id=t.id, author_type="system", author_name=staff.name, internal=True,
                             body="; ".join(f"{k} → {v}" for k, v in changes.items())))
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="ticket_updated",
                entity_type="ticket", entity_id=t.id, details=changes, ip=client_ip(request))
    await db.commit()
    return {"ticket": ticket_self(t)}


@router.post("/tickets/{ticket_id}/messages")
async def reply_ticket(ticket_id: str, body: StaffReplyIn, request: Request, db: DB,
                       staff: Annotated[StaffUser, Depends(require("tickets:write"))]) -> dict:
    t = await db.get(Ticket, ticket_id)
    if t is None:
        raise HTTPException(404, "Ticket not found")
    msg = TicketMessage(ticket_id=t.id, author_type="staff", author_id=staff.id, author_name=staff.name,
                        body=body.body.strip(), internal=body.internal)
    db.add(msg)
    if not body.internal:
        if t.status == "open":
            t.status = "in_progress"
        if t.assigned_staff_id is None:
            t.assigned_staff_id = staff.id
        cust = await db.get(Customer, t.customer_id) if t.customer_id else None
        if cust:
            await notify_customer(db, cust, "ticket_update", params={"ref": t.ref_no}, application_id=t.application_id,
                                  channels=["push", "email"])
    t.updated_at = utcnow()
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name,
                action="ticket_note" if body.internal else "ticket_reply", entity_type="ticket", entity_id=t.id,
                ip=client_ip(request))
    await db.commit()
    return {"message": ticket_message_view(msg), "ticket": ticket_self(t)}
