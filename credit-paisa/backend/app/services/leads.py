"""Tele-sales leads: who gets called, by whom, and what happened on the call.

The rule the business asked for, in one place:

  * a customer who signed in with OTP and then stopped at 20%, 30% or 50% of the journey is
    worth a call, so a lead is raised for them;
  * leads go out automatically, by availability — nobody picks from a shared pool;
  * no executive is given more than `daily_lead_cap` leads in an IST day (100 by default);
  * nobody is given a new lead while they are already sitting on `max_uncontacted` leads they
    have not called yet (10 by default), however available they say they are;
  * language first, then least loaded, then whoever has waited longest. A lead in Tamil does
    not go to someone who cannot hold a call in Tamil.

One application has at most one open lead. If the customer comes back, gets further and stops
again, the open lead moves up a band rather than a second one appearing beside it.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import utcnow
from ..models import Application, Customer, Lead, LeadActivity, StaffUser
from ..security import has_perm
from .common import IST

# The progress points where someone stopping is worth a phone call.
BANDS = (20, 30, 50)
OPEN_STATUSES = ("new", "assigned", "contacted", "callback")
UNCONTACTED_STATUSES = ("new", "assigned")
CLOSED_STATUSES = ("converted", "lost", "closed")

# What the executive picks at the end of a call, and what it does to the lead.
DISPOSITIONS: dict[str, dict[str, Any]] = {
    "interested": {"label": "Interested, will finish", "status": "contacted", "priority": "hot"},
    "call_back": {"label": "Asked to call back", "status": "callback", "needs_time": True},
    "no_answer": {"label": "No answer", "status": "callback", "retry_hours": 4},
    "switched_off": {"label": "Phone switched off", "status": "callback", "retry_hours": 6},
    "busy": {"label": "Busy, call later", "status": "callback", "retry_hours": 2},
    "language_barrier": {"label": "Language problem", "status": "new", "reassign": True},
    "wrong_number": {"label": "Wrong number", "status": "lost"},
    "not_interested": {"label": "Not interested", "status": "lost"},
    "took_loan_elsewhere": {"label": "Took a loan elsewhere", "status": "lost"},
    "not_eligible": {"label": "Not eligible anywhere", "status": "lost"},
    "do_not_call": {"label": "Asked not to be called", "status": "closed"},
    "converted": {"label": "Finished the application", "status": "converted"},
}
# After this many tries with nobody picking up, stop dialling and let the reminders do it.
MAX_ATTEMPTS = 5
AVAILABILITY = ("available", "busy", "break", "offline")


class LeadError(ValueError):
    """Something the caller asked for does not apply to this lead."""


def band_for(progress_pct: int) -> int:
    """The highest band this progress has passed, or 0 if it has passed none."""
    passed = [b for b in BANDS if progress_pct >= b]
    return max(passed) if passed else 0


def priority_for(app: Application, band: int) -> str:
    """How warm the lead is. Further in and bigger ticket means call them first."""
    if band >= 50 or app.status in ("offers_ready", "no_offers"):
        return "hot"
    if band >= 30 or (app.loan_amount or 0) >= 200_000:
        return "warm"
    return "cold"


def day_start(now: datetime | None = None) -> datetime:
    """Midnight IST — the day the daily cap counts against."""
    now = (now or utcnow()).astimezone(IST)
    return datetime.combine(now.date(), time.min, tzinfo=IST)


# ---------------------------------------------------------------- raising leads
async def open_lead_for(db: AsyncSession, application_id: str) -> Lead | None:
    return (await db.execute(
        select(Lead).where(Lead.application_id == application_id, Lead.status.in_(OPEN_STATUSES))
    )).scalars().first()


async def raise_for_application(
    db: AsyncSession,
    app: Application,
    customer: Customer,
    *,
    source: str = "dropoff",
    now: datetime | None = None,
) -> Lead | None:
    """One lead per stuck application. Returns it only when something actually changed.

    Only for customers who verified a phone: a lead with no number to dial is not a lead, and
    a guest never agreed to be called.
    """
    now = now or utcnow()
    if not (customer.phone and customer.phone_verified) or customer.status != "active":
        return None
    if (customer.consents or {}).get("calls", {}).get("granted") is False:
        return None
    band = band_for(app.progress_pct)
    if band == 0 and source == "dropoff":
        return None  # too early to be worth anyone's time
    existing = await open_lead_for(db, app.id)
    if existing is not None:
        if band <= existing.band:
            return None  # same place they were last time; nothing new to say
        existing.band = band
        existing.priority = priority_for(app, band)
        existing.progress_pct = app.progress_pct
        existing.updated_at = now
        db.add(LeadActivity(lead_id=existing.id, type="status", staff_name="System",
                            notes=f"Customer got further and stopped again at {app.progress_pct}%."))
        return existing
    lead = Lead(
        application_id=app.id, customer_id=customer.id, source=source, band=band,
        priority=priority_for(app, band), language=app.language or customer.language or "hi",
        city=app.city, state=app.state, loan_amount=app.loan_amount,
        progress_pct=app.progress_pct, created_at=now, updated_at=now,
    )
    db.add(lead)
    await db.flush()
    db.add(LeadActivity(lead_id=lead.id, type="status", staff_name="System",
                        notes=f"Raised automatically: stopped at {app.progress_pct}% ({source})."))
    return lead


# ---------------------------------------------------------------- the assignment engine
async def _counts(db: AsyncSession, staff_ids: list[str], since: datetime) -> dict[str, dict[str, int]]:
    """Per executive: leads given today, leads they have not called yet, leads still open."""
    out = {sid: {"today": 0, "uncontacted": 0, "open": 0} for sid in staff_ids}
    if not staff_ids:
        return out
    today = (await db.execute(
        select(Lead.assigned_staff_id, func.count()).where(
            Lead.assigned_staff_id.in_(staff_ids), Lead.assigned_at >= since
        ).group_by(Lead.assigned_staff_id)
    )).all()
    for sid, n in today:
        out[sid]["today"] = n
    rows = (await db.execute(
        select(Lead.assigned_staff_id, Lead.status, func.count()).where(
            Lead.assigned_staff_id.in_(staff_ids), Lead.status.in_(OPEN_STATUSES)
        ).group_by(Lead.assigned_staff_id, Lead.status)
    )).all()
    for sid, status, n in rows:
        out[sid]["open"] += n
        if status in UNCONTACTED_STATUSES:
            out[sid]["uncontacted"] += n
    return out


async def available_agents(db: AsyncSession) -> list[StaffUser]:
    rows = (await db.execute(select(StaffUser).where(StaffUser.is_active.is_(True)))).scalars().all()
    return [s for s in rows if has_perm(s.role, "leads:work")]


def speaks(agent: StaffUser, language: str) -> bool:
    """True when this executive has said they can hold a call in this language."""
    return bool(agent.languages) and language in agent.languages


async def pick_agent(
    db: AsyncSession,
    lead: Lead,
    agents: list[StaffUser] | None = None,
    counts: dict[str, dict[str, int]] | None = None,
    *,
    now: datetime | None = None,
) -> StaffUser | None:
    """Who should call this person. None means nobody can take it right now."""
    now = now or utcnow()
    agents = [a for a in (agents if agents is not None else await available_agents(db))
              if a.availability == "available"]
    if not agents:
        return None
    counts = counts if counts is not None else await _counts(db, [a.id for a in agents], day_start(now))
    free = [
        a for a in agents
        if counts.get(a.id, {}).get("today", 0) < a.daily_lead_cap
        and counts.get(a.id, {}).get("uncontacted", 0) < a.max_uncontacted
    ]
    if not free:
        return None
    # Someone who said they speak the language first; someone who named none is the fallback.
    speakers = [a for a in free if speaks(a, lead.language)]
    pool = speakers or [a for a in free if not a.languages]
    if not pool:
        return None  # nobody who can hold the call in this language; it waits
    pool.sort(key=lambda a: (
        counts.get(a.id, {}).get("open", 0),
        counts.get(a.id, {}).get("today", 0),
        a.last_assigned_at or datetime.min.replace(tzinfo=IST),
        a.name,
    ))
    return pool[0]


async def assign(db: AsyncSession, lead: Lead, agent: StaffUser, *, by: str = "auto",
                 now: datetime | None = None) -> None:
    now = now or utcnow()
    previous = lead.assigned_staff_id
    lead.assigned_staff_id = agent.id
    lead.assigned_at = now
    lead.status = "assigned" if lead.status in ("new", "assigned") else lead.status
    lead.updated_at = now
    agent.last_assigned_at = now
    db.add(LeadActivity(lead_id=lead.id, staff_id=agent.id, staff_name=agent.name, type="assigned",
                        notes=f"{'Reassigned' if previous else 'Assigned'} to {agent.name} ({by})."))


async def run_assignment(db: AsyncSession, now: datetime | None = None, limit: int = 300) -> dict[str, int]:
    """Hand out everything waiting. Runs on the same sweep as the reminders.

    Also releases a lead whose owner went offline without calling it, so an idle lead does not
    sit in a logged-out person's queue all day.
    """
    now = now or utcnow()
    summary = {"assigned": 0, "released": 0, "waiting": 0}
    agents = await available_agents(db)
    by_id = {a.id: a for a in agents}

    orphans = (await db.execute(
        select(Lead).where(Lead.status == "assigned", Lead.assigned_staff_id.is_not(None)).limit(limit)
    )).scalars().all()
    for lead in orphans:
        owner = by_id.get(lead.assigned_staff_id or "")
        if owner is None or owner.availability == "offline":
            lead.assigned_staff_id = None
            lead.status = "new"
            lead.updated_at = now
            summary["released"] += 1
            db.add(LeadActivity(lead_id=lead.id, type="status", staff_name="System",
                                notes="Owner went offline before calling; back in the queue."))

    waiting = (await db.execute(
        select(Lead).where(Lead.status == "new").order_by(
            Lead.priority == "cold", Lead.priority == "warm", Lead.created_at
        ).limit(limit)
    )).scalars().all()
    counts = await _counts(db, [a.id for a in agents], day_start(now))
    for lead in waiting:
        agent = await pick_agent(db, lead, agents, counts, now=now)
        if agent is None:
            summary["waiting"] += 1
            continue
        await assign(db, lead, agent, by="auto", now=now)
        counts[agent.id]["today"] += 1
        counts[agent.id]["uncontacted"] += 1
        counts[agent.id]["open"] += 1
        summary["assigned"] += 1
    return summary


async def due_callbacks(db: AsyncSession, now: datetime | None = None) -> int:
    """A callback whose time has come goes back to the top of its owner's queue."""
    now = now or utcnow()
    rows = (await db.execute(
        select(Lead).where(Lead.status == "callback", Lead.callback_at.is_not(None), Lead.callback_at <= now)
    )).scalars().all()
    for lead in rows:
        lead.status = "assigned" if lead.assigned_staff_id else "new"
        lead.priority = "hot"
        lead.updated_at = now
    return len(rows)


# ---------------------------------------------------------------- working a lead
async def record_call(
    db: AsyncSession,
    lead: Lead,
    staff: StaffUser,
    *,
    disposition: str,
    notes: str | None = None,
    callback_at: datetime | None = None,
    duration_seconds: int | None = None,
    now: datetime | None = None,
) -> Lead:
    now = now or utcnow()
    rule = DISPOSITIONS.get(disposition)
    if rule is None:
        raise LeadError(f"Unknown call outcome '{disposition}'")
    if rule.get("needs_time") and callback_at is None:
        raise LeadError("Pick the day and time the customer asked to be called back on")
    if callback_at is not None and callback_at <= now:
        raise LeadError("The callback time must be in the future")

    lead.attempts += 1
    lead.disposition = disposition
    lead.last_contact_at = now
    lead.first_contact_at = lead.first_contact_at or now
    lead.status = rule["status"]
    if "priority" in rule:
        lead.priority = rule["priority"]
    if rule.get("retry_hours"):
        lead.callback_at = callback_at or (now + timedelta(hours=int(rule["retry_hours"])))
    elif callback_at is not None:
        lead.callback_at = callback_at
    else:
        lead.callback_at = None
    if rule["status"] in CLOSED_STATUSES:
        lead.closed_at = now
        lead.callback_at = None
    if rule.get("reassign"):
        # Someone else should call: free it, and never hand it back to this person.
        lead.assigned_staff_id = None
        lead.status = "new"
    if lead.attempts >= MAX_ATTEMPTS and lead.status == "callback" and disposition in ("no_answer", "switched_off"):
        lead.status = "lost"
        lead.disposition = "no_answer"
        lead.closed_at = now
        lead.callback_at = None
    lead.updated_at = now
    db.add(LeadActivity(lead_id=lead.id, staff_id=staff.id, staff_name=staff.name, type="call",
                        disposition=disposition, notes=notes, duration_seconds=duration_seconds))
    return lead


# ---------------------------------------------------------------- views
def lead_view(lead: Lead, *, customer: Customer | None = None, app: Application | None = None,
              owner: StaffUser | None = None, phone: str | None = None) -> dict[str, Any]:
    return {
        "id": lead.id,
        "application_id": lead.application_id,
        "customer_id": lead.customer_id,
        "ref_no": app.ref_no if app else None,
        "name": ((app.data or {}).get("full_name") if app else None) or (customer.name if customer else None),
        "phone": phone,
        "source": lead.source,
        "band": lead.band,
        "status": lead.status,
        "priority": lead.priority,
        "assigned_staff_id": lead.assigned_staff_id,
        "assigned_to": owner.name if owner else None,
        "assigned_at": lead.assigned_at.isoformat() if lead.assigned_at else None,
        "attempts": lead.attempts,
        "disposition": lead.disposition,
        "callback_at": lead.callback_at.isoformat() if lead.callback_at else None,
        "language": lead.language,
        "city": lead.city,
        "state": lead.state,
        "loan_amount": lead.loan_amount,
        "progress_pct": lead.progress_pct,
        "app_status": app.status if app else None,
        "notes": lead.notes,
        "first_contact_at": lead.first_contact_at.isoformat() if lead.first_contact_at else None,
        "last_contact_at": lead.last_contact_at.isoformat() if lead.last_contact_at else None,
        "created_at": lead.created_at.isoformat() if lead.created_at else None,
        "closed_at": lead.closed_at.isoformat() if lead.closed_at else None,
    }


def activity_view(a: LeadActivity) -> dict[str, Any]:
    return {
        "id": a.id,
        "type": a.type,
        "staff_name": a.staff_name,
        "disposition": a.disposition,
        "notes": a.notes,
        "duration_seconds": a.duration_seconds,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


async def team_board(db: AsyncSession, now: datetime | None = None) -> dict[str, Any]:
    """What a supervisor needs: who is on, what each is holding, and today's numbers."""
    now = now or utcnow()
    since = day_start(now)
    agents = await available_agents(db)
    counts = await _counts(db, [a.id for a in agents], since)
    done_today = dict((await db.execute(
        select(Lead.assigned_staff_id, func.count()).where(
            Lead.assigned_staff_id.in_([a.id for a in agents] or [""]),
            Lead.last_contact_at >= since,
        ).group_by(Lead.assigned_staff_id)
    )).all())
    status_rows = dict((await db.execute(
        select(Lead.status, func.count()).group_by(Lead.status)
    )).all())
    converted = (await db.execute(
        select(func.count()).select_from(Lead).where(Lead.status == "converted", Lead.closed_at >= since)
    )).scalar() or 0
    return {
        "agents": [
            {
                "id": a.id, "name": a.name, "email": a.email, "availability": a.availability,
                "languages": a.languages, "daily_lead_cap": a.daily_lead_cap,
                "max_uncontacted": a.max_uncontacted,
                "assigned_today": counts.get(a.id, {}).get("today", 0),
                "uncontacted": counts.get(a.id, {}).get("uncontacted", 0),
                "open": counts.get(a.id, {}).get("open", 0),
                "called_today": done_today.get(a.id, 0),
                "at_daily_cap": counts.get(a.id, {}).get("today", 0) >= a.daily_lead_cap,
                "at_uncontacted_cap": counts.get(a.id, {}).get("uncontacted", 0) >= a.max_uncontacted,
            }
            for a in sorted(agents, key=lambda s: (s.availability != "available", s.name))
        ],
        "queue": {
            "unassigned": status_rows.get("new", 0),
            "assigned": status_rows.get("assigned", 0),
            "contacted": status_rows.get("contacted", 0),
            "callback": status_rows.get("callback", 0),
        },
        "today": {
            "converted": converted,
            "called": sum(done_today.values()),
            "handed_out": sum(c["today"] for c in counts.values()),
        },
    }
