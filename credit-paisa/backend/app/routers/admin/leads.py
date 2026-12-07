"""Tele-sales: the lead queue, the call log and the team board.

Leads are raised and handed out by services/leads.py; this is the surface the in-house
calling team works on. A telecaller sees their own queue and nothing else; a manager sees
everyone's, can move a lead between people and can kick the engine by hand.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...db import get_db, utcnow
from ...models import Application, Customer, Lead, LeadActivity, StaffUser
from ...schemas import (
    AvailabilityIn,
    LeadAssignIn,
    LeadCallIn,
    LeadCreateIn,
    LeadNoteIn,
)
from ...security import client_ip, has_perm, mask_phone, require
from ...services import leads as engine
from ...services.common import audit

router = APIRouter(prefix="/api/admin", tags=["admin"])
DB = Annotated[AsyncSession, Depends(get_db)]
Worker = Annotated[StaffUser, Depends(require("leads:work"))]
Viewer = Annotated[StaffUser, Depends(require("leads"))]
Manager = Annotated[StaffUser, Depends(require("leads:assign"))]


def _phone(customer: Customer | None, staff: StaffUser) -> str | None:
    """The number to dial. Masked for anyone without the PII permission."""
    if customer is None or not customer.phone:
        return None
    return customer.phone if has_perm(staff.role, "pii") else mask_phone(customer.phone)


async def _hydrate(db: AsyncSession, rows: list[Lead], staff: StaffUser) -> list[dict[str, Any]]:
    if not rows:
        return []
    apps = {a.id: a for a in (await db.execute(
        select(Application).where(Application.id.in_([r.application_id for r in rows]))
    )).scalars().all()}
    customers = {c.id: c for c in (await db.execute(
        select(Customer).where(Customer.id.in_([r.customer_id for r in rows]))
    )).scalars().all()}
    owner_ids = [r.assigned_staff_id for r in rows if r.assigned_staff_id]
    owners = {s.id: s for s in (await db.execute(
        select(StaffUser).where(StaffUser.id.in_(owner_ids or [""]))
    )).scalars().all()}
    return [
        engine.lead_view(r, customer=customers.get(r.customer_id), app=apps.get(r.application_id),
                         owner=owners.get(r.assigned_staff_id or ""),
                         phone=_phone(customers.get(r.customer_id), staff))
        for r in rows
    ]


async def _owned(db: AsyncSession, lead_id: str, staff: StaffUser) -> Lead:
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(404, "Lead not found")
    if lead.assigned_staff_id not in (None, staff.id) and not has_perm(staff.role, "leads:assign"):
        raise HTTPException(403, "This lead belongs to someone else")
    return lead


# ---------------------------------------------------------------- the executive's own queue
@router.get("/leads/queue")
async def my_queue(staff: Worker, db: DB) -> dict:
    """What this person should call next: callbacks that are due, then hottest and oldest."""
    now = utcnow()
    rows = (await db.execute(
        select(Lead).where(
            Lead.assigned_staff_id == staff.id,
            Lead.status.in_(("assigned", "contacted", "callback")),
        ).order_by(
            Lead.status != "callback",
            Lead.callback_at,
            Lead.priority == "cold", Lead.priority == "warm",
            Lead.created_at,
        ).limit(100)
    )).scalars().all()
    due = [r for r in rows if r.status != "callback" or (r.callback_at and r.callback_at <= now)]
    later = [r for r in rows if r not in due]
    since = engine.day_start(now)
    called = (await db.execute(
        select(func.count()).select_from(Lead)
        .where(Lead.assigned_staff_id == staff.id, Lead.last_contact_at >= since)
    )).scalar() or 0
    converted = (await db.execute(
        select(func.count()).select_from(Lead)
        .where(Lead.assigned_staff_id == staff.id, Lead.status == "converted", Lead.closed_at >= since)
    )).scalar() or 0
    return {
        "availability": staff.availability,
        "now": [*(await _hydrate(db, due, staff))],
        "later": [*(await _hydrate(db, later, staff))],
        "today": {"called": called, "converted": converted, "in_queue": len(rows),
                  "uncontacted": len([r for r in rows if r.status == "assigned"])},
        "caps": {"daily_lead_cap": staff.daily_lead_cap, "max_uncontacted": staff.max_uncontacted},
        "dispositions": [{"value": k, "label": v["label"], "needs_time": bool(v.get("needs_time"))}
                         for k, v in engine.DISPOSITIONS.items()],
    }


@router.put("/leads/availability")
async def set_availability(body: AvailabilityIn, staff: Worker, db: DB) -> dict:
    """Going offline stops new leads; anything assigned but not yet called goes back to the
    queue on the next sweep so it is not stuck with someone who has left for the day."""
    staff.availability = body.availability
    staff.availability_at = utcnow()
    await db.commit()
    return {"availability": staff.availability}


# ---------------------------------------------------------------- the manager's board
@router.get("/leads/board")
async def board(staff: Viewer, db: DB) -> dict:
    return await engine.team_board(db)


@router.post("/leads/run-assignment")
async def run_assignment(staff: Manager, db: DB) -> dict:
    """Hand out everything waiting now, instead of at the next sweep."""
    result = await engine.run_assignment(db)
    await db.commit()
    return result


# ---------------------------------------------------------------- the list
@router.get("/leads")
async def list_leads(
    db: DB, staff: Viewer,
    status: str | None = None, priority: str | None = None, source: str | None = None,
    language: str | None = None, disposition: str | None = None, assigned_to: str | None = None,
    q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
) -> dict:
    query = select(Lead)
    if not has_perm(staff.role, "leads:assign"):
        query = query.where(Lead.assigned_staff_id == staff.id)  # a telecaller sees only their own
    elif assigned_to == "me":
        query = query.where(Lead.assigned_staff_id == staff.id)
    elif assigned_to == "none":
        query = query.where(Lead.assigned_staff_id.is_(None))
    elif assigned_to:
        query = query.where(Lead.assigned_staff_id == assigned_to)
    if status == "open":
        query = query.where(Lead.status.in_(engine.OPEN_STATUSES))
    elif status:
        query = query.where(Lead.status == status)
    for column, value in ((Lead.priority, priority), (Lead.source, source),
                          (Lead.language, language), (Lead.disposition, disposition)):
        if value:
            query = query.where(column == value)
    if q:
        term = f"%{q.strip()}%"
        query = query.join(Application, Application.id == Lead.application_id).where(
            or_(Application.ref_no.ilike(term), Lead.city.ilike(term))
        )
    total = (await db.execute(select(func.count()).select_from(query.subquery()))).scalar_one()
    rows = (await db.execute(
        query.order_by(Lead.updated_at.desc()).offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    counts = dict((await db.execute(select(Lead.status, func.count()).group_by(Lead.status))).all())
    return {"total": total, "page": page, "page_size": page_size,
            "items": await _hydrate(db, list(rows), staff), "counts": counts}


@router.post("/leads")
async def create_lead(body: LeadCreateIn, request: Request, staff: Manager, db: DB) -> dict:
    app = await db.get(Application, body.application_id)
    if app is None:
        raise HTTPException(404, "Application not found")
    customer = await db.get(Customer, app.customer_id)
    if customer is None:
        raise HTTPException(404, "Customer not found")
    lead = await engine.raise_for_application(db, app, customer, source="manual")
    if lead is None:
        raise HTTPException(409, "This customer already has an open lead, or has no verified phone number "
                                 "to call. Open the existing lead instead.")
    lead.priority = body.priority
    lead.notes = body.notes
    await engine.run_assignment(db)
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lead_created",
                entity_type="lead", entity_id=lead.id, ip=client_ip(request),
                details={"application": app.ref_no})
    await db.commit()
    return {"lead": (await _hydrate(db, [lead], staff))[0]}


# ---------------------------------------------------------------- one lead
@router.get("/leads/{lead_id}")
async def lead_detail(lead_id: str, staff: Viewer, db: DB) -> dict:
    lead = await _owned(db, lead_id, staff)
    app = await db.get(Application, lead.application_id)
    customer = await db.get(Customer, lead.customer_id)
    acts = (await db.execute(
        select(LeadActivity).where(LeadActivity.lead_id == lead.id).order_by(LeadActivity.created_at.desc())
    )).scalars().all()
    view = (await _hydrate(db, [lead], staff))[0]
    return {
        "lead": view,
        "activities": [engine.activity_view(a) for a in acts],
        "application": {
            "id": app.id, "ref_no": app.ref_no, "status": app.status, "current_step": app.current_step,
            "progress_pct": app.progress_pct, "missing": [], "data": app.data,
            "eligible_count": app.eligible_count, "best_offer_amount": app.best_offer_amount,
            "last_activity_at": app.last_activity_at.isoformat() if app.last_activity_at else None,
        } if app else None,
        "customer": {"id": customer.id, "name": customer.name, "language": customer.language,
                     "phone": _phone(customer, staff)} if customer else None,
    }


@router.post("/leads/{lead_id}/claim")
async def claim_lead(lead_id: str, staff: Worker, db: DB) -> dict:
    """Take an unassigned lead. Still subject to the caps — they exist for a reason."""
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(404, "Lead not found")
    if lead.assigned_staff_id and lead.assigned_staff_id != staff.id:
        raise HTTPException(409, "Someone else is already on this lead")
    picked = await engine.pick_agent(db, lead, [staff])
    if picked is None:
        raise HTTPException(409, "You are at your limit for today, or you have too many leads you have "
                                 "not called yet. Finish those first.")
    await engine.assign(db, lead, staff, by="claimed")
    await db.commit()
    return {"lead": (await _hydrate(db, [lead], staff))[0]}


@router.post("/leads/{lead_id}/call")
async def log_call(lead_id: str, body: LeadCallIn, request: Request, staff: Worker, db: DB) -> dict:
    """What happened on the call. This is the only record of it, so it is required."""
    lead = await _owned(db, lead_id, staff)
    try:
        await engine.record_call(db, lead, staff, disposition=body.disposition, notes=body.notes,
                                 callback_at=body.callback_at, duration_seconds=body.duration_seconds)
    except engine.LeadError as e:
        raise HTTPException(422, str(e)) from e
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lead_call_logged",
                entity_type="lead", entity_id=lead.id, ip=client_ip(request),
                details={"disposition": body.disposition, "attempt": lead.attempts})
    if lead.status == "new":  # a language mismatch sent it back; find someone who can take it
        await engine.run_assignment(db)
    await db.commit()
    return {"lead": (await _hydrate(db, [lead], staff))[0]}


@router.post("/leads/{lead_id}/note")
async def add_note(lead_id: str, body: LeadNoteIn, staff: Worker, db: DB) -> dict:
    lead = await _owned(db, lead_id, staff)
    db.add(LeadActivity(lead_id=lead.id, staff_id=staff.id, staff_name=staff.name, type="note", notes=body.notes))
    lead.updated_at = utcnow()
    await db.commit()
    return {"ok": True}


@router.post("/leads/{lead_id}/assign")
async def reassign(lead_id: str, body: LeadAssignIn, request: Request, staff: Manager, db: DB) -> dict:
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(404, "Lead not found")
    if body.staff_id:
        agent = await db.get(StaffUser, body.staff_id)
        if agent is None or not agent.is_active or not has_perm(agent.role, "leads:work"):
            raise HTTPException(422, "That person does not work leads")
    else:
        agent = await engine.pick_agent(db, lead)
        if agent is None:
            raise HTTPException(409, "Nobody is available who can take this lead right now")
    await engine.assign(db, lead, agent, by=f"by {staff.name}")
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lead_assigned",
                entity_type="lead", entity_id=lead.id, ip=client_ip(request), details={"to": agent.name})
    await db.commit()
    return {"lead": (await _hydrate(db, [lead], staff))[0]}


@router.get("/leads/agents/list")
async def agents(staff: Manager, db: DB) -> dict:
    """Who can be given a lead, for the reassign picker."""
    rows = await engine.available_agents(db)
    return {"agents": [{"id": a.id, "name": a.name, "availability": a.availability,
                        "languages": a.languages or []} for a in rows]}


