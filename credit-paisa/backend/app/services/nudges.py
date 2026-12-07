"""Resume-journey reminders for customers who stopped mid-application.

Schedule (editable in Admin > Drop-offs > Reminder settings): after 30 minutes,
1 day and 3 days of inactivity, on push / WhatsApp / SMS / email. Each message
carries a personal link `/r/<resume_token>` that reopens the app on the exact
step. No reminders during quiet hours (9 PM - 9 AM IST); "STOP" or the in-app
switch turns them off. Untouched applications expire after 30 days.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, exists, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import utcnow
from ..i18n import format_inr
from ..models import Application, Customer, LenderClick, Notification
from . import leads as lead_engine
from . import lender_tasks
from .common import get_setting, is_quiet_hours, log_event
from .notify import channels_for, notify_customer

log = logging.getLogger("creditpaisa.nudges")

OPEN_STATUSES = ("draft", "in_progress")
HELLO = {
    "en": "Hello", "hi": "नमस्ते", "bn": "নমস্কার", "mr": "नमस्कार", "te": "నమస్తే", "ta": "வணக்கம்",
    "gu": "નમસ્તે", "kn": "ನಮಸ್ಕಾರ", "ml": "നമസ്കാരം", "pa": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ", "or": "ନମସ୍କାର",
}


class NudgeError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def resume_link(app: Application, notification_id: str | None = None) -> str:
    base = f"{settings.public_base_url.rstrip('/')}/r/{app.resume_token}"
    return f"{base}?n={notification_id}" if notification_id else base


def first_name(customer: Customer, app: Application) -> str:
    name = (app.data or {}).get("full_name") or customer.name
    if name:
        return name.split()[0]
    return HELLO.get(customer.language or "hi", "Namaste")


def reminders_allowed(customer: Customer) -> bool:
    pref = (customer.consents or {}).get("reminders")
    return not (isinstance(pref, dict) and pref.get("granted") is False)


def hour_label(hour: int) -> str:
    """21 -> "9 PM", 0 -> "12 AM"."""
    h = int(hour) % 24
    return f"{h % 12 or 12} {'AM' if h < 12 else 'PM'}"


async def send_resume_nudge(
    db: AsyncSession,
    app: Application,
    *,
    manual: bool = False,
    staff_name: str | None = None,
    channels: list[str] | None = None,
    now: datetime | None = None,
) -> list[Notification]:
    now = now or utcnow()
    cfg = await get_setting(db, "nudges")
    if is_quiet_hours(now, cfg["quiet_start_hour"], cfg["quiet_end_hour"]):
        raise NudgeError("quiet_hours", f"Quiet hours ({hour_label(cfg['quiet_start_hour'])} to "
                         f"{hour_label(cfg['quiet_end_hour'])} IST): reminders are not sent now.")
    customer = await db.get(Customer, app.customer_id)
    if customer is None or customer.status != "active":
        raise NudgeError("customer_inactive", "Customer is not active.")
    if not reminders_allowed(customer):
        raise NudgeError("opted_out", "Customer has turned off reminders.")
    if not await channels_for(db, customer, channels or cfg["channels"]):
        raise NudgeError("unreachable", "No channel is both reachable for this customer and switched on "
                         "in Integrations.")

    if app.status == "offers_ready":
        template = "offers_ready"
        params: dict[str, Any] = {
            "name": first_name(customer, app),
            "count": app.eligible_count,
            "amount": format_inr(app.best_offer_amount),
        }
    else:
        template = f"resume_{min(app.nudge_count + 1, 3)}"
        params = {"name": first_name(customer, app), "progress": app.progress_pct}
    notes = await notify_customer(
        db, customer, template, params=params, link_builder=lambda nid: resume_link(app, nid),
        application_id=app.id, channels=channels or cfg["channels"],
    )
    if not notes:
        raise NudgeError("unreachable", "No channel available for this customer.")
    app.nudge_count += 1
    app.last_nudge_at = now
    await log_event(
        db, app, "nudge_sent",
        payload={"template": template, "channels": [n.channel for n in notes], "manual": manual, "by": staff_name},
    )
    return notes


RUN_LOCK_KEY = 7_243_001  # any constant; identifies the reminder run in pg advisory locks


async def _claim_run(db: AsyncSession) -> bool:
    """With several API replicas on PostgreSQL only one runs the reminders at a time.
    The lock is released when the caller's transaction commits."""
    if db.get_bind().dialect.name != "postgresql":
        return True
    return bool((await db.execute(text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": RUN_LOCK_KEY})).scalar())


async def run_due_nudges(db: AsyncSession, now: datetime | None = None) -> dict[str, Any]:
    now = now or utcnow()
    cfg = await get_setting(db, "nudges")
    summary = {"sent": 0, "skipped": 0, "expired": 0, "quiet_hours": False, "lender_steps": 0,
               "leads_raised": 0, "leads_assigned": 0}
    if not cfg.get("enabled", True) or not await _claim_run(db):
        return summary

    # 1. Expire abandoned applications
    cutoff = now - timedelta(days=int(cfg["expire_after_days"]))
    stale = (
        await db.execute(
            select(Application).where(Application.status.in_(OPEN_STATUSES), Application.last_activity_at < cutoff)
        )
    ).scalars().all()
    for app in stale:
        app.status = "expired"
        await log_event(db, app, "expired", payload={"inactive_days": int(cfg["expire_after_days"])})
        summary["expired"] += 1

    if is_quiet_hours(now, cfg["quiet_start_hour"], cfg["quiet_end_hour"]):
        summary["quiet_hours"] = True
        return summary

    delays: list[int] = [int(d) for d in cfg["delays_minutes"]]
    candidates: list[Application] = []
    contactable = and_(
        Customer.status == "active",
        or_(
            and_(Customer.phone.is_not(None), Customer.phone_verified.is_(True)),
            Customer.email.is_not(None),
            Customer.push_token.is_not(None),
        ),
    )
    # 2. Drop-offs: in-progress applications idle longer than the next delay
    for idx, minutes in enumerate(delays):
        idle_since = now - timedelta(minutes=minutes)
        rows = (
            await db.execute(
                select(Application).join(Customer, Customer.id == Application.customer_id).where(
                    contactable,
                    Application.status.in_(OPEN_STATUSES),
                    Application.nudges_paused.is_(False),
                    Application.nudge_count == idx,
                    Application.last_activity_at <= idle_since,
                    or_(Application.last_nudge_at.is_(None), Application.last_nudge_at <= idle_since),
                ).limit(200)
            )
        ).scalars().all()
        candidates.extend(rows)
    # 3. Offers shown but the customer never went to a lender
    offers_idle = now - timedelta(hours=int(cfg["offers_reminder_hours"]))
    rows = (
        await db.execute(
            select(Application).join(Customer, Customer.id == Application.customer_id).where(
                contactable,
                Application.status == "offers_ready",
                Application.nudges_paused.is_(False),
                Application.nudge_count == 0,
                Application.last_activity_at <= offers_idle,
                ~exists().where(and_(LenderClick.application_id == Application.id)),
            ).limit(200)
        )
    ).scalars().all()
    candidates.extend(rows)

    # 4. Steps a lender is still waiting for (KYC, NACH, agreement) — chased on the same
    # schedule, so quiet hours and the opt-out are already honoured above.
    summary["lender_steps"] = await lender_tasks.remind_due(db, now)

    # 5. Leads for the tele-sales team: a customer who signed in with OTP and then stopped at
    # 20 / 30 / 50% gets a call, not only a reminder. Raising and handing out are separate so
    # a lead raised at 9 PM is still waiting for whoever comes on shift in the morning.
    summary.update(await _raise_and_assign_leads(db, now))

    for app in candidates:
        try:
            await send_resume_nudge(db, app, now=now)
            summary["sent"] += 1
        except NudgeError as e:
            summary["skipped"] += 1
            if e.code in ("opted_out", "customer_inactive"):
                app.nudges_paused = True  # visible to staff as "Reminders paused"
                await log_event(db, app, "nudges_paused", payload={"reason": e.code})
    return summary


async def _raise_and_assign_leads(db: AsyncSession, now: datetime) -> dict[str, int]:
    cfg = await get_setting(db, "leads")
    if not cfg.get("enabled", True):
        return {"leads_raised": 0, "leads_assigned": 0}
    idle_since = now - timedelta(minutes=int(cfg["idle_minutes"]))
    rows = (
        await db.execute(
            select(Application, Customer).join(Customer, Customer.id == Application.customer_id).where(
                Customer.status == "active",
                Customer.phone.is_not(None),
                Customer.phone_verified.is_(True),
                Application.status.in_([*OPEN_STATUSES, "offers_ready", "no_offers"]),
                Application.progress_pct >= lead_engine.BANDS[0],
                Application.last_activity_at <= idle_since,
            ).limit(300)
        )
    ).all()
    raised = 0
    for app, customer in rows:
        source = "offers_idle" if app.status == "offers_ready" else "no_offers" if app.status == "no_offers" else "dropoff"
        if await lead_engine.raise_for_application(db, app, customer, source=source, now=now):
            raised += 1
    await lead_engine.due_callbacks(db, now)
    handed = await lead_engine.run_assignment(db, now)
    return {"leads_raised": raised, "leads_assigned": handed["assigned"]}
