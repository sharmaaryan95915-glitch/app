"""Customer login (guest, phone OTP, email OTP) and profile / privacy endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db, utcnow
from ..models import (
    AnalyticsEvent,
    AppInstall,
    Application,
    ApplicationEvent,
    Conversation,
    Customer,
    LenderClick,
    Message,
    Notification,
    Ticket,
)
from ..schemas import GuestIn, OtpRequestIn, OtpVerifyIn, ProfileUpdate
from ..security import client_ip, create_token, current_customer, optional_customer
from ..serializers import (
    application_self,
    click_view,
    customer_self,
    iso,
    notification_view,
    ticket_self,
)
from ..services import otp as otp_service
from ..services.common import audit, log_event, new_ticket_ref

router = APIRouter(prefix="/api/v1", tags=["auth"])
DB = Annotated[AsyncSession, Depends(get_db)]
Me = Annotated[Customer, Depends(current_customer)]
MaybeMe = Annotated[Customer | None, Depends(optional_customer)]


def otp_error(e: otp_service.OtpError) -> JSONResponse:
    headers = {"Retry-After": str(e.retry_after)} if e.retry_after else None
    return JSONResponse({"detail": e.message, "code": e.code, "retry_after": e.retry_after}, e.status, headers=headers)


def session(customer: Customer) -> dict:
    return {"token": create_token(customer.id, "customer"), "customer": customer_self(customer)}


@router.post("/auth/guest")
async def guest_login(body: GuestIn, db: DB) -> dict:
    blocked = (await db.execute(select(Customer.id).where(Customer.device_id == body.device_id,
                                                          Customer.status == "blocked").limit(1))).first()
    if blocked:
        raise HTTPException(403, "This account is not active. Please contact support.")
    existing = (
        await db.execute(
            select(Customer).where(Customer.device_id == body.device_id, Customer.is_guest.is_(True),
                                   Customer.status == "active").order_by(Customer.created_at.desc()).limit(1)
        )
    ).scalar_one_or_none()
    customer = existing or Customer(is_guest=True, device_id=body.device_id, language=body.language,
                                    consents={}, acquisition={})
    if existing is None:
        db.add(customer)
        inst = (await db.execute(select(AppInstall).where(AppInstall.device_id == body.device_id))).scalar_one_or_none()
        if inst:
            customer.acquisition = {k: getattr(inst, k) for k in ("utm_source", "utm_medium", "utm_campaign") if getattr(inst, k)}
    customer.last_seen_at = utcnow()
    await db.flush()
    await db.execute(update(AppInstall).where(AppInstall.device_id == body.device_id).values(customer_id=customer.id))
    await db.commit()
    return session(customer)


async def _resume_destination(db: AsyncSession, token: str) -> tuple[Application, Customer, str, str]:
    app = (await db.execute(select(Application).where(Application.resume_token == token))).scalar_one_or_none()
    if app is None:
        raise HTTPException(404, "This link is not valid")
    customer = await db.get(Customer, app.customer_id)
    if customer is None or customer.status != "active":
        raise HTTPException(404, "This link is not valid")
    if customer.phone and customer.phone_verified:
        return app, customer, "sms", customer.phone
    if customer.email:
        return app, customer, "email", customer.email
    raise HTTPException(409, "No verified phone or email on this application")


@router.post("/auth/otp/request")
async def otp_request(body: OtpRequestIn, db: DB, me: MaybeMe):
    customer_id = me.id if me else None
    if body.purpose == "resume":
        if not body.resume_token:
            raise HTTPException(422, "resume_token is required")
        _, owner, channel, destination = await _resume_destination(db, body.resume_token)
        customer_id = owner.id
    elif body.channel == "email":
        if not body.email:
            raise HTTPException(422, "Email is required")
        channel, destination = "email", body.email
    else:
        if not body.phone:
            raise HTTPException(422, "Mobile number is required")
        channel, destination = body.channel, body.phone
    if body.purpose == "link":
        if me is None:
            raise HTTPException(401, "Login required")
        column = Customer.email if channel == "email" else Customer.phone
        taken = (await db.execute(select(Customer.id).where(column == destination, Customer.id != me.id))).first()
        if taken:
            raise HTTPException(409, "This is already linked to another account")
    try:
        result = await otp_service.request_otp(db, channel=channel, destination=destination, purpose=body.purpose,
                                               language=body.language, customer_id=customer_id)
    except otp_service.OtpError as e:
        return otp_error(e)
    await db.commit()
    return result


async def _merge_guest(db: AsyncSession, guest: Customer, target: Customer) -> None:
    """A guest who logs in to an existing account keeps the applications started as guest."""
    for model in (Application, Conversation, Ticket, Notification, LenderClick, ApplicationEvent):
        await db.execute(update(model).where(model.customer_id == guest.id).values(customer_id=target.id))
    await db.execute(update(AnalyticsEvent).where(AnalyticsEvent.customer_id == guest.id).values(customer_id=target.id))
    await db.execute(update(AppInstall).where(AppInstall.customer_id == guest.id).values(customer_id=target.id))
    guest.status = "merged"
    guest.device_id = None


@router.post("/auth/otp/verify")
async def otp_verify(body: OtpVerifyIn, request: Request, db: DB, me: MaybeMe):
    if body.purpose == "resume":
        if not body.resume_token:
            raise HTTPException(422, "resume_token is required")
        app, owner, channel, destination = await _resume_destination(db, body.resume_token)
    else:
        destination = body.email or body.phone
        channel = "email" if body.email else "sms"
        if not destination:
            raise HTTPException(422, "Mobile number or email is required")
    try:
        await otp_service.verify_otp(db, destination=destination, code=body.code)
    except otp_service.OtpError as e:
        return otp_error(e)

    now = utcnow()
    if body.purpose == "resume":
        customer = owner
    elif body.purpose == "link":
        if me is None or me.is_guest:
            raise HTTPException(401, "Login required")
        customer = me
        if channel == "email":
            customer.email, customer.email_verified = destination, True
        else:
            customer.phone, customer.phone_verified = destination, True
    else:
        column = Customer.email if channel == "email" else Customer.phone
        customer = (await db.execute(select(Customer).where(column == destination))).scalar_one_or_none()
        if customer is not None and customer.status != "active":
            raise HTTPException(403, "This account is not active. Please contact support.")
        if customer is None:
            if me is not None and me.is_guest:
                customer = me  # upgrade the guest in place
            else:
                customer = Customer(consents={}, acquisition={}, language=body.language or "hi")
                db.add(customer)
            if channel == "email":
                customer.email = destination
            else:
                customer.phone = destination
        elif me is not None and me.is_guest and me.id != customer.id:
            await _merge_guest(db, me, customer)
        customer.is_guest = False
        if channel == "email":
            customer.email_verified = True
        else:
            customer.phone_verified = True
    if body.device_id:
        customer.device_id = body.device_id
    if body.language:
        customer.language = body.language
    if body.whatsapp_opt_in and customer.phone:
        consents = dict(customer.consents or {})
        consents["whatsapp"] = {"granted": True, "at": now.isoformat()}
        customer.consents = consents
    customer.last_seen_at = now
    await db.flush()
    await audit(db, actor_type="customer", actor_id=customer.id, actor_name=None, action=f"login_{channel}",
                entity_type="customer", entity_id=customer.id, details={"purpose": body.purpose}, ip=client_ip(request))
    await db.commit()
    return session(customer)


# ---------------------------------------------------------------- profile
@router.get("/me")
async def get_me(me: Me) -> dict:
    return {"customer": customer_self(me)}


@router.patch("/me")
async def update_me(body: ProfileUpdate, me: Me, db: DB) -> dict:
    if body.name is not None:
        me.name = body.name.strip() or None
    if body.language:
        me.language = body.language
    if body.push_token is not None:
        me.push_token = body.push_token or None
    if body.consents:
        consents = dict(me.consents or {})
        for key, granted in body.consents.items():
            consents[key] = {"granted": bool(granted), "at": utcnow().isoformat()}
        me.consents = consents
        if body.consents.get("reminders") is False:
            await db.execute(update(Application).where(Application.customer_id == me.id).values(nudges_paused=True))
        elif body.consents.get("reminders") is True:
            await db.execute(update(Application).where(Application.customer_id == me.id).values(nudges_paused=False))
    await db.commit()
    return {"customer": customer_self(me)}


@router.get("/me/notifications")
async def my_notifications(me: Me, db: DB) -> dict:
    rows = (
        await db.execute(
            select(Notification).where(Notification.customer_id == me.id, Notification.template != "otp")
            .order_by(Notification.created_at.desc()).limit(50)
        )
    ).scalars().all()
    seen: set[tuple] = set()
    items = []
    for n in rows:  # one entry per message even if sent on several channels
        key = (n.template, n.application_id, n.created_at.replace(second=0, microsecond=0))
        if key in seen:
            continue
        seen.add(key)
        v = notification_view(n)
        v.pop("to", None)
        items.append(v)
    return {"notifications": items}


@router.get("/me/export")
async def export_my_data(me: Me, db: DB) -> dict:
    """DPDP Act: a copy of everything Credit Paisa holds about the customer."""
    apps = (await db.execute(select(Application).where(Application.customer_id == me.id))).scalars().all()
    clicks = (await db.execute(select(LenderClick).where(LenderClick.customer_id == me.id))).scalars().all()
    tickets = (await db.execute(select(Ticket).where(Ticket.customer_id == me.id))).scalars().all()
    convs = (await db.execute(select(Conversation).where(Conversation.customer_id == me.id))).scalars().all()
    messages = []
    for c in convs:
        msgs = (await db.execute(select(Message).where(Message.conversation_id == c.id, Message.role.in_(("user", "assistant", "staff")))
                                 .order_by(Message.created_at))).scalars().all()
        messages.extend({"conversation_id": c.id, "role": m.role, "text": m.text, "at": iso(m.created_at)} for m in msgs)
    for c in clicks:
        await db.refresh(c, ["lender"])
    return {
        "exported_at": utcnow().isoformat(),
        "customer": customer_self(me),
        "applications": [application_self(a) for a in apps],
        "lender_redirects": [click_view(c) for c in clicks],
        "support_tickets": [ticket_self(t) for t in tickets],
        "conversations": messages,
    }


@router.post("/me/delete")
async def request_deletion(me: Me, db: DB) -> dict:
    """Erasure request. Staff complete it within 30 days, keeping only what the law requires."""
    if me.deletion_requested_at is None:
        me.deletion_requested_at = utcnow()
        ref = await new_ticket_ref(db)
        db.add(Ticket(ref_no=ref, customer_id=me.id, category="data_privacy", subject="Account deletion request",
                      description="Customer asked to delete their account and personal data (DPDP Act).",
                      priority="high", channel="app"))
        await audit(db, actor_type="customer", actor_id=me.id, actor_name=None, action="deletion_requested",
                    entity_type="customer", entity_id=me.id)
        apps = (await db.execute(select(Application).where(Application.customer_id == me.id))).scalars().all()
        for a in apps:
            a.nudges_paused = True
            await log_event(db, a, "deletion_requested")
        await db.commit()
    return {"ok": True, "requested_at": iso(me.deletion_requested_at)}
