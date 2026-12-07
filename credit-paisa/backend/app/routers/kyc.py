"""PAN, Aadhaar and bank-account checks during the journey.

The point of these is **not** to be a gate. It is to type less and be believed more: a verified
PAN fills in the customer's name and date of birth exactly as the lender's own records will read
them, which is the difference between an application that goes through and one that comes back.

So every endpoint here has the same shape. If the check is switched off in Admin > Integrations,
if the vendor is down, or if the breaker has tripped, the answer is `status: "unchecked"` with a
plain reason — and the journey carries on with what the customer typed. Nothing here can return
an error that stops someone applying for a loan.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..models import Application, Customer
from ..schemas import AadhaarOtpIn, AadhaarVerifyIn, BankAccountIn, PanIn
from ..security import current_customer
from ..serializers import application_self
from ..services import kyc
from ..services.common import log_event
from ..services.journey import apply_updates
from ..services.matching import refresh_progress

router = APIRouter(prefix="/api/v1/kyc", tags=["kyc"])
DB = Annotated[AsyncSession, Depends(get_db)]
Me = Annotated[Customer, Depends(current_customer)]


async def _open_application(db: AsyncSession, me: Customer, application_id: str | None) -> Application | None:
    if not application_id:
        return None
    app = await db.get(Application, application_id)
    if app is None or app.customer_id != me.id or app.status not in ("draft", "in_progress"):
        return None
    return app


async def _update(db: AsyncSession, app: Application, updates: dict[str, Any]) -> list[str]:
    """Write through the journey's own validator, so a vendor's answer is held to the same
    rules as a typed one — and the PAN is masked and hashed on the way in, as always."""
    new_data, changed, _ = apply_updates(app.data or {}, updates)
    app.data = new_data
    refresh_progress(app)
    return changed


async def _prefill(db: AsyncSession, app: Application | None, entry: dict[str, Any]) -> dict[str, Any]:
    """Fill the blanks a verified record can fill. Anything the customer already answered is
    left exactly as they answered it — a verification tells us who they are, not what they want."""
    if app is None:
        return {}
    fresh = {k: v for k, v in kyc.prefill_from(entry).items() if not (app.data or {}).get(k)}
    if not fresh:
        return {}
    changed = await _update(db, app, fresh)
    if changed:
        await log_event(db, app, "kyc_prefilled", payload={"fields": sorted(changed)})
    return {k: v for k, v in fresh.items() if k in changed}


def _answer(entry: dict[str, Any], filled: dict[str, Any], app: Application | None) -> dict:
    return {
        "status": entry.get("status"),
        "name": entry.get("name"),
        "last4": entry.get("last4"),
        "reason": entry.get("reason"),
        "filled": filled,
        "application": application_self(app) if app is not None else None,
    }


@router.get("")
async def my_kyc(me: Me) -> dict:
    """What has been checked so far — drives the badges on the Profile and review screens."""
    return {"kyc": kyc.kyc_view(me)}


@router.post("/pan")
async def check_pan(body: PanIn, db: DB, me: Me) -> dict:
    """Confirm a PAN and take the name on the card.

    The name is the prize: lenders match on it, and a customer typing "Sunita Devi" where the
    card says "SUNITA DEVI KUMARI" is a rejection waiting to happen.
    """
    if kyc.attempts_left(me, "pan") <= 0:
        raise HTTPException(429, "Too many PAN checks today. Try again tomorrow, or carry on without it.")
    app = await _open_application(db, me, body.application_id)
    check = await kyc.verify_pan(db, body.pan, customer_id=me.id, claimed_name=(app.data or {}).get("full_name") if app else me.name)
    if check.invalid:
        raise HTTPException(422, check.reason)  # malformed PAN: the only failure they can fix
    entry = kyc.record_pan(me, body.pan, check)
    filled = await _prefill(db, app, entry) if check.verified else {}
    if app is not None:
        await _update(db, app, {"pan": body.pan.strip().upper()})
    await db.commit()
    return _answer(entry, filled, app)


@router.post("/aadhaar/otp")
async def aadhaar_otp(body: AadhaarOtpIn, db: DB, me: Me) -> dict:
    """Ask the vendor to send an OTP to the mobile registered against the Aadhaar.

    The number itself is used for this call and then dropped — we never store it.
    """
    if kyc.attempts_left(me, "aadhaar") <= 0:
        raise HTTPException(429, "Too many Aadhaar checks today. Try again tomorrow.")
    check = await kyc.aadhaar_send_otp(db, body.aadhaar, customer_id=me.id)
    if check.skipped:
        return {"status": "unchecked", "reason": check.reason, "request_id": None}
    if not check.ok:
        return {"status": "failed", "reason": check.reason, "request_id": None}
    return {"status": "sent", "reason": None, "request_id": check.data.get("request_id")}


@router.post("/aadhaar/verify")
async def aadhaar_verify(body: AadhaarVerifyIn, db: DB, me: Me) -> dict:
    """Complete eKYC with the OTP, and keep only the last four digits and the record it returned."""
    app = await _open_application(db, me, body.application_id)
    check = await kyc.aadhaar_verify_otp(db, body.request_id, body.otp, customer_id=me.id)
    entry = kyc.record_aadhaar(me, "", check)
    filled = await _prefill(db, app, entry) if check.verified else {}
    await db.commit()
    return _answer(entry, filled, app)


@router.post("/bank-account")
async def check_bank_account(body: BankAccountIn, db: DB, me: Me) -> dict:
    """Penny drop, so a disbursal does not fail on a mistyped account number."""
    if kyc.attempts_left(me, "bank") <= 0:
        raise HTTPException(429, "Too many account checks today. Try again tomorrow.")
    check = await kyc.verify_bank_account(db, body.account_number, body.ifsc, name=me.name,
                                          customer_id=me.id)
    entry = kyc.record_bank(me, body.account_number, body.ifsc, check)
    await db.commit()
    return _answer(entry, {}, None) | {"name_at_bank": entry.get("name_at_bank")}
