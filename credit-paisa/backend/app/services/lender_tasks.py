"""Post-approval steps a lender asks the customer to finish.

When a lender approves, its own journey starts: KYC, video KYC, a bank-account check,
the e-NACH mandate, the agreement to sign, sometimes a physical visit. Each one is a link
the lender produces.

Most lenders in this segment have no partner API for those links. They land in the ops
team's inbox or sit in the lender's partner portal, so the normal path is: ops opens the
lead in Admin, pastes the links against the lead, and presses Notify. The customer then
sees exactly what is pending, in their own language, inside the app, and gets one message
listing it. A lender that does have an API pushes the same rows through
/api/v1/postback — same rows, different `source`; nothing downstream knows the difference.

Three rules this file keeps:
  * one row per step per lender application, so re-pasting a link updates instead of piling up;
  * the customer is told once when steps appear and reminded at most `MAX_REMINDERS` times;
  * every tap on a link is recorded, so ops can see who opened what and chase the rest.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import utcnow
from ..i18n import task_label
from ..models import Application, Customer, Lender, LenderClick, LenderTask
from .notify import notify_customer

# The order lenders usually ask for things in; also the order shown in the app and Admin.
KINDS: tuple[str, ...] = (
    "kyc",
    "video_kyc",
    "documents",
    "selfie",
    "bank_verification",
    "nach",
    "emandate",
    "agreement",
    "reference",
    "physical_verification",
    "other",
)
ORDER = {k: i for i, k in enumerate(KINDS)}
OPEN_STATUSES = ("pending", "opened")
DONE_STATUSES = ("done", "not_needed")
STATUSES = ("pending", "opened", "done", "not_needed", "expired")
# A physical visit is something the lender's agent does; there is no link for the customer
# to tap, so the row carries instructions instead and the app does not show an Open button.
NO_LINK = ("physical_verification",)
MAX_REMINDERS = 3
REMINDER_GAP = timedelta(hours=24)


class TaskError(ValueError):
    """Something the staff member or the lender sent is not usable."""


def normalise_kind(kind: str | None) -> str:
    k = (kind or "").strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "ekyc": "kyc", "e_kyc": "kyc", "vkyc": "video_kyc", "v_kyc": "video_kyc",
        "videokyc": "video_kyc", "enach": "nach", "e_nach": "nach", "mandate": "emandate",
        "e_mandate": "emandate", "esign": "agreement", "e_sign": "agreement",
        "loan_agreement": "agreement", "sanction_letter": "agreement",
        "pdd": "documents", "docs": "documents", "document": "documents",
        "penny_drop": "bank_verification", "bank": "bank_verification",
        "fi": "physical_verification", "field_investigation": "physical_verification",
        "pv": "physical_verification", "address_verification": "physical_verification",
        "references": "reference", "photo": "selfie",
    }
    k = aliases.get(k, k)
    return k if k in ORDER else "other"


def clean_url(url: str | None) -> str | None:
    url = (url or "").strip()
    if not url:
        return None
    if not url.lower().startswith(("https://", "http://")):
        raise TaskError(f"Link must start with https:// — got {url[:40]!r}")
    if len(url) > 1200:
        raise TaskError("Link is too long")
    return url


async def upsert(
    db: AsyncSession,
    click: LenderClick,
    items: list[dict[str, Any]],
    *,
    source: str = "staff",
    actor: str | None = None,
) -> list[LenderTask]:
    """Create or update one row per step. Re-pasting a link for the same step replaces it
    rather than adding a second row, which is what ops actually does when a lender resends."""
    existing = (await db.execute(select(LenderTask).where(LenderTask.click_id == click.id))).scalars().all()
    by_kind = {t.kind: t for t in existing}
    touched: list[LenderTask] = []
    for item in items:
        kind = normalise_kind(item.get("kind"))
        url = clean_url(item.get("url"))
        if url is None and kind not in NO_LINK and not (item.get("instructions") or "").strip():
            raise TaskError(f"{task_label(kind, 'en')} needs either a link or instructions")
        label = (item.get("label") or "").strip()[:120] or None
        instructions = (item.get("instructions") or "").strip()[:600] or None
        due = item.get("due_at")
        task = by_kind.get(kind)
        if task is None:
            task = LenderTask(
                click_id=click.id, application_id=click.application_id, customer_id=click.customer_id,
                lender_id=click.lender_id, kind=kind, source=source, created_by=actor,
            )
            db.add(task)
            by_kind[kind] = task
        elif task.status in DONE_STATUSES:
            continue  # never reopen something the customer already finished
        task.url = url or task.url
        task.label = label or task.label
        task.instructions = instructions or task.instructions
        task.due_at = due if isinstance(due, datetime) else task.due_at
        task.source = source
        task.updated_at = utcnow()
        if task.status == "expired":
            task.status = "pending"
        touched.append(task)
    await db.flush()
    return touched


def task_link(task: LenderTask) -> str:
    """Our own tracked link. It records the tap, then forwards to the lender."""
    return f"{settings.public_base_url.rstrip('/')}/t/{task.id}"


def title(task: LenderTask, lang: str | None) -> str:
    return task.label or task_label(task.kind, lang)


def task_view(task: LenderTask, lang: str | None = "en", *, for_staff: bool = False) -> dict[str, Any]:
    view = {
        "id": task.id,
        "click_id": task.click_id,
        "kind": task.kind,
        "title": title(task, lang),
        "status": task.status,
        "instructions": task.instructions,
        "has_link": bool(task.url),
        "needs_link": task.kind not in NO_LINK,
        "open_url": task_link(task) if task.url else None,
        "due_at": task.due_at.isoformat() if task.due_at else None,
        "opened_at": task.opened_at.isoformat() if task.opened_at else None,
        "completed_at": task.completed_at.isoformat() if task.completed_at else None,
        "created_at": task.created_at.isoformat() if task.created_at else None,
    }
    if for_staff:
        view |= {
            "url": task.url,
            "label": task.label,
            "source": task.source,
            "created_by": task.created_by,
            "reminders": task.reminders,
            "notified_at": task.notified_at.isoformat() if task.notified_at else None,
            "last_reminder_at": task.last_reminder_at.isoformat() if task.last_reminder_at else None,
        }
    return view


def sort_tasks(tasks: list[LenderTask]) -> list[LenderTask]:
    return sorted(tasks, key=lambda t: (t.status in DONE_STATUSES, ORDER.get(t.kind, 99), t.created_at or utcnow()))


async def for_clicks(db: AsyncSession, click_ids: list[str]) -> dict[str, list[LenderTask]]:
    if not click_ids:
        return {}
    rows = (await db.execute(select(LenderTask).where(LenderTask.click_id.in_(click_ids)))).scalars().all()
    out: dict[str, list[LenderTask]] = {}
    for t in rows:
        out.setdefault(t.click_id, []).append(t)
    return {k: sort_tasks(v) for k, v in out.items()}


# ---------------------------------------------------------------- the customer's tracker
# Every lender the customer was handed off to, how far it got, and what it is waiting for.
STAGES = ("clicked", "applied", "approved", "disbursed")
STAGE_OF = {s: i for i, s in enumerate(STAGES)}


def _stage(click: LenderClick) -> dict[str, Any]:
    if click.status == "rejected":
        return {"index": -1, "total": len(STAGES), "rejected": True}
    return {"index": STAGE_OF.get(click.status, 0), "total": len(STAGES), "rejected": False}


async def tracker(db: AsyncSession, application_id: str, lang: str | None = "en") -> dict[str, Any]:
    """One row per lender: where the application stands and what the customer must still do."""
    clicks = (await db.execute(
        select(LenderClick).where(LenderClick.application_id == application_id)
        .order_by(LenderClick.created_at)
    )).scalars().all()
    tasks = await for_clicks(db, [c.id for c in clicks])
    lenders = {}
    if clicks:
        rows = (await db.execute(select(Lender).where(Lender.id.in_([c.lender_id for c in clicks])))).scalars().all()
        lenders = {lender.id: lender for lender in rows}
    out = []
    pending_total = 0
    for c in clicks:
        rows = tasks.get(c.id, [])
        pending = [t for t in rows if t.status in OPEN_STATUSES]
        pending_total += len(pending)
        lender = lenders.get(c.lender_id)
        out.append({
            "click_id": c.id,
            "lender": {"id": lender.id, "name": lender.name, "brand_color": lender.brand_color,
                       "logo_url": lender.logo_url, "disbursal_time": lender.disbursal_time,
                       "grievance_email": lender.grievance_email, "grievance_phone": lender.grievance_phone}
            if lender else None,
            "status": c.status,
            "status_source": c.status_source,
            "amount": c.disbursed_amount or c.amount,
            "stage": _stage(c),
            "applied_at": c.created_at.isoformat() if c.created_at else None,
            "updated_at": (c.status_updated_at or c.created_at).isoformat() if c.created_at else None,
            "tasks": [task_view(t, lang) for t in rows],
            "pending_count": len(pending),
        })
    return {"lenders": out, "pending_count": pending_total}


async def pending_for_customer(db: AsyncSession, customer_id: str) -> list[LenderTask]:
    rows = (await db.execute(
        select(LenderTask).where(LenderTask.customer_id == customer_id, LenderTask.status.in_(OPEN_STATUSES))
    )).scalars().all()
    return sort_tasks(rows)


# ---------------------------------------------------------------- telling the customer
def _steps_sentence(tasks: list[LenderTask], lang: str | None) -> str:
    names = [title(t, lang) for t in sort_tasks(tasks)]
    if len(names) <= 1:
        return names[0] if names else ""
    return ", ".join(names[:-1]) + " & " + names[-1]


async def notify(
    db: AsyncSession,
    click: LenderClick,
    tasks: list[LenderTask],
    *,
    reminder: bool = False,
    channels: list[str] | None = None,
) -> list:
    """One message per customer, not one per step: a list of what is pending and a single link."""
    tasks = [t for t in tasks if t.status in OPEN_STATUSES]
    if not tasks:
        return []
    customer = await db.get(Customer, click.customer_id)
    lender = await db.get(Lender, click.lender_id)
    if customer is None or customer.status != "active":
        return []
    lang = customer.language or "hi"
    # One link in the message. If the first pending step has a lender link, send our tracked
    # version of it so the tap is recorded; otherwise send them back into the app.
    first = tasks[0]
    if first.url:
        link = task_link(first)
    else:
        app = await db.get(Application, click.application_id)
        link = f"{settings.public_base_url.rstrip('/')}/r/{app.resume_token}" if app else settings.public_base_url
    notes = await notify_customer(
        db, customer,
        "lender_task_reminder" if reminder else "lender_task",
        params={"lender": lender.name if lender else "your lender", "steps": _steps_sentence(tasks, lang),
                "link": link},
        application_id=click.application_id,
        channels=channels,
    )
    now = utcnow()
    for t in tasks:
        if reminder:
            t.reminders += 1
            t.last_reminder_at = now
        elif t.notified_at is None:
            t.notified_at = now
    return notes


async def remind_due(db: AsyncSession, now: datetime | None = None) -> int:
    """Chase steps the customer has not finished. Runs inside the existing reminder sweep,
    so quiet hours and the opt-out are already honoured by the caller."""
    now = now or utcnow()
    rows = (await db.execute(
        select(LenderTask).where(
            LenderTask.status.in_(OPEN_STATUSES),
            LenderTask.notified_at.is_not(None),
            LenderTask.reminders < MAX_REMINDERS,
        ).limit(500)
    )).scalars().all()
    due: dict[str, list[LenderTask]] = {}
    for t in rows:
        last = t.last_reminder_at or t.notified_at
        if last is not None and now - last >= REMINDER_GAP:
            due.setdefault(t.click_id, []).append(t)
    sent = 0
    for click_id, tasks in due.items():
        click = await db.get(LenderClick, click_id)
        if click is None or click.status == "rejected":
            continue
        if await notify(db, click, tasks, reminder=True):
            sent += 1
    return sent
