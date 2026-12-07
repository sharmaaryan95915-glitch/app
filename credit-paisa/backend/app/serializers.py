"""Model -> JSON helpers. Staff views mask personal data unless the role has 'pii'."""

from __future__ import annotations

from typing import Any

from .models import (
    Application,
    Conversation,
    Customer,
    LenderClick,
    Message,
    Notification,
    StaffUser,
    Ticket,
    TicketMessage,
)
from .security import has_perm, mask_email, mask_phone
from .services.journey import (
    STEP_TITLES,
    is_complete,
    missing_required,
    next_field_to_ask,
    public_view,
)
from .services.kyc import kyc_admin_view, kyc_view


def iso(dt) -> str | None:
    return dt.isoformat() if dt else None


def customer_self(c: Customer) -> dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "phone": c.phone,
        "phone_verified": c.phone_verified,
        "email": c.email,
        "email_verified": c.email_verified,
        "is_guest": c.is_guest,
        "language": c.language,
        "city": c.city,
        "state": c.state,
        "consents": c.consents or {},
        "kyc": kyc_view(c),
        "created_at": iso(c.created_at),
    }


def application_self(app: Application) -> dict[str, Any]:
    data = app.data or {}
    return {
        "id": app.id,
        "ref_no": app.ref_no,
        "status": app.status,
        "current_step": app.current_step,
        "current_step_title": STEP_TITLES.get(app.current_step, app.current_step),
        "progress_pct": app.progress_pct,
        "channel": app.channel,
        "language": app.language,
        "data": public_view(data),
        "missing_required": missing_required(data),
        "next_field": next_field_to_ask(data),
        "is_complete": is_complete(data),
        "consent_given": app.consent_share,
        "eligible_count": app.eligible_count,
        "best_offer_amount": app.best_offer_amount,
        "created_at": iso(app.created_at),
        "updated_at": iso(app.last_activity_at),
        "submitted_at": iso(app.submitted_at),
        "resume_token": app.resume_token,
    }


def click_view(c: LenderClick) -> dict[str, Any]:
    return {
        "id": c.id,
        "lender": {"id": c.lender.id, "name": c.lender.name, "brand_color": c.lender.brand_color,
                   "logo_url": c.lender.logo_url} if c.lender else None,
        "amount": c.amount,
        "status": c.status,
        "status_source": c.status_source,
        "disbursed_amount": c.disbursed_amount,
        "created_at": iso(c.created_at),
        "status_updated_at": iso(c.status_updated_at),
    }


def message_view(m: Message) -> dict[str, Any]:
    return {
        "id": m.id,
        "role": m.role,
        "text": m.text,
        "input_mode": m.input_mode,
        "language": m.language,
        "created_at": iso(m.created_at),
    }


def conversation_self(c: Conversation) -> dict[str, Any]:
    return {
        "id": c.id,
        "application_id": c.application_id,
        "channel": c.channel,
        "language": c.language,
        "status": c.status,
        "engine": c.engine,
        "message_count": c.message_count,
        "last_message_at": iso(c.last_message_at),
    }


def ticket_self(t: Ticket) -> dict[str, Any]:
    return {
        "id": t.id,
        "ref_no": t.ref_no,
        "category": t.category,
        "subject": t.subject,
        "description": t.description,
        "status": t.status,
        "priority": t.priority,
        "channel": t.channel,
        "application_id": t.application_id,
        "created_at": iso(t.created_at),
        "updated_at": iso(t.updated_at),
        "resolved_at": iso(t.resolved_at),
        "csat": t.csat,
    }


def ticket_message_view(m: TicketMessage) -> dict[str, Any]:
    return {
        "id": m.id,
        "author_type": m.author_type,
        "author_name": m.author_name,
        "body": m.body,
        "internal": m.internal,
        "created_at": iso(m.created_at),
    }


def notification_view(n: Notification, *, pii: bool = True) -> dict[str, Any]:
    to = n.to
    if not pii:
        to = mask_email(to) if "@" in (to or "") else (mask_phone(to) if n.channel in ("sms", "whatsapp") else "push-token")
    return {
        "id": n.id,
        "customer_id": n.customer_id,
        "application_id": n.application_id,
        "channel": n.channel,
        "template": n.template,
        "language": n.language,
        "to": to,
        "subject": n.subject,
        "body": n.body,
        "link": n.link,
        "status": n.status,
        "provider": n.provider,
        "error": n.error,
        "created_at": iso(n.created_at),
        "sent_at": iso(n.sent_at),
        "clicked_at": iso(n.clicked_at),
    }


# ---------------------------------------------------------------- staff views
def customer_admin(c: Customer, *, pii: bool) -> dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "phone": c.phone if pii else mask_phone(c.phone),
        "phone_verified": c.phone_verified,
        "email": c.email if pii else mask_email(c.email),
        "email_verified": c.email_verified,
        "is_guest": c.is_guest,
        "language": c.language,
        "status": c.status,
        "city": c.city,
        "state": c.state,
        "pincode": c.pincode,
        "consents": c.consents or {},
        "kyc": kyc_admin_view(c, pii=pii),
        "acquisition": c.acquisition or {},
        "created_at": iso(c.created_at),
        "last_seen_at": iso(c.last_seen_at),
        "deletion_requested_at": iso(c.deletion_requested_at),
    }


def application_admin(app: Application, customer: Customer | None, *, pii: bool) -> dict[str, Any]:
    data = public_view(app.data or {})
    if not pii:
        for key in ("email",):
            if data.get(key):
                data[key] = mask_email(data[key])
    return {
        **application_self(app),
        "data": data,
        "customer": customer_admin(customer, pii=pii) if customer else None,
        "city": app.city,
        "state": app.state,
        "city_tier": app.city_tier,
        "loan_purpose": app.loan_purpose,
        "loan_amount": app.loan_amount,
        "employment_type": app.employment_type,
        "monthly_income": app.monthly_income,
        "channels_used": app.channels_used or [],
        "nudge_count": app.nudge_count,
        "last_nudge_at": iso(app.last_nudge_at),
        "nudges_paused": app.nudges_paused,
        "resumed_count": app.resumed_count,
        "staff_notes": app.staff_notes,
        "last_activity_at": iso(app.last_activity_at),
        "resume_token": None,
    }


def staff_view(s: StaffUser) -> dict[str, Any]:
    return {
        "id": s.id,
        "name": s.name,
        "email": s.email,
        "role": s.role,
        "is_active": s.is_active,
        "last_login_at": iso(s.last_login_at),
        "created_at": iso(s.created_at),
        # Tele-calling. Only the lead queue reads these; they are harmless everywhere else.
        "availability": s.availability,
        "languages": s.languages or [],
        "daily_lead_cap": s.daily_lead_cap,
        "max_uncontacted": s.max_uncontacted,
        "works_leads": has_perm(s.role, "leads:work"),
    }
