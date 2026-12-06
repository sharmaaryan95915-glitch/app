"""Admin: partner lenders, their eligibility criteria and UTM (process) links.

Bulk upload: Admin > Lenders > Import CSV. Minimal columns are `name` and
`utm_url`; every other column is optional (see LENDER_CSV_COLUMNS). Rows are
matched on `slug` (generated from the name when empty), so re-uploading the
same sheet updates lenders instead of duplicating them.
"""

from __future__ import annotations

import csv
import io
import re
from collections import Counter as Tally
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...db import get_db
from ...models import Lender, LenderClick, Offer, StaffUser
from ...schemas import LenderImportIn, LenderIn, MatchTestIn
from ...security import client_ip, require
from ...serializers import iso
from ...services import eligibility
from ...services.common import audit
from ...services.journey import EMPLOYMENT_TYPES, LOAN_PURPOSES, apply_updates

router = APIRouter(prefix="/api/admin", tags=["admin"])
DB = Annotated[AsyncSession, Depends(get_db)]

CRITERIA_FIELDS: dict[str, str] = {
    "min_age": "int", "max_age": "int", "min_monthly_income": "int", "employment_types": "list",
    "min_work_years": "float", "min_credit_band": "str", "allow_new_to_credit": "bool", "allow_defaults": "bool",
    "states": "list", "excluded_pincode_prefixes": "list", "city_tiers": "intlist", "requires_gst": "bool",
    "requires_udyam": "bool", "min_land_acres": "float", "min_annual_turnover": "int", "genders": "list",
    "requires_bank_account": "bool", "max_foir": "float",
}
LENDER_CSV_COLUMNS = [
    "name", "slug", "lender_type", "rbi_reg_no", "utm_url", "kfs_url", "products", "min_amount", "max_amount",
    "min_tenure_months", "max_tenure_months", "interest_min", "interest_max", "processing_fee_pct",
    "processing_fee_min", "penal_charges", "disbursal_time", "documents", "grievance_name", "grievance_email",
    "grievance_phone", "brand_color", "logo_url", "is_active", "daily_lead_cap", "payout_per_lead", "notes",
    *CRITERIA_FIELDS,
]


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or "lender"


def lender_admin(x: Lender, stats: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "id": x.id, "name": x.name, "slug": x.slug, "lender_type": x.lender_type, "rbi_reg_no": x.rbi_reg_no,
        "logo_url": x.logo_url, "brand_color": x.brand_color, "products": x.products, "min_amount": x.min_amount,
        "max_amount": x.max_amount, "min_tenure_months": x.min_tenure_months, "max_tenure_months": x.max_tenure_months,
        "interest_min": x.interest_min, "interest_max": x.interest_max, "processing_fee_pct": x.processing_fee_pct,
        "processing_fee_min": x.processing_fee_min, "penal_charges": x.penal_charges, "disbursal_time": x.disbursal_time,
        "utm_url": x.utm_url, "kfs_url": x.kfs_url, "grievance_name": x.grievance_name,
        "grievance_email": x.grievance_email, "grievance_phone": x.grievance_phone, "documents": x.documents,
        "criteria": x.criteria, "is_active": x.is_active, "daily_lead_cap": x.daily_lead_cap,
        "payout_per_lead": x.payout_per_lead, "notes": x.notes, "created_at": iso(x.created_at),
        "updated_at": iso(x.updated_at), "stats": stats or {},
    }


def validate_criteria(criteria: dict[str, Any]) -> dict[str, Any]:
    unknown = set(criteria) - set(CRITERIA_FIELDS)
    if unknown:
        raise HTTPException(422, f"Unknown criteria: {', '.join(sorted(unknown))}")
    if "employment_types" in criteria and set(criteria["employment_types"]) - set(EMPLOYMENT_TYPES):
        raise HTTPException(422, f"employment_types must be among {', '.join(EMPLOYMENT_TYPES)}")
    if "min_credit_band" in criteria and criteria["min_credit_band"] not in eligibility.BAND_ORDER:
        raise HTTPException(422, f"min_credit_band must be one of {', '.join(eligibility.BAND_ORDER)}")
    return criteria


def apply_lender_fields(x: Lender, body: LenderIn) -> None:
    if body.min_amount > body.max_amount:
        raise HTTPException(422, "min_amount cannot be above max_amount")
    if body.min_tenure_months > body.max_tenure_months:
        raise HTTPException(422, "min_tenure_months cannot be above max_tenure_months")
    if body.interest_min > body.interest_max:
        raise HTTPException(422, "interest_min cannot be above interest_max")
    bad = set(body.products) - set(LOAN_PURPOSES)
    if bad:
        raise HTTPException(422, f"products must be among {', '.join(LOAN_PURPOSES)}")
    data = body.model_dump()
    data["slug"] = body.slug or slugify(body.name)
    data["criteria"] = validate_criteria(body.criteria)
    for key, value in data.items():
        setattr(x, key, value)


async def lender_stats(db: AsyncSession) -> dict[str, dict[str, Any]]:
    offers = dict((await db.execute(select(Offer.lender_id, func.count()).where(Offer.eligible.is_(True))
                                    .group_by(Offer.lender_id))).all())
    rows = (await db.execute(select(LenderClick.lender_id, LenderClick.status, func.count(),
                                    func.coalesce(func.sum(LenderClick.disbursed_amount), 0))
                             .group_by(LenderClick.lender_id, LenderClick.status))).all()
    stats: dict[str, dict[str, Any]] = {}
    for lender_id, status, n, amount in rows:
        s = stats.setdefault(lender_id, {"clicks": 0, "applied": 0, "approved": 0, "disbursed": 0, "rejected": 0,
                                         "disbursed_amount": 0})
        s["clicks"] += n
        if status in ("applied", "approved", "disbursed"):
            s["applied"] += n
        if status in ("approved", "disbursed"):
            s["approved"] += n
        if status == "disbursed":
            s["disbursed"] += n
            s["disbursed_amount"] += int(amount or 0)
        if status == "rejected":
            s["rejected"] += n
    for lender_id, n in offers.items():
        stats.setdefault(lender_id, {"clicks": 0, "applied": 0, "approved": 0, "disbursed": 0, "rejected": 0,
                                     "disbursed_amount": 0})["eligible_offers"] = n
    return stats


@router.get("/lenders")
async def list_lenders(db: DB, staff: Annotated[StaffUser, Depends(require("lenders"))]) -> dict:
    rows = (await db.execute(select(Lender).order_by(Lender.is_active.desc(), Lender.name))).scalars().all()
    stats = await lender_stats(db)
    return {"lenders": [lender_admin(x, stats.get(x.id)) for x in rows],
            "products": LOAN_PURPOSES, "employment_types": EMPLOYMENT_TYPES,
            "credit_bands": list(eligibility.BAND_ORDER), "criteria_fields": CRITERIA_FIELDS,
            "csv_columns": LENDER_CSV_COLUMNS}


@router.post("/lenders")
async def create_lender(body: LenderIn, request: Request, db: DB,
                        staff: Annotated[StaffUser, Depends(require("lenders:write"))]) -> dict:
    x = Lender()
    apply_lender_fields(x, body)
    if (await db.execute(select(Lender.id).where(Lender.slug == x.slug))).first():
        raise HTTPException(409, f"A lender with slug '{x.slug}' already exists")
    db.add(x)
    await db.flush()
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_created",
                entity_type="lender", entity_id=x.id, details={"name": x.name}, ip=client_ip(request))
    await db.commit()
    return {"lender": lender_admin(x)}


@router.put("/lenders/{lender_id}")
async def update_lender(lender_id: str, body: LenderIn, request: Request, db: DB,
                        staff: Annotated[StaffUser, Depends(require("lenders:write"))]) -> dict:
    x = await db.get(Lender, lender_id)
    if x is None:
        raise HTTPException(404, "Lender not found")
    before = {"utm_url": x.utm_url, "criteria": x.criteria, "is_active": x.is_active,
              "interest_min": x.interest_min, "interest_max": x.interest_max}
    apply_lender_fields(x, body)
    clash = (await db.execute(select(Lender.id).where(Lender.slug == x.slug, Lender.id != x.id))).first()
    if clash:
        raise HTTPException(409, f"A lender with slug '{x.slug}' already exists")
    after = {"utm_url": x.utm_url, "criteria": x.criteria, "is_active": x.is_active,
             "interest_min": x.interest_min, "interest_max": x.interest_max}
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lender_updated",
                entity_type="lender", entity_id=x.id,
                details={k: {"from": before[k], "to": after[k]} for k in before if before[k] != after[k]},
                ip=client_ip(request))
    await db.commit()
    return {"lender": lender_admin(x)}


@router.post("/lenders/{lender_id}/toggle")
async def toggle_lender(lender_id: str, request: Request, db: DB,
                        staff: Annotated[StaffUser, Depends(require("lenders:write"))]) -> dict:
    x = await db.get(Lender, lender_id)
    if x is None:
        raise HTTPException(404, "Lender not found")
    x.is_active = not x.is_active
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name,
                action="lender_activated" if x.is_active else "lender_paused", entity_type="lender", entity_id=x.id,
                ip=client_ip(request))
    await db.commit()
    return {"lender": lender_admin(x)}


@router.post("/lenders/test-match")
async def test_match(body: MatchTestIn, db: DB, staff: Annotated[StaffUser, Depends(require("lenders"))]) -> dict:
    """Try a sample customer profile against every lender to check criteria."""
    data, _, errors = apply_updates({}, body.data)
    lenders = (await db.execute(select(Lender).order_by(Lender.name))).scalars().all()
    results = eligibility.rank([eligibility.evaluate(x, data) for x in lenders])
    names = {x.id: x for x in lenders}
    return {
        "errors": {e.key: e.message for e in errors},
        "results": [{"lender": names[r.lender_id].name, "active": names[r.lender_id].is_active, "eligible": r.eligible,
                     "amount": r.amount, "emi": r.emi, "tenure_months": r.tenure_months, "rate": r.interest_rate,
                     "apr": r.apr, "reasons": [x["text"] for x in r.reasons]} for r in results],
    }


# ---------------------------------------------------------------- CSV
def _cell(kind: str, raw: str) -> Any:
    raw = raw.strip()
    if raw == "":
        return None
    if kind == "int":
        return int(float(raw.replace(",", "")))
    if kind == "float":
        return float(raw.replace(",", ""))
    if kind == "bool":
        return raw.lower() in ("1", "true", "yes", "y")
    if kind == "list":
        return [p.strip() for p in re.split(r"[|;]", raw) if p.strip()]
    if kind == "intlist":
        return [int(p) for p in re.split(r"[|;,]", raw) if p.strip()]
    return raw


LENDER_KINDS = {
    "min_amount": "int", "max_amount": "int", "min_tenure_months": "int", "max_tenure_months": "int",
    "interest_min": "float", "interest_max": "float", "processing_fee_pct": "float", "processing_fee_min": "int",
    "products": "list", "documents": "list", "is_active": "bool", "daily_lead_cap": "int", "payout_per_lead": "float",
}


@router.post("/lenders/import")
async def import_lenders(body: LenderImportIn, request: Request, db: DB,
                         staff: Annotated[StaffUser, Depends(require("lenders:write"))]) -> dict:
    reader = csv.DictReader(io.StringIO(body.csv.lstrip("﻿")))
    if not reader.fieldnames or not {"name", "utm_url"} <= {f.strip() for f in reader.fieldnames}:
        raise HTTPException(422, "The CSV needs at least the columns: name, utm_url")
    results: list[dict[str, Any]] = []
    counts = Tally()
    seen: set[str] = set()
    for line_no, row in enumerate(reader, start=2):
        row = {(k or "").strip(): (v or "") for k, v in row.items()}
        if not any(v.strip() for v in row.values()):
            continue
        try:
            fields: dict[str, Any] = {}
            criteria: dict[str, Any] = {}
            for key, raw in row.items():
                if key in CRITERIA_FIELDS:
                    val = _cell(CRITERIA_FIELDS[key], raw)
                    if val is not None:
                        criteria[key] = val
                elif key in LENDER_CSV_COLUMNS:
                    val = _cell(LENDER_KINDS.get(key, "str"), raw)
                    if val is not None:
                        fields[key] = val
            fields.setdefault("slug", slugify(fields.get("name", "")))
            fields["criteria"] = criteria
            payload = LenderIn(**fields)
            slug = payload.slug or slugify(payload.name)
            if slug in seen:
                raise ValueError(f"duplicate slug '{slug}' in this file")
            seen.add(slug)
            existing = (await db.execute(select(Lender).where(Lender.slug == slug))).scalar_one_or_none()
            target = existing or Lender()
            apply_lender_fields(target, payload)
            action = "updated" if existing else "created"
            if not body.dry_run and existing is None:
                db.add(target)
            counts[action] += 1
            results.append({"line": line_no, "name": payload.name, "slug": slug, "action": action})
        except (ValidationError, ValueError, HTTPException) as e:
            msg = e.detail if isinstance(e, HTTPException) else (
                "; ".join(f"{'.'.join(map(str, err['loc']))}: {err['msg']}" for err in e.errors())
                if isinstance(e, ValidationError) else str(e))
            counts["error"] += 1
            results.append({"line": line_no, "name": row.get("name"), "action": "error", "error": msg})
    if body.dry_run:
        await db.rollback()
    else:
        await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="lenders_imported",
                    details=dict(counts), ip=client_ip(request))
        await db.commit()
    return {"dry_run": body.dry_run, "summary": dict(counts), "rows": results}


@router.get("/lenders/export.csv")
async def export_lenders(db: DB, staff: Annotated[StaffUser, Depends(require("lenders"))]):
    rows = (await db.execute(select(Lender).order_by(Lender.name))).scalars().all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(LENDER_CSV_COLUMNS)
    for x in rows:
        out = []
        for col in LENDER_CSV_COLUMNS:
            val = (x.criteria or {}).get(col) if col in CRITERIA_FIELDS else getattr(x, col, None)
            if isinstance(val, list):
                val = "|".join(str(v) for v in val)
            out.append("" if val is None else val)
        w.writerow(out)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="creditpaisa-lenders.csv"'})
