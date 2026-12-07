"""PAN, Aadhaar, credit bureau and bank account checks.

Every function here returns a result object and **never raises for a vendor problem**. If the
service is off, unconfigured, paused or simply fails, the result comes back `skipped` with a
reason, and the journey carries on with whatever the customer told us. That is deliberate: a
customer in a village with one bar of signal must not be stopped because a vendor's endpoint is
having a bad afternoon.

Each vendor below is a thin adapter. The ones named (Karza, Signzy, Cashfree, CIBIL...) are the
common Indian providers; their exact request shapes vary by contract, so each also has a
`custom` provider where the endpoint, the field names and the response paths are all set in the
console. **Verify the named adapters against your own API documentation before going live** —
they are written from the public documentation, not from a live account.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from . import integrations as ix

log = logging.getLogger("creditpaisa.kyc")

TIMEOUT = httpx.Timeout(20.0, connect=8.0)
PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
AADHAAR_RE = re.compile(r"^\d{12}$")


@dataclass
class Check:
    """Outcome of one verification. `ok` means the vendor answered and the record matched."""

    ok: bool = False
    skipped: bool = False
    #: The input was malformed, so nothing was called — the only failure the customer can fix.
    invalid: bool = False
    reason: str = ""
    provider: str = "console"
    data: dict[str, Any] = field(default_factory=dict)

    @property
    def verified(self) -> bool:
        return self.ok and not self.skipped


def _skip(reason: str) -> Check:
    return Check(skipped=True, reason=reason)


def _dig(payload: Any, path: str | None, *fallbacks: str) -> Any:
    """Pull a value out of a response by dotted path, trying sensible fallbacks."""
    for candidate in [path, *fallbacks]:
        if not candidate:
            continue
        cur = payload
        for part in candidate.split("."):
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            else:
                cur = None
                break
        if cur not in (None, ""):
            return cur
    return None


def _auth_headers(st: ix.State, default_header: str = "x-api-key") -> dict[str, str]:
    key = st.get("api_key")
    if not key:
        return {}
    name = st.get("header_name") or default_header
    if name.lower() == "authorization" and not str(key).lower().startswith(("bearer ", "basic ")):
        return {name: f"Bearer {key}"}
    return {name: str(key)}


def _norm_dob(value: Any) -> str | None:
    """Vendors return dd/mm/yyyy, dd-mm-yyyy or yyyy-mm-dd. Store ISO."""
    if not value:
        return None
    text = str(value).strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def age_from_dob(iso: str | None) -> int | None:
    if not iso:
        return None
    try:
        born = date.fromisoformat(iso)
    except ValueError:
        return None
    today = date.today()
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def name_matches(claimed: str | None, official: str | None) -> bool:
    """Loose comparison: initials, middle names and spacing differ constantly in Indian records."""
    if not claimed or not official:
        return False
    def parts(s: str) -> set[str]:
        return {p for p in re.sub(r"[^a-z ]", " ", s.lower()).split() if len(p) > 1}
    a, b = parts(claimed), parts(official)
    if not a or not b:
        return False
    return len(a & b) >= min(2, min(len(a), len(b)))


# ---------------------------------------------------------------- PAN
async def verify_pan(db: AsyncSession, pan: str, *, customer_id: str | None = None,
                     claimed_name: str | None = None) -> Check:
    """Confirm a PAN exists and return the name on the card.

    The name is what makes this worth doing: the customer stops typing their own name and we
    stop guessing at spellings that lenders will reject.
    """
    pan = (pan or "").strip().upper()
    if not PAN_RE.match(pan):
        return Check(ok=False, invalid=True, reason="PAN should look like ABCDE1234F")
    try:
        async with ix.guard(db, "pan", "verify", customer_id) as call:
            st = call.state
            if st.provider == "karza":
                data = await _pan_karza(st, pan)
            elif st.provider == "signzy":
                data = await _pan_signzy(st, pan)
            elif st.provider == "cashfree":
                data = await _pan_cashfree(st, pan)
            else:
                data = await _pan_custom(st, pan)
            found = bool(data.get("name"))
            call.meta = {"found": found, "matched": name_matches(claimed_name, data.get("name"))}
            call.status_code = data.pop("_status", None)
            if not found:
                return Check(ok=False, provider=st.provider, reason="No record found for this PAN")
            return Check(ok=True, provider=st.provider, data=data)
    except ix.Skipped as e:
        return _skip(e.reason)
    except Exception as e:  # vendor error: accept the PAN unverified rather than block
        log.warning("PAN verification failed: %s", e)
        return _skip(f"verification unavailable ({type(e).__name__})")


async def _pan_karza(st: ix.State, pan: str) -> dict[str, Any]:
    base = st.get("base_url", "https://api.karza.in/v3")
    async with httpx.AsyncClient(timeout=TIMEOUT) as c:
        r = await c.post(f"{base}/pan-authentication", json={"pan": pan, "consent": "Y"},
                         headers={"x-karza-key": str(st.get("api_key"))})
        r.raise_for_status()
        body = r.json()
    result = body.get("result") or {}
    return {"_status": r.status_code, "name": _dig(result, "name", "nameOnCard", "registeredName"),
            "dob": _norm_dob(_dig(result, "dob", "dateOfBirth")),
            "status": _dig(result, "panStatus", "status"), "raw_provider": "karza"}


async def _pan_signzy(st: ix.State, pan: str) -> dict[str, Any]:
    base = st.get("base_url", "https://api.signzy.app")
    async with httpx.AsyncClient(timeout=TIMEOUT) as c:
        r = await c.post(f"{base}/api/v3/getpandetails", json={"panNumber": pan, "consent": "Y"},
                         headers={"Authorization": str(st.get("api_key"))})
        r.raise_for_status()
        body = r.json()
    result = body.get("result") or body
    return {"_status": r.status_code, "name": _dig(result, "name", "fullName", "panHolderName"),
            "dob": _norm_dob(_dig(result, "dob", "dateOfBirth")), "raw_provider": "signzy"}


async def _pan_cashfree(st: ix.State, pan: str) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=TIMEOUT) as c:
        r = await c.post("https://api.cashfree.com/verification/pan", json={"pan": pan},
                         headers={"x-client-id": str(st.get("client_id")),
                                  "x-client-secret": str(st.get("client_secret"))})
        r.raise_for_status()
        body = r.json()
    return {"_status": r.status_code, "name": _dig(body, "registered_name", "name"),
            "dob": _norm_dob(_dig(body, "dob")), "raw_provider": "cashfree"}


async def _pan_custom(st: ix.State, pan: str) -> dict[str, Any]:
    url = st.get("url")
    if not url:
        raise RuntimeError("no endpoint configured")
    field_name = st.get("pan_field") or "pan"
    async with httpx.AsyncClient(timeout=TIMEOUT) as c:
        r = await c.post(str(url), json={field_name: pan, "consent": "Y"}, headers=_auth_headers(st))
        r.raise_for_status()
        body = r.json()
    return {"_status": r.status_code,
            "name": _dig(body, st.get("name_path"), "result.name", "name", "data.name"),
            "dob": _norm_dob(_dig(body, st.get("dob_path"), "result.dob", "dob", "data.dob")),
            "raw_provider": "custom"}


# ---------------------------------------------------------------- Aadhaar
async def aadhaar_send_otp(db: AsyncSession, aadhaar: str, *, customer_id: str | None = None) -> Check:
    """Ask the vendor to send an OTP to the mobile registered against the Aadhaar.

    Only the last four digits are ever stored; the full number is used for this call and dropped.
    """
    aadhaar = re.sub(r"\D", "", aadhaar or "")
    if not AADHAAR_RE.match(aadhaar):
        return Check(ok=False, invalid=True, reason="Aadhaar should be 12 digits")
    try:
        async with ix.guard(db, "aadhaar", "send_otp", customer_id) as call:
            st = call.state
            if st.provider in ("karza", "signzy"):
                base = st.get("base_url") or ("https://api.karza.in/v3" if st.provider == "karza"
                                              else "https://api.signzy.app")
                url = f"{base}/aadhaar-xml/generate-otp" if st.provider == "karza" else f"{base}/api/v3/aadhaar/otp"
                headers = {"x-karza-key": str(st.get("api_key"))} if st.provider == "karza" else {
                    "Authorization": str(st.get("api_key"))}
            else:
                url, headers = str(st.get("send_otp_url")), _auth_headers(st)
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                r = await c.post(url, json={"aadhaar": aadhaar, "aadhaarNo": aadhaar, "consent": "Y"},
                                 headers=headers)
                r.raise_for_status()
                body = r.json()
            call.status_code = r.status_code
            ref = _dig(body, "result.requestId", "requestId", "request_id", "result.client_id", "data.ref_id")
            call.meta = {"sent": bool(ref)}
            return Check(ok=bool(ref), provider=st.provider, data={"request_id": ref},
                         reason="" if ref else "The vendor did not return a reference")
    except ix.Skipped as e:
        return _skip(e.reason)
    except Exception as e:
        log.warning("Aadhaar OTP request failed: %s", e)
        return _skip(f"Aadhaar check unavailable ({type(e).__name__})")


async def aadhaar_verify_otp(db: AsyncSession, request_id: str, otp: str, *,
                             customer_id: str | None = None) -> Check:
    """Complete eKYC. Returns name, date of birth, gender and address from the Aadhaar record."""
    try:
        async with ix.guard(db, "aadhaar", "verify_otp", customer_id) as call:
            st = call.state
            if st.provider in ("karza", "signzy"):
                base = st.get("base_url") or ("https://api.karza.in/v3" if st.provider == "karza"
                                              else "https://api.signzy.app")
                url = f"{base}/aadhaar-xml/submit-otp" if st.provider == "karza" else f"{base}/api/v3/aadhaar/verify"
                headers = {"x-karza-key": str(st.get("api_key"))} if st.provider == "karza" else {
                    "Authorization": str(st.get("api_key"))}
            else:
                url, headers = str(st.get("verify_otp_url")), _auth_headers(st)
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                r = await c.post(url, json={"requestId": request_id, "request_id": request_id,
                                            "otp": otp, "consent": "Y"}, headers=headers)
                r.raise_for_status()
                body = r.json()
            call.status_code = r.status_code
            result = body.get("result") or body.get("data") or body
            name = _dig(result, "name", "fullName", "user_full_name")
            call.meta = {"verified": bool(name)}
            if not name:
                return Check(ok=False, provider=st.provider, reason="Could not verify that OTP")
            return Check(ok=True, provider=st.provider, data={
                "name": name,
                "dob": _norm_dob(_dig(result, "dob", "dateOfBirth", "date_of_birth")),
                "gender": (str(_dig(result, "gender") or "")[:1] or None),
                "pincode": _dig(result, "address.pincode", "zip", "pincode"),
                "state": _dig(result, "address.state", "state"),
            })
    except ix.Skipped as e:
        return _skip(e.reason)
    except Exception as e:
        log.warning("Aadhaar verification failed: %s", e)
        return _skip(f"Aadhaar check unavailable ({type(e).__name__})")


# ---------------------------------------------------------------- credit bureau
BAND_FROM_SCORE = ((750, "750_plus"), (700, "700_749"), (650, "650_699"), (0, "below_650"))


def band_for(score: int | None) -> str | None:
    if not score:
        return None
    return next(band for floor, band in BAND_FROM_SCORE if score >= floor)


async def bureau_pull(db: AsyncSession, *, name: str, phone: str, pan: str | None = None,
                      dob: str | None = None, pincode: str | None = None,
                      customer_id: str | None = None) -> Check:
    """Soft pull: score, how many live loans and what they already pay each month.

    A soft pull does not affect the customer's score, and consent must be recorded before this
    is called — `consents.bureau_check` on the customer. The caller checks that.
    """
    try:
        async with ix.guard(db, "bureau", "pull", customer_id) as call:
            st = call.state
            payload = {"name": name, "mobile": phone, "pan": pan, "dob": dob,
                       "pincode": pincode, "consent": "Y", "consentType": "soft"}
            if st.provider == "custom":
                url, headers = str(st.get("url")), _auth_headers(st)
            else:
                base = st.get("base_url") or _BUREAU_BASE[st.provider]
                url = f"{base}/credit-report"
                headers = _bureau_headers(st)
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                r = await c.post(url, json=payload, headers=headers)
                r.raise_for_status()
                body = r.json()
            call.status_code = r.status_code
            result = body.get("result") or body.get("data") or body
            score = _dig(result, st.get("score_path"), "score", "creditScore", "cibilScore", "bureauScore")
            score = int(score) if str(score or "").strip().isdigit() else None
            emis = _dig(result, "totalEmi", "currentEmi", "monthlyObligation")
            data = {
                "score": score,
                "band": band_for(score),
                "active_loans": _dig(result, "activeAccounts", "activeLoans", "noOfActiveAccounts"),
                "existing_emi": int(emis) if str(emis or "").strip().isdigit() else None,
                "enquiries_6m": _dig(result, "enquiries6Months", "recentEnquiries"),
                "has_default": bool(_dig(result, "hasDefault", "writtenOff", "suitFiled")),
                "pulled_at": datetime.now().isoformat(timespec="seconds"),
            }
            call.meta = {"score_found": score is not None}
            return Check(ok=score is not None, provider=st.provider, data=data,
                         reason="" if score else "No bureau record found")
    except ix.Skipped as e:
        return _skip(e.reason)
    except Exception as e:
        log.warning("Bureau pull failed: %s", e)
        return _skip(f"bureau unavailable ({type(e).__name__})")


_BUREAU_BASE = {"cibil": "https://api.transunioncibil.com", "experian": "https://api.experian.in",
                "equifax": "https://api.equifax.co.in", "crif": "https://api.crifhighmark.com",
                "console": ""}


def _bureau_headers(st: ix.State) -> dict[str, str]:
    if st.provider == "cibil":
        return {"member-code": str(st.get("member_code") or ""), "password": str(st.get("password") or "")}
    if st.provider == "experian":
        return {"client-id": str(st.get("client_id") or ""), "client-secret": str(st.get("client_secret") or "")}
    if st.provider == "equifax":
        return {"member-number": str(st.get("member_number") or ""),
                "security-code": str(st.get("security_code") or "")}
    if st.provider == "crif":
        return {"user-id": str(st.get("user_id") or ""), "password": str(st.get("password") or "")}
    return _auth_headers(st)


# ---------------------------------------------------------------- bank account
async def verify_bank_account(db: AsyncSession, account: str, ifsc: str, *, name: str | None = None,
                              customer_id: str | None = None) -> Check:
    """Penny drop: confirms the account exists and returns the name the bank holds for it."""
    try:
        async with ix.guard(db, "bank_account", "verify", customer_id) as call:
            st = call.state
            payload = {"bankAccount": account, "account_number": account, "ifsc": ifsc, "name": name}
            if st.provider == "cashfree":
                url = "https://api.cashfree.com/verification/bank-account/sync"
                headers = {"x-client-id": str(st.get("client_id")),
                           "x-client-secret": str(st.get("client_secret"))}
            elif st.provider == "razorpay":
                url = "https://api.razorpay.com/v1/fund_accounts/validations"
                headers = {}
            else:
                url, headers = str(st.get("url")), _auth_headers(st)
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                auth = ((str(st.get("key_id")), str(st.get("key_secret")))
                        if st.provider == "razorpay" else None)
                r = await c.post(url, json=payload, headers=headers, auth=auth)
                r.raise_for_status()
                body = r.json()
            call.status_code = r.status_code
            holder = _dig(body, "name_at_bank", "registered_name", "accountHolderName", "results.account_status")
            call.meta = {"found": bool(holder), "matched": name_matches(name, str(holder or ""))}
            return Check(ok=bool(holder), provider=st.provider,
                         data={"name_at_bank": holder, "matched": name_matches(name, str(holder or ""))},
                         reason="" if holder else "Could not confirm this account")
    except ix.Skipped as e:
        return _skip(e.reason)
    except Exception as e:
        log.warning("Bank account verification failed: %s", e)
        return _skip(f"bank check unavailable ({type(e).__name__})")


# ---------------------------------------------------------------- what we keep
#
# Data minimisation, because these are the two most sensitive numbers a customer has:
#
# * **PAN** is kept, because a lender needs it — but encrypted with the same key as the
#   integration credentials, with only the last four digits in clear for staff to recognise.
# * **Aadhaar is never stored.** The number is used for the one eKYC call and dropped; only the
#   last four digits and the name/date of birth the eKYC returned are kept. That is what UIDAI
#   asks of anyone who is not a licensed KUA, and it is enough to prefill a form.
#
# Both live in `Customer.kyc`, one entry per check.

DAILY_ATTEMPTS = 5  # per customer, per check: enough for typos, not enough to mine the API


def _today() -> str:
    return date.today().isoformat()


def attempts_left(customer: Any, key: str) -> int:
    entry = (customer.kyc or {}).get(key) or {}
    used = entry.get("attempts", 0) if entry.get("attempts_on") == _today() else 0
    return max(0, DAILY_ATTEMPTS - used)


def _write(customer: Any, key: str, patch: dict[str, Any], *, count_attempt: bool) -> dict[str, Any]:
    """Merge an entry into `Customer.kyc`. Reassigns the dict so SQLAlchemy sees the change."""
    kyc = dict(customer.kyc or {})
    entry = dict(kyc.get(key) or {})
    if count_attempt:
        same_day = entry.get("attempts_on") == _today()
        entry["attempts"] = (entry.get("attempts", 0) if same_day else 0) + 1
        entry["attempts_on"] = _today()
    entry.update(patch)
    kyc[key] = entry
    customer.kyc = kyc
    return entry


def record_pan(customer: Any, pan: str, check: Check) -> dict[str, Any]:
    """Store the outcome of a PAN check. An unverified PAN is still kept: the customer typed it,
    a lender may still want it, and the badge says plainly that nobody checked it."""
    pan = pan.strip().upper()
    patch: dict[str, Any] = {
        "last4": pan[-4:],
        "enc": ix.encrypt_secrets({"pan": pan}),
        "status": "verified" if check.verified else ("unchecked" if check.skipped else "failed"),
        "provider": check.provider,
        "reason": check.reason or None,
        "at": datetime.now().isoformat(timespec="seconds"),
    }
    if check.verified:
        patch |= {"name": check.data.get("name"), "dob": check.data.get("dob"),
                  "verified_at": patch["at"]}
    return _write(customer, "pan", patch, count_attempt=True)


def read_pan(customer: Any) -> str | None:
    """The full PAN, decrypted — only for sending to a lender or showing a staff member with
    the `pii` permission. Everything else uses `last4`."""
    entry = (customer.kyc or {}).get("pan") or {}
    return ix.decrypt_secrets(entry.get("enc")).get("pan") if entry.get("enc") else None


def record_aadhaar(customer: Any, aadhaar: str, check: Check) -> dict[str, Any]:
    digits = re.sub(r"\D", "", aadhaar or "")
    patch: dict[str, Any] = {
        "last4": digits[-4:],
        "status": "verified" if check.verified else ("unchecked" if check.skipped else "failed"),
        "provider": check.provider,
        "reason": check.reason or None,
        "at": datetime.now().isoformat(timespec="seconds"),
    }
    if check.verified:
        patch |= {k: check.data.get(k) for k in ("name", "dob", "gender", "pincode", "state")}
        patch["verified_at"] = patch["at"]
    return _write(customer, "aadhaar", patch, count_attempt=True)


def record_bureau(customer: Any, check: Check) -> dict[str, Any]:
    patch = {"status": "pulled" if check.ok else ("unchecked" if check.skipped else "failed"),
             "provider": check.provider, "reason": check.reason or None, **check.data}
    return _write(customer, "bureau", patch, count_attempt=False)


def record_bank(customer: Any, account: str, ifsc: str, check: Check) -> dict[str, Any]:
    digits = re.sub(r"\D", "", account or "")
    patch = {"last4": digits[-4:], "ifsc": ifsc.upper(),
             "status": "verified" if check.verified else ("unchecked" if check.skipped else "failed"),
             "provider": check.provider, "name_at_bank": check.data.get("name_at_bank"),
             "reason": check.reason or None, "at": datetime.now().isoformat(timespec="seconds")}
    return _write(customer, "bank", patch, count_attempt=True)


def prefill_from(entry: dict[str, Any]) -> dict[str, Any]:
    """The application fields a verified record can fill in, so the customer types less."""
    out: dict[str, Any] = {}
    if entry.get("name"):
        out["full_name"] = str(entry["name"]).title()
    age = age_from_dob(entry.get("dob"))
    if age and 18 <= age <= 75:
        out["age"] = age
    if entry.get("gender") in ("M", "F", "T"):
        out["gender"] = {"M": "male", "F": "female", "T": "other"}[entry["gender"]]
    if entry.get("pincode") and re.fullmatch(r"[1-9]\d{5}", str(entry["pincode"])):
        out["pincode"] = str(entry["pincode"])
    return out


def kyc_view(customer: Any) -> dict[str, Any]:
    """What the customer's own app is told: the badge, never the numbers or the vendor."""
    kyc = customer.kyc or {}
    out: dict[str, Any] = {}
    for key in ("pan", "aadhaar", "bank"):
        entry = kyc.get(key)
        if not entry:
            continue
        out[key] = {"status": entry.get("status"), "last4": entry.get("last4"),
                    "name": entry.get("name"), "verified_at": entry.get("verified_at"),
                    "attempts_left": attempts_left(customer, key)}
    bureau = kyc.get("bureau")
    if bureau and bureau.get("score"):
        out["bureau"] = {"status": bureau.get("status"), "band": bureau.get("band"),
                         "pulled_at": bureau.get("pulled_at")}
    return out


def kyc_admin_view(customer: Any, *, pii: bool) -> dict[str, Any]:
    """What staff see. Without the `pii` permission the numbers stay masked, as everywhere else."""
    kyc = customer.kyc or {}
    out: dict[str, Any] = {}
    for key in ("pan", "aadhaar", "bank"):
        entry = kyc.get(key)
        if not entry:
            continue
        last4 = entry.get("last4") or ""
        shown = {"pan": f"XXXXX{last4}", "aadhaar": f"XXXX XXXX {last4}",
                 "bank": f"XXXXXX{last4}"}[key]
        if pii and key == "pan":
            shown = read_pan(customer) or shown
        out[key] = {"status": entry.get("status"), "number": shown, "name": entry.get("name"),
                    "dob": entry.get("dob") if pii else None, "provider": entry.get("provider"),
                    "reason": entry.get("reason"), "verified_at": entry.get("verified_at"),
                    "at": entry.get("at"), "ifsc": entry.get("ifsc"),
                    "name_at_bank": entry.get("name_at_bank")}
    if kyc.get("bureau"):
        out["bureau"] = {k: v for k, v in kyc["bureau"].items() if k != "reason"} | {
            "reason": kyc["bureau"].get("reason")}
    return out
