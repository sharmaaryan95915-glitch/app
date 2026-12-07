"""Small shared helpers: reference numbers, audit log, journey events, app settings."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import utcnow
from ..models import Application, ApplicationEvent, AppSetting, AuditLog, Counter

IST = timezone(timedelta(hours=5, minutes=30))


async def next_counter(db: AsyncSession, name: str, start: int = 1000) -> int:
    res = await db.execute(
        update(Counter).where(Counter.name == name).values(value=Counter.value + 1).returning(Counter.value)
    )
    value = res.scalar_one_or_none()
    if value is None:
        db.add(Counter(name=name, value=start))
        await db.flush()
        value = start
    return int(value)


async def new_application_ref(db: AsyncSession) -> str:
    n = await next_counter(db, "application", start=10001)
    return f"CP{utcnow().astimezone(IST):%y%m}{n:06d}"


async def new_ticket_ref(db: AsyncSession) -> str:
    n = await next_counter(db, "ticket", start=10001)
    return f"TKT{n}"


def new_resume_token() -> str:
    return secrets.token_urlsafe(24)


async def log_event(
    db: AsyncSession,
    app: Application,
    type_: str,
    *,
    step: str | None = None,
    payload: dict[str, Any] | None = None,
    at: datetime | None = None,
) -> ApplicationEvent:
    ev = ApplicationEvent(
        application_id=app.id,
        customer_id=app.customer_id,
        type=type_,
        step=step or app.current_step,
        payload=payload or {},
        created_at=at or utcnow(),
    )
    db.add(ev)
    return ev


async def audit(
    db: AsyncSession,
    *,
    actor_type: str,
    actor_id: str | None,
    actor_name: str | None,
    action: str,
    entity_type: str | None = None,
    entity_id: str | None = None,
    details: dict[str, Any] | None = None,
    ip: str | None = None,
) -> None:
    db.add(
        AuditLog(
            actor_type=actor_type,
            actor_id=actor_id,
            actor_name=actor_name,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details or {},
            ip=ip,
        )
    )


DEFAULT_SETTINGS: dict[str, Any] = {
    "support": {
        "phone": "1800-000-0000",
        "email": "support@creditpaisa.example",
        "whatsapp": "+91 90000 00000",
        "hours": "9 AM - 7 PM, Mon-Sat",
    },
    "grievance_officer": {
        "name": "Grievance Redressal Officer (update in Admin > Settings)",
        "email": "grievance@creditpaisa.example",
        "phone": "1800-000-0000",
        "address": "Credit Paisa, India",
        "response_days": 30,
    },
    "nudges": {
        "enabled": True,
        "delays_minutes": [30, 1440, 4320],  # 30 min, 1 day, 3 days of inactivity
        "channels": ["push", "whatsapp", "sms", "email"],
        "quiet_start_hour": 21,  # IST, no reminders 9 PM ..
        "quiet_end_hour": 9,  # .. to 9 AM
        "expire_after_days": 30,
        "offers_reminder_hours": 24,
    },
    "leads": {
        # A customer who stopped is called only after this long without activity, so nobody
        # is phoned while they are still typing.
        "enabled": True,
        "idle_minutes": 45,
        "daily_cap_default": 100,
        "max_uncontacted_default": 10,
    },
    "ai": {"enabled": True},
    "banner": {"enabled": False, "text": ""},
}


async def get_setting(db: AsyncSession, key: str) -> Any:
    row = await db.get(AppSetting, key)
    default = DEFAULT_SETTINGS.get(key)
    if row is None:
        return default
    if isinstance(default, dict) and isinstance(row.value, dict):
        return {**default, **row.value}
    return row.value


async def set_setting(db: AsyncSession, key: str, value: Any, by: str | None) -> Any:
    row = await db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key, value=value, updated_by=by)
        db.add(row)
    else:
        row.value = value
        row.updated_by = by
    return value


async def all_settings(db: AsyncSession) -> dict[str, Any]:
    rows = (await db.execute(select(AppSetting))).scalars().all()
    stored = {r.key: r.value for r in rows}
    out: dict[str, Any] = {}
    for key, default in DEFAULT_SETTINGS.items():
        val = stored.get(key, default)
        out[key] = {**default, **val} if isinstance(default, dict) and isinstance(val, dict) else val
    return out


def is_quiet_hours(now: datetime, start_hour: int = 21, end_hour: int = 9) -> bool:
    hour = now.astimezone(IST).hour
    if start_hour > end_hour:
        return hour >= start_hour or hour < end_hour
    return start_hour <= hour < end_hour


def next_quiet_end(now: datetime, end_hour: int = 9) -> datetime:
    local = now.astimezone(IST)
    target = local.replace(hour=end_hour, minute=0, second=0, microsecond=0)
    if target <= local:
        target += timedelta(days=1)
    return target.astimezone(timezone.utc)
