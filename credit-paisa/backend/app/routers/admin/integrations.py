"""Admin: wire up an external service, switch it off, test it, read its call log.

This is the screen the team uses after buying an SMS plan or a PAN verification account: choose
the provider, paste the key, press **Test**, then turn it on. Nothing here needs a deploy, and
nothing here can break a customer's journey — a service that is off, half-filled or paused is
skipped by its callers (see `services/integrations.py`).

Secrets are write-only. They are encrypted with `SECRETS_KEY` before they are stored and are
never returned: the console shows which keys are set, not what they are.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ...config import settings
from ...db import get_db, utcnow
from ...models import StaffUser
from ...schemas import IntegrationPatch, IntegrationTestIn
from ...security import client_ip, has_perm, require
from ...serializers import iso
from ...services import integrations as ix
from ...services import kyc, notify
from ...services.common import audit

router = APIRouter(prefix="/api/admin", tags=["admin"])
DB = Annotated[AsyncSession, Depends(get_db)]
Reader = Annotated[StaffUser, Depends(require("integrations"))]
Writer = Annotated[StaffUser, Depends(require("integrations:write"))]

# What a test needs from the person running it, per category. Shown next to the Test button.
TEST_HINTS: dict[str, str] = {
    "sms": "A mobile number to text.",
    "whatsapp": "A WhatsApp number that has messaged you, or is on your test list.",
    "email": "An email address.",
    "push": "An Expo push token from a device that has opened the app.",
    "pan": "A real PAN — use your own.",
    "aadhaar": "A real Aadhaar number. The test only asks the vendor to send its OTP.",
    "bureau": "A name and mobile number, and a PAN if you have one.",
    "bank_account": "An account number and its IFSC.",
}


def _field_view(f: ix.Field) -> dict[str, Any]:
    return {"name": f.name, "label": f.label, "hint": f.hint, "required": f.required,
            "secret": f.secret, "kind": f.kind, "options": list(f.options), "placeholder": f.placeholder}


def _provider_view(p: ix.Provider) -> dict[str, Any]:
    return {"key": p.key, "label": p.label, "docs": p.docs, "fields": [_field_view(f) for f in p.fields]}


def _state_view(cat: ix.Category, st: ix.State, status: str) -> dict[str, Any]:
    row = st.row
    return {
        "provider": st.provider,
        "enabled": st.enabled,
        "sandbox": st.sandbox,
        "config": st.config,
        "secrets_set": sorted(st.secrets),
        "missing": st.missing_fields(),
        "health": status,
        "from_env": row is None and st.provider != "console",
        "auto_disabled": st.auto_disabled,
        "auto_disabled_at": iso(row.auto_disabled_at) if row else None,
        "consecutive_failures": row.consecutive_failures if row else 0,
        "calls_ok": row.calls_ok if row else 0,
        "calls_failed": row.calls_failed if row else 0,
        "last_ok_at": iso(row.last_ok_at) if row else None,
        "last_error_at": iso(row.last_error_at) if row else None,
        "last_error": row.last_error if row else None,
        "last_test_at": iso(row.last_test_at) if row else None,
        "last_test_ok": row.last_test_ok if row else None,
        "updated_by": row.updated_by if row else None,
        "updated_at": iso(row.updated_at) if row else None,
    }


@router.get("/integrations")
async def list_integrations(db: DB, staff: Reader) -> dict:
    """The whole catalogue with its current wiring: what the console renders."""
    health = await ix.health(db)
    out = []
    for cat in ix.CATALOGUE:
        st = await ix.state(db, cat.key)
        out.append({
            "key": cat.key, "label": cat.label, "group": cat.group, "purpose": cat.purpose,
            "when_off": cat.when_off, "optional": cat.optional, "test_hint": TEST_HINTS.get(cat.key, ""),
            "providers": [_provider_view(p) for p in cat.providers],
            "state": _state_view(cat, st, health[cat.key]),
        })
    return {
        "categories": out,
        "editable": has_perm(staff.role, "integrations:write"),
        "secrets_key_set": bool(settings.secrets_key),
        "breaker": {"threshold": ix.BREAKER_THRESHOLD,
                    "cooldown_minutes": int(ix.BREAKER_COOLDOWN.total_seconds() // 60)},
    }


@router.put("/integrations/{key}")
async def update_integration(key: str, body: IntegrationPatch, db: DB, staff: Writer, request: Request) -> dict:
    """Change one service's wiring. Enabling is refused while a required field is empty, so a
    service is never switched on in a state where every call would fail."""
    cat = ix.BY_KEY.get(key)
    if cat is None:
        raise HTTPException(404, "Unknown service")
    row = await ix.row_for(db, key)
    before = {"provider": row.provider, "enabled": row.enabled, "sandbox": row.sandbox}

    # An unsaved category may still be configured from .env; keep that as the starting point.
    current = await ix.state(db, key)
    if row.provider == "console" and current.provider != "console":
        row.provider, row.enabled, row.config = current.provider, current.enabled, dict(current.config)
        if current.secrets:
            row.secret_enc = ix.encrypt_secrets(current.secrets)

    provider_key = body.provider or row.provider
    provider = ix.provider_of(key, provider_key)
    if provider is None:
        raise HTTPException(422, f"'{provider_key}' is not a provider for {cat.label}")
    if body.provider and body.provider != row.provider:
        row.provider = body.provider
        row.config, row.secret_enc = {}, None  # a different vendor needs different fields
        row.enabled = False
        row.auto_disabled, row.auto_disabled_at, row.consecutive_failures = False, None, 0

    known = {f.name: f for f in provider.fields}
    config = dict(row.config or {})
    secrets = ix.decrypt_secrets(row.secret_enc)

    for name, value in (body.config or {}).items():
        f = known.get(name)
        if f is None:
            continue  # ignore fields that do not belong to this provider
        if f.secret:  # never let a secret land in the plaintext config
            if str(value).strip():
                secrets[name] = str(value)
        elif str(value).strip() == "":
            config.pop(name, None)
        else:
            config[name] = int(value) if f.kind == "number" and str(value).isdigit() else value
    for name, value in (body.secrets or {}).items():
        if name in known and str(value).strip():
            secrets[name] = str(value)
    for name in body.clear_secrets or []:
        secrets.pop(name, None)

    row.config = config
    row.secret_enc = ix.encrypt_secrets(secrets) if secrets else None
    if body.sandbox is not None:
        row.sandbox = body.sandbox

    if body.enabled is not None:
        if body.enabled:
            probe = ix.State(key=key, provider=row.provider, enabled=True, config=config, secrets=secrets)
            if row.provider == "console":
                raise HTTPException(422, f"Choose a provider for {cat.label} before switching it on")
            missing = probe.missing_fields()
            if missing:
                raise HTTPException(422, f"Fill in {', '.join(missing)} before switching {cat.label} on")
            row.auto_disabled, row.auto_disabled_at, row.consecutive_failures = False, None, 0
        row.enabled = body.enabled

    row.updated_by = staff.name
    after = {"provider": row.provider, "enabled": row.enabled, "sandbox": row.sandbox}
    changes: dict[str, Any] = {k: {"from": before[k], "to": v} for k, v in after.items() if before[k] != v}
    if body.config:
        changes["config"] = sorted(n for n in body.config if n in known and not known[n].secret)
    touched = sorted({n for n in (body.secrets or {}) if n in known}
                     | {n for n, f in known.items() if f.secret and n in (body.config or {})})
    if touched:
        changes["keys_set"] = touched  # names only: the values are never logged
    if body.clear_secrets:
        changes["keys_cleared"] = body.clear_secrets
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="integration_changed",
                entity_type="integration", entity_id=key, details=changes, ip=client_ip(request))
    await db.commit()

    st = await ix.state(db, key)
    return {"ok": True, "state": _state_view(cat, st, (await ix.health(db))[key])}


@router.post("/integrations/{key}/resume")
async def resume_integration(key: str, db: DB, staff: Writer, request: Request) -> dict:
    """Clear a tripped breaker and let the service try again straight away."""
    cat = ix.BY_KEY.get(key)
    if cat is None:
        raise HTTPException(404, "Unknown service")
    row = await ix.row_for(db, key)
    row.auto_disabled, row.auto_disabled_at, row.consecutive_failures = False, None, 0
    row.updated_by = staff.name
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="integration_resumed",
                entity_type="integration", entity_id=key, ip=client_ip(request))
    await db.commit()
    st = await ix.state(db, key)
    return {"ok": True, "state": _state_view(cat, st, (await ix.health(db))[key])}


async def _run_test(db: AsyncSession, key: str, body: IntegrationTestIn) -> tuple[bool, str]:
    """One real call to the vendor, with whatever the person typed. Returns (ok, message)."""
    if key in ("sms", "whatsapp", "email", "push"):
        if not body.to:
            return False, "Enter where to send the test message."
        note = await notify.dispatch(
            db, channel=key, to=body.to, template="resume_1",
            body="Credit Paisa: this is a test message from the admin console. No action needed.",
            subject="Credit Paisa test message", link=settings.public_base_url, language="en",
            variables={"name": "Test", "link": settings.public_base_url},
        )
        if note.provider == "console":
            return False, "Nothing is connected yet, so the message was only written to the log."
        if note.status == "sent":
            return True, f"Sent through {note.provider}." + (
                " SMS and WhatsApp use your approved reminder template, so the text you receive is "
                "that template, not the line above." if key in ("sms", "whatsapp") else "")
        return False, note.error or f"{note.provider} did not accept it."

    if key == "pan":
        if not body.value:
            return False, "Enter a PAN to look up."
        r = await kyc.verify_pan(db, body.value, claimed_name=body.name or None)
        if r.skipped:
            return False, f"Not called: {r.reason}."
        return (True, f"Verified. The name on the card is {r.data.get('name')}.") if r.ok else (False, r.reason)

    if key == "aadhaar":
        if not body.value:
            return False, "Enter an Aadhaar number."
        r = await kyc.aadhaar_send_otp(db, body.value)
        if r.skipped:
            return False, f"Not called: {r.reason}."
        return (True, "The vendor accepted it and sent an OTP to the registered mobile.") if r.ok else (False, r.reason)

    if key == "bureau":
        if not (body.name and body.to):
            return False, "Enter a name and a mobile number."
        r = await kyc.bureau_pull(db, name=body.name, phone=body.to, pan=body.value or None)
        if r.skipped:
            return False, f"Not called: {r.reason}."
        return (True, f"Score {r.data.get('score')} ({r.data.get('band')}).") if r.ok else (False, r.reason)

    if key == "bank_account":
        if not (body.value and body.ifsc):
            return False, "Enter an account number and its IFSC."
        r = await kyc.verify_bank_account(db, body.value, body.ifsc, name=body.name or None)
        if r.skipped:
            return False, f"Not called: {r.reason}."
        return (True, f"The bank holds this account as {r.data.get('name_at_bank')}.") if r.ok else (False, r.reason)

    return False, "No test for this service."


@router.post("/integrations/{key}/test")
async def test_integration(key: str, body: IntegrationTestIn, db: DB, staff: Writer, request: Request) -> dict:
    """Make one real call with the saved credentials. It costs a vendor credit, and a failure
    counts towards the breaker — which is the point: a test that cannot fail proves nothing."""
    cat = ix.BY_KEY.get(key)
    if cat is None:
        raise HTTPException(404, "Unknown service")
    ok, message = await _run_test(db, key, body)
    row = await ix.row_for(db, key)
    row.last_test_at, row.last_test_ok = utcnow(), ok
    await audit(db, actor_type="staff", actor_id=staff.id, actor_name=staff.name, action="integration_tested",
                entity_type="integration", entity_id=key, details={"ok": ok, "result": message},
                ip=client_ip(request))
    await db.commit()
    st = await ix.state(db, key)
    return {"ok": ok, "message": message, "state": _state_view(cat, st, (await ix.health(db))[key])}


@router.get("/integrations/{key}/calls")
async def integration_calls(key: str, db: DB, staff: Reader,
                            limit: Annotated[int, Query(ge=1, le=200)] = 50) -> dict:
    """The last calls to one service, newest first — what staff read when a vendor goes quiet."""
    if key not in ix.BY_KEY:
        raise HTTPException(404, "Unknown service")
    rows = await ix.recent_calls(db, key, limit)
    return {"calls": [{
        "id": c.id, "provider": c.provider, "operation": c.operation, "ok": c.ok,
        "status_code": c.status_code, "latency_ms": c.latency_ms, "error": c.error,
        "meta": c.meta or {}, "customer_id": c.customer_id, "at": iso(c.created_at),
    } for c in rows]}
