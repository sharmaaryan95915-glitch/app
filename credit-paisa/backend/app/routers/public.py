"""Public endpoints: app config, partner lenders, pincode lookup, installs and analytics events."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_db, utcnow
from ..i18n import LANGUAGES
from ..models import AnalyticsEvent, AppInstall, Customer, Lender
from ..schemas import EventsIn, InstallIn
from ..security import optional_customer
from ..services import agent, integrations, voice
from ..services.common import all_settings
from ..services.journey import FIELDS, STEP_TITLES, STEPS
from ..services.matching import lender_public
from ..services.pincode import lookup

router = APIRouter(tags=["public"])
DB = Annotated[AsyncSession, Depends(get_db)]


@router.get("/health")
async def health() -> dict:
    return {"ok": True, "service": settings.app_name, "time": utcnow().isoformat()}


@router.get("/api/v1/config")
async def app_config(db: DB) -> dict:
    cfg = await all_settings(db)
    lender_count = len((await db.execute(select(Lender.id).where(Lender.is_active.is_(True)))).all())
    # The app only offers a check that is actually switched on, so nobody is sent down a path
    # that ends in "this is not available right now".
    health = await integrations.health(db)
    return {
        "app_name": settings.app_name,
        "tagline": "Built for Bharat · Think for India · Scale for Hindustan",
        "languages": [{"code": k, **v} for k, v in LANGUAGES.items()],
        "default_language": "hi",
        "journey": {
            "steps": [{"key": s, "title": STEP_TITLES[s]} for s in STEPS],
            "fields": {
                k: {"step": f.step, "kind": f.kind, "required": f.required, "options": f.options,
                    "min": f.min, "max": f.max,
                    "required_when": {"field": f.required_when[0], "values": sorted(f.required_when[1])}
                    if f.required_when else None}
                for k, f in FIELDS.items()
            },
        },
        "ai": {"engine": "claude" if (agent.claude_client() and cfg["ai"].get("enabled", True)) else "rules"},
        "voice": voice.available(),
        "verification": {k: health[k] == "live" for k in ("pan", "aadhaar", "bank_account")},
        "partner_lenders": lender_count,
        "support": cfg["support"],
        "grievance_officer": cfg["grievance_officer"],
        "banner": cfg["banner"],
        "otp_dev_mode": settings.otp_dev_mode and not settings.is_production,
        "legal": {
            "privacy_url": f"{settings.public_base_url}/legal/privacy",
            "terms_url": f"{settings.public_base_url}/legal/terms",
            "lenders_url": f"{settings.public_base_url}/legal/partners",
        },
    }


@router.get("/api/v1/lenders")
async def partner_lenders(db: DB) -> dict:
    """Every regulated entity Credit Paisa works with (RBI: LSPs must disclose their lenders)."""
    rows = (await db.execute(select(Lender).where(Lender.is_active.is_(True)).order_by(Lender.name))).scalars().all()
    return {"lenders": [lender_public(x) for x in rows]}


@router.get("/api/v1/pincode/{pincode}")
async def pincode(pincode: str) -> dict:
    if not (len(pincode) == 6 and pincode.isdigit() and pincode[0] != "0"):
        raise HTTPException(422, "Pincode must be 6 digits")
    return {"pincode": pincode, **lookup(pincode)}


@router.post("/api/v1/installs")
async def register_install(body: InstallIn, db: DB,
                           customer: Annotated[Customer | None, Depends(optional_customer)]) -> dict:
    now = utcnow()
    inst = (await db.execute(select(AppInstall).where(AppInstall.device_id == body.device_id))).scalar_one_or_none()
    if inst is None:
        inst = AppInstall(device_id=body.device_id, platform=body.platform, app_version=body.app_version,
                          os_version=body.os_version, device_model=body.device_model, language=body.language,
                          utm_source=body.utm_source, utm_medium=body.utm_medium, utm_campaign=body.utm_campaign,
                          first_open_at=now, last_open_at=now, open_count=1)
        db.add(inst)
        first = True
    else:
        inst.last_open_at = now
        inst.open_count += 1
        inst.app_version = body.app_version or inst.app_version
        inst.language = body.language or inst.language
        first = False
    if customer:
        inst.customer_id = customer.id
        customer.last_seen_at = now
    await db.commit()
    return {"ok": True, "first_open": first}


@router.post("/api/v1/events")
async def track_events(body: EventsIn, db: DB,
                       customer: Annotated[Customer | None, Depends(optional_customer)]) -> dict:
    for ev in body.events:
        props = {k: v for k, v in ev.props.items() if k not in ("phone", "email", "pan", "name")}  # no PII
        db.add(AnalyticsEvent(device_id=body.device_id, customer_id=customer.id if customer else None,
                              name=ev.name, props=props))
    await db.commit()
    return {"ok": True, "stored": len(body.events)}
