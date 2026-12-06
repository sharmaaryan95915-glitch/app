"""Turns a completed application into ranked lender offers, and builds the
tracked "process link" that sends the customer to the lender's own journey."""

from __future__ import annotations

from datetime import datetime, time
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import utcnow
from ..models import Application, Lender, LenderClick, Offer
from . import eligibility
from .common import IST, log_event
from .journey import compute_progress
from .pincode import lookup as pincode_lookup

PLACEHOLDERS = ("{click_id}", "{application_ref}", "{sub_id}", "{amount}")


def denormalize(app: Application) -> None:
    """Copy searchable fields from the JSON data onto indexed columns."""
    d = app.data or {}
    app.loan_purpose = d.get("loan_purpose")
    app.loan_amount = d.get("loan_amount")
    app.employment_type = d.get("employment_type")
    app.monthly_income = d.get("monthly_income")
    loc = pincode_lookup(d.get("pincode"))
    app.city = loc["city"] or (f"PIN {d['pincode'][:3]}xxx" if d.get("pincode") else None)
    app.state = loc["state"]
    app.city_tier = loc["tier"]


def refresh_progress(app: Application) -> None:
    app.current_step, app.progress_pct = compute_progress(app.data or {}, app.status)


async def leads_today(db: AsyncSession) -> dict[str, int]:
    start_ist = datetime.combine(utcnow().astimezone(IST).date(), time.min, tzinfo=IST)
    rows = await db.execute(
        select(LenderClick.lender_id, func.count()).where(LenderClick.created_at >= start_ist).group_by(LenderClick.lender_id)
    )
    return {lender_id: n for lender_id, n in rows.all()}


async def generate_offers(db: AsyncSession, app: Application, *, now: datetime | None = None) -> tuple[list[Offer], list[Offer]]:
    """Evaluate every active lender. Returns (eligible ranked by APR, not eligible)."""
    lenders = (await db.execute(select(Lender).where(Lender.is_active.is_(True)))).scalars().all()
    caps = await leads_today(db)
    results = [eligibility.evaluate(lender, app.data or {}, leads_today=caps.get(lender.id, 0)) for lender in lenders]
    by_id = {lender.id: lender for lender in lenders}

    await db.execute(delete(Offer).where(Offer.application_id == app.id))
    eligible: list[Offer] = []
    others: list[Offer] = []
    for r in eligibility.rank(results, "apr"):
        offer = Offer(
            application_id=app.id,
            lender_id=r.lender_id,
            eligible=r.eligible,
            reasons=[x["text"] for x in r.reasons],
            matched=r.matched,
            amount=r.amount,
            max_amount=r.max_amount,
            tenure_months=r.tenure_months,
            interest_rate=r.interest_rate,
            interest_min=r.interest_min,
            interest_max=r.interest_max,
            apr=r.apr,
            emi=r.emi,
            processing_fee=r.processing_fee,
            total_interest=r.total_interest,
            total_payable=r.total_payable,
            created_at=now or utcnow(),
        )
        offer.lender = by_id[r.lender_id]
        db.add(offer)
        (eligible if r.eligible else others).append(offer)

    now = now or utcnow()
    app.status = "offers_ready" if eligible else "no_offers"
    app.eligible_count = len(eligible)
    app.best_offer_amount = max((o.amount or 0 for o in eligible), default=None)
    app.submitted_at = app.submitted_at or now
    app.last_activity_at = now
    app.nudge_count = 0
    app.last_nudge_at = None
    refresh_progress(app)
    await log_event(
        db, app, "offers_generated", step="offers",
        payload={"eligible": len(eligible), "evaluated": len(results), "best_amount": app.best_offer_amount},
        at=now,
    )
    return eligible, others


def sort_offers(offers: list[Offer], sort: str) -> list[Offer]:
    keys = {
        "apr": lambda o: (o.apr if o.apr is not None else 999, -(o.amount or 0)),
        "emi": lambda o: (o.emi or 10**12, o.apr or 999),
        "amount": lambda o: (-(o.amount or 0), o.apr or 999),
    }
    return sorted(offers, key=keys.get(sort, keys["apr"]))


async def load_offers(db: AsyncSession, app: Application, sort: str = "apr") -> tuple[list[Offer], list[Offer]]:
    rows = (
        await db.execute(select(Offer, Lender).join(Lender, Lender.id == Offer.lender_id).where(Offer.application_id == app.id))
    ).all()
    offers = []
    for offer, lender in rows:
        offer.lender = lender
        offers.append(offer)
    eligible = sort_offers([o for o in offers if o.eligible], sort)
    others = sorted([o for o in offers if not o.eligible], key=lambda o: o.lender.name)
    return eligible, others


def lender_public(lender: Lender) -> dict[str, Any]:
    return {
        "id": lender.id,
        "name": lender.name,
        "slug": lender.slug,
        "type": lender.lender_type,
        "rbi_reg_no": lender.rbi_reg_no,
        "logo_url": lender.logo_url,
        "brand_color": lender.brand_color,
        "products": lender.products,
        "min_amount": lender.min_amount,
        "max_amount": lender.max_amount,
        "min_tenure_months": lender.min_tenure_months,
        "max_tenure_months": lender.max_tenure_months,
        "interest_min": lender.interest_min,
        "interest_max": lender.interest_max,
        "processing_fee_pct": lender.processing_fee_pct,
        "penal_charges": lender.penal_charges,
        "disbursal_time": lender.disbursal_time,
        "documents": lender.documents,
        "kfs_url": lender.kfs_url,
        "grievance": {"name": lender.grievance_name, "email": lender.grievance_email, "phone": lender.grievance_phone},
    }


def offer_payload(offer: Offer, rank: int | None = None) -> dict[str, Any]:
    lender = offer.lender
    return {
        "id": offer.id,
        "rank": rank,
        "eligible": offer.eligible,
        "lender": lender_public(lender),
        "amount": offer.amount,
        "max_amount": offer.max_amount,
        "tenure_months": offer.tenure_months,
        "interest_rate": offer.interest_rate,
        "interest_min": offer.interest_min,
        "interest_max": offer.interest_max,
        "apr": offer.apr,
        "emi": offer.emi,
        "processing_fee": offer.processing_fee,
        "total_interest": offer.total_interest,
        "total_payable": offer.total_payable,
        "reasons": offer.reasons,
        "matched": offer.matched,
        "indicative": True,
    }


def build_redirect_url(lender: Lender, click: LenderClick, app: Application) -> str:
    """Fill the lender's tracking link. No personal data is ever put in the URL."""
    url = lender.utm_url.strip()
    values = {
        "{click_id}": click.id,
        "{sub_id}": click.id,
        "{application_ref}": app.ref_no,
        "{amount}": str(click.amount or ""),
    }
    had_placeholder = any(p in url for p in PLACEHOLDERS)
    for key, val in values.items():
        url = url.replace(key, val)
    parts = urlsplit(url)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    if not had_placeholder:
        query.setdefault("cp_click_id", click.id)
    query.setdefault("utm_source", "creditpaisa")
    query.setdefault("utm_medium", "app")
    query.setdefault("utm_campaign", lender.slug)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
