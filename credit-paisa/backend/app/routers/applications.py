"""Loan applications: form journey, consent, offers, the lender process link and status tracking."""

from __future__ import annotations

import hmac
import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_db, utcnow
from ..models import Application, Customer, Lender, LenderClick, LenderTask, Offer
from ..schemas import ApplicationCreate, ApplicationPatch, ClickStatusIn, ConsentIn
from ..security import current_customer
from ..serializers import application_self, click_view
from ..services import lender_tasks as lt
from ..services.common import audit, log_event, new_application_ref, new_resume_token
from ..services.journey import (
    FIELDS,
    STEPS,
    apply_updates,
    is_complete,
    missing_required,
)
from ..services.matching import (
    build_redirect_url,
    denormalize,
    generate_offers,
    load_offers,
    offer_payload,
    refresh_progress,
)

router = APIRouter(prefix="/api/v1", tags=["applications"])
DB = Annotated[AsyncSession, Depends(get_db)]
Me = Annotated[Customer, Depends(current_customer)]

OPEN = ("draft", "in_progress")
CLICK_ORDER = ["clicked", "applied", "approved", "disbursed"]
APP_STATUS_FOR_CLICK = {"clicked": "redirected", "applied": "applied", "approved": "approved",
                        "disbursed": "disbursed", "rejected": "rejected"}


async def get_owned_app(db: AsyncSession, me: Customer, app_id: str) -> Application:
    app = await db.get(Application, app_id)
    if app is None or app.customer_id != me.id:
        raise HTTPException(404, "Application not found")
    return app


async def create_application(db: AsyncSession, me: Customer, channel: str, language: str | None) -> Application:
    app = Application(
        ref_no=await new_application_ref(db), customer_id=me.id, status="draft", current_step="loan",
        progress_pct=0, channel="chat" if channel == "chat" else channel, channels_used=[channel],
        language=language or me.language or "hi", data={}, resume_token=new_resume_token(),
        last_activity_at=utcnow(),
    )
    db.add(app)
    await db.flush()
    await log_event(db, app, "started", step="loan", payload={"channel": channel, "language": app.language})
    return app


async def latest_open_app(db: AsyncSession, me: Customer) -> Application | None:
    return (
        await db.execute(
            select(Application).where(Application.customer_id == me.id, Application.status.in_(OPEN))
            .order_by(Application.last_activity_at.desc()).limit(1)
        )
    ).scalar_one_or_none()


async def app_detail(db: AsyncSession, app: Application) -> dict:
    out = application_self(app)
    clicks = (await db.execute(select(LenderClick).where(LenderClick.application_id == app.id)
                               .order_by(LenderClick.created_at.desc()))).scalars().all()
    for c in clicks:
        c.lender = await db.get(Lender, c.lender_id)
    out["lender_redirects"] = [click_view(c) for c in clicks]
    return out


@router.post("/applications")
async def start_application(body: ApplicationCreate, me: Me, db: DB) -> dict:
    if not body.force_new:
        existing = await latest_open_app(db, me)
        if existing is not None:
            return {"application": await app_detail(db, existing), "resumed": True}
    app = await create_application(db, me, body.channel, body.language)
    if body.data:
        new, changed, errors = apply_updates({}, body.data)
        app.data = new
        app.status = "in_progress" if changed else "draft"
        denormalize(app)
        refresh_progress(app)
    await db.commit()
    return {"application": await app_detail(db, app), "resumed": False}


@router.get("/applications")
async def list_applications(me: Me, db: DB) -> dict:
    apps = (await db.execute(select(Application).where(Application.customer_id == me.id)
                             .order_by(Application.created_at.desc()))).scalars().all()
    return {"applications": [await app_detail(db, a) for a in apps]}


@router.get("/applications/{app_id}")
async def get_application(app_id: str, me: Me, db: DB) -> dict:
    app = await get_owned_app(db, me, app_id)
    return {"application": await app_detail(db, app)}


@router.patch("/applications/{app_id}")
async def update_application(app_id: str, body: ApplicationPatch, me: Me, db: DB) -> dict:
    app = await get_owned_app(db, me, app_id)
    if app.status not in (*OPEN, "offers_ready", "no_offers"):
        raise HTTPException(409, "This application is already with a lender")
    unknown = [k for k in body.data if k not in FIELDS]
    if unknown:
        raise HTTPException(422, f"Unknown fields: {', '.join(unknown)}")
    before = app.current_step
    new, changed, errors = apply_updates(app.data or {}, body.data)
    app.data = new
    now = utcnow()
    app.last_activity_at = now
    if body.channel:
        app.channel = body.channel
        used = list(app.channels_used or [])
        if body.channel not in used:
            app.channels_used = [*used, body.channel]
    if changed:
        if app.status != "in_progress":
            app.status = "in_progress"
        denormalize(app)
        if "full_name" in changed and not me.name:
            me.name = new.get("full_name")
        if "pincode" in changed:
            me.pincode, me.city, me.state = new.get("pincode"), app.city, app.state
        if "email" in changed and new.get("email") and not me.email:
            taken = (await db.execute(select(Customer.id).where(Customer.email == new["email"]))).first()
            if not taken:
                me.email = new["email"]
    refresh_progress(app)
    if changed:
        await log_event(db, app, "fields_updated", step=before, payload={"fields": changed, "via": body.channel or "form"})
        if app.current_step != before:
            await log_event(db, app, "step_completed", step=before, payload={"next": app.current_step})
    for e in errors:
        await log_event(db, app, "field_error", payload={"field": e.key, "code": e.code})
    if body.step and body.step in (*STEPS, "offers"):
        await log_event(db, app, "screen_view", step=body.step)
    await db.commit()
    return {
        "application": await app_detail(db, app),
        "errors": {e.key: {"code": e.code, "message": e.message} for e in errors},
    }


@router.post("/applications/{app_id}/consent")
async def give_consent(app_id: str, body: ConsentIn, me: Me, db: DB) -> dict:
    app = await get_owned_app(db, me, app_id)
    if not is_complete(app.data or {}):
        raise HTTPException(409, {"message": "Some details are missing", "missing": missing_required(app.data or {})})
    now = utcnow()
    app.consent_share = body.share_with_lenders
    app.consent_bureau = body.bureau_check
    app.last_activity_at = now
    consents = dict(me.consents or {})
    consents["share_with_lenders"] = {"granted": body.share_with_lenders, "at": now.isoformat(), "version": "2026-12",
                                      "method": body.method}
    consents["bureau_check"] = {"granted": body.bureau_check, "at": now.isoformat(), "version": "2026-12"}
    me.consents = consents
    await log_event(db, app, "consent_given" if body.share_with_lenders else "consent_declined", step="review",
                    payload={"method": body.method, "bureau": body.bureau_check, "words": (body.words or "")[:300],
                             "version": "2026-12"})
    await db.commit()
    return {"application": await app_detail(db, app)}


@router.post("/applications/{app_id}/submit")
async def submit_application(app_id: str, me: Me, db: DB, sort: str = Query("apr", pattern="^(apr|emi|amount)$")) -> dict:
    app = await get_owned_app(db, me, app_id)
    if not is_complete(app.data or {}):
        raise HTTPException(409, {"message": "Some details are missing", "missing": missing_required(app.data or {})})
    if not app.consent_share:
        raise HTTPException(409, {"message": "Consent is required to share details with lenders"})
    if app.status not in (*OPEN, "offers_ready", "no_offers"):
        raise HTTPException(409, "This application is already with a lender")
    eligible, others = await generate_offers(db, app)
    await db.commit()
    return await _offers_response(db, app, sort)


async def _offers_response(db: AsyncSession, app: Application, sort: str) -> dict:
    eligible, others = await load_offers(db, app, sort)
    return {
        "application": await app_detail(db, app),
        "sort": sort,
        "offers": [offer_payload(o, i + 1) for i, o in enumerate(eligible)],
        "not_eligible": [offer_payload(o) for o in others],
        "disclosure": "Offers are indicative, based on the details you shared. The lender decides the final "
                      "amount, rate and approval after its own checks. Credit Paisa does not charge you any fee. "
                      "Offers are listed by lowest annual cost (APR) and are not influenced by any commercial terms.",
    }


@router.get("/applications/{app_id}/offers")
async def get_offers(app_id: str, me: Me, db: DB, sort: str = Query("apr", pattern="^(apr|emi|amount)$")) -> dict:
    app = await get_owned_app(db, me, app_id)
    if app.status in OPEN:
        raise HTTPException(409, "Offers are not ready yet")
    return await _offers_response(db, app, sort)


@router.post("/offers/{offer_id}/apply")
async def apply_with_lender(offer_id: str, me: Me, db: DB) -> dict:
    """The 'process link': records the hand-off and returns the lender's tracked URL."""
    offer = await db.get(Offer, offer_id)
    if offer is None or not offer.eligible:
        raise HTTPException(404, "Offer not found")
    app = await get_owned_app(db, me, offer.application_id)
    lender = await db.get(Lender, offer.lender_id)
    if lender is None or not lender.is_active:
        raise HTTPException(410, "This lender is not accepting applications right now")
    click = LenderClick(application_id=app.id, customer_id=me.id, lender_id=lender.id, offer_id=offer.id,
                        amount=offer.amount, redirect_url="")
    db.add(click)
    await db.flush()
    click.redirect_url = build_redirect_url(lender, click, app)
    if app.status in ("offers_ready", "no_offers"):
        app.status = "redirected"
    app.last_activity_at = utcnow()
    await log_event(db, app, "lender_redirect", step="offers",
                    payload={"lender": lender.slug, "click_id": click.id, "amount": offer.amount})
    await db.commit()
    return {"click_id": click.id, "redirect_url": click.redirect_url, "lender": lender.name,
            "tracking_link": f"{settings.public_base_url}/api/v1/go/{click.id}"}


async def apply_click_status(db: AsyncSession, click: LenderClick, status: str, source: str, amount: int | None) -> None:
    now = utcnow()
    if status == "not_applied":
        status = "clicked"
    if status != "rejected" and click.status in CLICK_ORDER and status in CLICK_ORDER \
            and CLICK_ORDER.index(status) < CLICK_ORDER.index(click.status) and source != "postback":
        return  # never move backwards on a customer report
    click.status = status
    click.status_source = source
    click.status_updated_at = now
    if status == "disbursed" and amount:
        click.disbursed_amount = amount
    app = await db.get(Application, click.application_id)
    clicks = (await db.execute(select(LenderClick).where(LenderClick.application_id == app.id))).scalars().all()
    best = max((CLICK_ORDER.index(c.status) for c in clicks if c.status in CLICK_ORDER), default=0)
    if best >= 2:  # approved / disbursed by any lender wins
        app.status = APP_STATUS_FOR_CLICK[CLICK_ORDER[best]]
    elif all(c.status == "rejected" for c in clicks):
        app.status = "rejected"
    else:
        app.status = APP_STATUS_FOR_CLICK[CLICK_ORDER[best]]
    app.last_activity_at = now
    await log_event(db, app, f"lender_{status}", step="offers",
                    payload={"click_id": click.id, "source": source, "amount": amount})


@router.post("/clicks/{click_id}/status")
async def report_click_status(click_id: str, body: ClickStatusIn, me: Me, db: DB) -> dict:
    click = await db.get(LenderClick, click_id)
    if click is None or click.customer_id != me.id:
        raise HTTPException(404, "Not found")
    await apply_click_status(db, click, body.status, "customer", body.amount)
    await db.commit()
    click.lender = await db.get(Lender, click.lender_id)
    return {"click": click_view(click)}


# ---------------------------------------------------------------- after the lender approves
# Each lender runs its own KYC / NACH / agreement journey and sends links for it. They show
# up here whether ops pasted them in or the lender's API pushed them: see services/lender_tasks.py.
@router.get("/applications/{app_id}/tracking")
async def application_tracking(app_id: str, me: Me, db: DB) -> dict:
    """Lender-wise status of one application, with whatever each lender is still waiting for."""
    app = await get_owned_app(db, me, app_id)
    return await lt.tracker(db, app.id, me.language)


@router.get("/lender-steps")
async def my_lender_steps(me: Me, db: DB) -> dict:
    """Everything pending with any lender, for the home screen banner."""
    rows = await lt.pending_for_customer(db, me.id)
    lenders = {}
    if rows:
        found = (await db.execute(select(Lender).where(Lender.id.in_([r.lender_id for r in rows])))).scalars().all()
        lenders = {lender.id: lender for lender in found}
    return {
        "steps": [
            lt.task_view(r, me.language) | {
                "application_id": r.application_id,
                "lender": {"id": lender.id, "name": lender.name, "brand_color": lender.brand_color,
                           "logo_url": lender.logo_url} if (lender := lenders.get(r.lender_id)) else None,
            }
            for r in rows
        ],
        "count": len(rows),
    }


async def _owned_task(db: AsyncSession, me: Customer, task_id: str) -> LenderTask:
    task = await db.get(LenderTask, task_id)
    if task is None or task.customer_id != me.id:
        raise HTTPException(404, "Not found")
    return task


@router.post("/lender-steps/{task_id}/opened")
async def mark_step_opened(task_id: str, me: Me, db: DB) -> dict:
    """The customer tapped through to the lender. Ops uses this to see who is stuck where."""
    task = await _owned_task(db, me, task_id)
    if task.status == "pending":
        task.status = "opened"
        task.opened_at = utcnow()
        await db.commit()
    return {"step": lt.task_view(task, me.language)}


@router.post("/lender-steps/{task_id}/done")
async def mark_step_done(task_id: str, me: Me, db: DB) -> dict:
    """The customer says they finished it. The lender's own postback overrides this later."""
    task = await _owned_task(db, me, task_id)
    if task.status in lt.OPEN_STATUSES:
        task.status = "done"
        task.completed_at = utcnow()
        app = await db.get(Application, task.application_id)
        if app is not None:
            app.last_activity_at = utcnow()
            await log_event(db, app, "lender_step_done", step="offers",
                            payload={"kind": task.kind, "click_id": task.click_id, "source": "customer"})
        await db.commit()
    return {"step": lt.task_view(task, me.language)}


@router.get("/go/{click_id}", include_in_schema=False)
async def go_to_lender(click_id: str, db: DB):
    click = await db.get(LenderClick, click_id)
    if click is None:
        raise HTTPException(404, "Link not found")
    return RedirectResponse(click.redirect_url, status_code=302)


@router.get("/postback/{lender_slug}", operation_id="lender_postback_get")
@router.post("/postback/{lender_slug}", operation_id="lender_postback_post")
async def lender_postback(lender_slug: str, request: Request, db: DB) -> dict:
    """Server-to-server status updates from lenders:
    /api/v1/postback/<slug>?secret=...&click_id=...&status=applied|approved|disbursed|rejected&amount=..."""
    params = dict(request.query_params)
    json_body: dict = {}
    if request.method == "POST":
        try:
            body = await request.json()
            if isinstance(body, dict):
                json_body = body  # kept untouched: `tasks` arrives as a real list, not its repr
                params.update({k: str(v) for k, v in body.items()})
        except ValueError:
            form = await request.form()
            params.update({k: str(v) for k, v in form.items()})
    if not hmac.compare_digest(params.get("secret", "").encode(), settings.postback_secret.encode()):
        raise HTTPException(403, "Invalid secret")
    lender = (await db.execute(select(Lender).where(Lender.slug == lender_slug))).scalar_one_or_none()
    click = await db.get(LenderClick, params.get("click_id") or params.get("cp_click_id") or "")
    if lender is None or click is None or click.lender_id != lender.id:
        raise HTTPException(404, "Unknown click")
    status = (params.get("status") or "").lower()
    # A lender with an API can also push its journey links here, so KYC / NACH / agreement
    # steps appear in the customer's app without anyone pasting them. Same rows either way.
    steps = _postback_tasks(params, json_body.get("tasks"))
    if status not in ("applied", "approved", "disbursed", "rejected") and not steps:
        raise HTTPException(422, "status must be applied, approved, disbursed or rejected")
    amount = int(float(params["amount"])) if params.get("amount", "").replace(".", "", 1).isdigit() else None
    if status in ("applied", "approved", "disbursed", "rejected"):
        await apply_click_status(db, click, status, "postback", amount)
    created = []
    if steps:
        try:
            created = await lt.upsert(db, click, steps, source="postback", actor=lender.name)
        except lt.TaskError as e:
            raise HTTPException(422, str(e)) from e
        await lt.notify(db, click, created)
    await audit(db, actor_type="system", actor_id=lender.id, actor_name=lender.name, action="lender_postback",
                entity_type="click", entity_id=click.id,
                details={"status": status, "amount": amount, "steps": [t.kind for t in created]})
    await db.commit()
    return {"ok": True, "steps": [t.kind for t in created]}


def _postback_tasks(params: dict[str, str], from_body: Any = None) -> list[dict]:
    """Accepts either `tasks=[{"kind":"kyc","url":"..."}]` (JSON body or query string), or the
    flat form some lenders prefer: kyc_url=...&nach_url=...&agreement_url=..."""
    raw = from_body if from_body is not None else params.get("tasks")
    if raw:
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else raw
        except ValueError as e:
            raise HTTPException(422, "tasks must be a JSON array") from e
        if not isinstance(parsed, list):
            raise HTTPException(422, "tasks must be a JSON array")
        return [t for t in parsed if isinstance(t, dict)]
    return [{"kind": key[:-4], "url": value}
            for key, value in params.items() if key.endswith("_url") and value]
