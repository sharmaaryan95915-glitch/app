"""External service integrations: one place to wire a vendor in, and one switch to turn it off.

Each *category* below (SMS, WhatsApp, PAN verification, ...) is a socket. A vendor is plugged
into it by choosing a provider, filling in the settings and pasting the API key; staff do this
in Admin -> Integrations, with no deploy.

Three rules hold the whole thing together:

1. **Off never breaks the journey.** Every caller asks `guard()` for permission first. A service
   that is switched off, has no key, or has tripped its breaker returns `Skipped`, and the caller
   degrades: another message channel, or an unverified-but-accepted answer. A customer is never
   stopped because a vendor is down.
2. **Failures switch a service off by themselves.** After `BREAKER_THRESHOLD` consecutive
   failures the breaker trips, so a dead vendor stops costing every customer a timeout. It
   retries once after `BREAKER_COOLDOWN`; staff can also reset it by hand.
3. **Keys are write-only.** Secrets are encrypted with `SECRETS_KEY` before they are stored and
   are never returned by the API — the console shows only whether a key is set.

To add a vendor: add an entry to its category's `providers`, implement the call in the module
that owns the category (`notify.py` for messages, `kyc.py` for PAN/Aadhaar/bureau), and wrap the
call in `guard()`.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import utcnow
from ..models import Integration, IntegrationCall

log = logging.getLogger("creditpaisa.integrations")

BREAKER_THRESHOLD = 5  # consecutive failures before a service switches itself off
BREAKER_COOLDOWN = timedelta(minutes=10)  # then one call is let through to see if it recovered
CALL_LOG_KEEP = 2000  # rows per category


# ---------------------------------------------------------------- the catalogue
@dataclass(frozen=True)
class Field:
    name: str
    label: str
    hint: str = ""
    required: bool = True
    secret: bool = False
    kind: str = "text"  # text | number | url | select
    options: tuple[str, ...] = ()
    placeholder: str = ""


@dataclass(frozen=True)
class Provider:
    key: str
    label: str
    docs: str = ""
    fields: tuple[Field, ...] = ()


@dataclass(frozen=True)
class Category:
    key: str
    label: str
    group: str  # messaging | verification
    purpose: str  # what it is for, in the console's words
    when_off: str  # what happens to the customer when it is off
    providers: tuple[Provider, ...] = ()
    optional: bool = True  # False = the product is materially worse without it


# "console" is always available: it writes to the outbox / returns a stub, so the whole app runs
# with nothing purchased. It is what every category falls back to in development.
CONSOLE = Provider(key="console", label="Not connected (log only)", docs="")

CATALOGUE: tuple[Category, ...] = (
    Category(
        key="sms", label="SMS", group="messaging",
        purpose="OTPs and reminder links by text message.",
        when_off="OTPs and reminders go out on the customer's other channels instead.",
        providers=(
            CONSOLE,
            Provider("msg91", "MSG91", "https://docs.msg91.com", (
                Field("auth_key", "Auth key", secret=True),
                Field("sender_id", "Sender ID", "The 6-letter DLT-approved header, e.g. CRDPSA"),
                Field("otp_template_id", "OTP template ID", "DLT-registered template for login codes"),
                Field("resume_template_id", "Reminder template ID", "DLT-registered template for resume links"),
            )),
            Provider("twilio", "Twilio", "https://www.twilio.com/docs/sms", (
                Field("account_sid", "Account SID"),
                Field("auth_token", "Auth token", secret=True),
                Field("from_number", "From number", "In +91 format"),
            )),
        ),
    ),
    Category(
        key="whatsapp", label="WhatsApp", group="messaging",
        purpose="Reminders and updates on WhatsApp, for customers who opted in.",
        when_off="Those customers get an SMS or push instead.",
        providers=(
            CONSOLE,
            Provider("meta", "WhatsApp Cloud API (Meta)", "https://developers.facebook.com/docs/whatsapp/cloud-api", (
                Field("token", "Permanent access token", secret=True),
                Field("phone_number_id", "Phone number ID"),
                Field("otp_template", "OTP template name", required=False, placeholder="login_otp"),
                Field("resume_template", "Reminder template name", required=False, placeholder="resume_application"),
            )),
            Provider("gupshup", "Gupshup", "https://docs.gupshup.io", (
                Field("api_key", "API key", secret=True),
                Field("source_number", "Source number"),
                Field("app_name", "App name"),
            )),
        ),
    ),
    Category(
        key="email", label="Email", group="messaging",
        purpose="OTPs, reminders and ticket updates by email.",
        when_off="Customers with no phone still get push; others get nothing by email.",
        providers=(
            CONSOLE,
            Provider("smtp", "SMTP (SES, SendGrid, Zoho...)", "", (
                Field("host", "SMTP host"),
                Field("port", "Port", kind="number", placeholder="587"),
                Field("user", "Username", required=False),
                Field("password", "Password", secret=True, required=False),
                Field("from_address", "From address", placeholder="Credit Paisa <no-reply@creditpaisa.in>"),
            )),
        ),
    ),
    Category(
        key="push", label="App notifications", group="messaging",
        purpose="Push notifications to the app.",
        when_off="Reminders fall back to WhatsApp, SMS or email.",
        providers=(CONSOLE, Provider("expo", "Expo push", "https://docs.expo.dev/push-notifications/overview/", (
            Field("access_token", "Expo access token", required=False, secret=True,
                  hint="Only needed if push security is enabled on the Expo project"),
        ))),
    ),
    Category(
        key="pan", label="PAN verification", group="verification", optional=False,
        purpose="Confirms the PAN is real and returns the name on the card, so the customer's "
                "name and date of birth are filled in for them instead of typed.",
        when_off="The customer types their name themselves and the PAN is accepted unverified. "
                 "Lenders that require a verified PAN still see the application.",
        providers=(
            CONSOLE,
            Provider("karza", "Karza / Perfios", "https://docs.karza.in", (
                Field("api_key", "API key", secret=True),
                Field("base_url", "Base URL", required=False, placeholder="https://api.karza.in/v3"),
            )),
            Provider("signzy", "Signzy", "https://docs.signzy.com", (
                Field("api_key", "API key", secret=True),
                Field("base_url", "Base URL", required=False, placeholder="https://api.signzy.app"),
            )),
            Provider("cashfree", "Cashfree Verification", "https://docs.cashfree.com/docs/verification-suite", (
                Field("client_id", "Client ID"),
                Field("client_secret", "Client secret", secret=True),
            )),
            Provider("custom", "Other (custom HTTP)", "", (
                Field("url", "Endpoint URL", kind="url", hint="POST; the PAN is sent as JSON"),
                Field("api_key", "API key", secret=True, required=False),
                Field("header_name", "Key header", required=False, placeholder="x-api-key"),
                Field("pan_field", "Request field for the PAN", required=False, placeholder="pan"),
                Field("name_path", "Response path to the name", required=False, placeholder="result.name"),
                Field("dob_path", "Response path to the date of birth", required=False, placeholder="result.dob"),
            )),
        ),
    ),
    Category(
        key="aadhaar", label="Aadhaar verification", group="verification",
        purpose="Aadhaar OTP eKYC, for lenders that need it before they will look at a file.",
        when_off="The step is skipped. Aadhaar is never required to get offers.",
        providers=(
            CONSOLE,
            Provider("karza", "Karza / Perfios", "https://docs.karza.in", (
                Field("api_key", "API key", secret=True),
                Field("base_url", "Base URL", required=False, placeholder="https://api.karza.in/v3"),
            )),
            Provider("signzy", "Signzy", "https://docs.signzy.com", (
                Field("api_key", "API key", secret=True),
                Field("base_url", "Base URL", required=False),
            )),
            Provider("custom", "Other (custom HTTP)", "", (
                Field("send_otp_url", "Send-OTP endpoint", kind="url"),
                Field("verify_otp_url", "Verify-OTP endpoint", kind="url"),
                Field("api_key", "API key", secret=True, required=False),
                Field("header_name", "Key header", required=False, placeholder="x-api-key"),
            )),
        ),
    ),
    Category(
        key="bureau", label="Credit bureau", group="verification",
        purpose="A soft pull of the customer's credit score and existing loans, so matching uses "
                "their real profile instead of what they remember.",
        when_off="The customer's own answer about their score is used, and 'I don't know' is "
                 "treated as new-to-credit.",
        providers=(
            CONSOLE,
            Provider("cibil", "TransUnion CIBIL", "https://www.transunioncibil.com", (
                Field("member_code", "Member code"),
                Field("password", "Password", secret=True),
                Field("base_url", "Base URL", required=False),
            )),
            Provider("experian", "Experian India", "https://www.experian.in", (
                Field("client_id", "Client ID"),
                Field("client_secret", "Client secret", secret=True),
                Field("base_url", "Base URL", required=False),
            )),
            Provider("equifax", "Equifax India", "https://www.equifax.co.in", (
                Field("member_number", "Member number"),
                Field("security_code", "Security code", secret=True),
                Field("base_url", "Base URL", required=False),
            )),
            Provider("crif", "CRIF High Mark", "https://www.crifhighmark.com", (
                Field("user_id", "User ID"),
                Field("password", "Password", secret=True),
                Field("base_url", "Base URL", required=False),
            )),
            Provider("custom", "Other (custom HTTP)", "", (
                Field("url", "Endpoint URL", kind="url"),
                Field("api_key", "API key", secret=True, required=False),
                Field("header_name", "Key header", required=False, placeholder="x-api-key"),
                Field("score_path", "Response path to the score", required=False, placeholder="result.score"),
            )),
        ),
    ),
    Category(
        key="bank_account", label="Bank account check", group="verification",
        purpose="Penny-drop check that the account number and IFSC belong to the customer, "
                "before a lender sets up a NACH mandate.",
        when_off="The account is accepted as entered and the lender verifies it themselves.",
        providers=(
            CONSOLE,
            Provider("cashfree", "Cashfree Verification", "https://docs.cashfree.com/docs/verification-suite", (
                Field("client_id", "Client ID"),
                Field("client_secret", "Client secret", secret=True),
            )),
            Provider("razorpay", "Razorpay", "https://razorpay.com/docs/payments/bank-account-verification/", (
                Field("key_id", "Key ID"),
                Field("key_secret", "Key secret", secret=True),
            )),
            Provider("custom", "Other (custom HTTP)", "", (
                Field("url", "Endpoint URL", kind="url"),
                Field("api_key", "API key", secret=True, required=False),
                Field("header_name", "Key header", required=False, placeholder="x-api-key"),
            )),
        ),
    ),
)

BY_KEY: dict[str, Category] = {c.key: c for c in CATALOGUE}


def provider_of(category_key: str, provider_key: str) -> Provider | None:
    cat = BY_KEY.get(category_key)
    if not cat:
        return None
    return next((p for p in cat.providers if p.key == provider_key), None)


# ---------------------------------------------------------------- secrets at rest
def _fernet() -> Fernet:
    """Key from SECRETS_KEY. Without one, a key derived from JWT_SECRET is used so development
    works; production must set SECRETS_KEY or rotating JWT_SECRET loses every stored credential."""
    raw = settings.secrets_key or settings.jwt_secret
    if not settings.secrets_key:
        log.warning("SECRETS_KEY is not set: integration credentials are encrypted with a key "
                    "derived from JWT_SECRET. Set SECRETS_KEY before production.")
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(raw.encode()).digest()))


def encrypt_secrets(values: dict[str, str]) -> str:
    return _fernet().encrypt(json.dumps(values).encode()).decode()


def decrypt_secrets(blob: str | None) -> dict[str, str]:
    if not blob:
        return {}
    try:
        return json.loads(_fernet().decrypt(blob.encode()).decode())
    except (InvalidToken, ValueError):
        log.error("Stored integration credentials could not be decrypted: SECRETS_KEY has changed. "
                  "Re-enter the affected keys in Admin > Integrations.")
        return {}


# ---------------------------------------------------------------- live state
@dataclass
class State:
    key: str
    provider: str
    enabled: bool
    config: dict[str, Any] = field(default_factory=dict)
    secrets: dict[str, str] = field(default_factory=dict)
    sandbox: bool = False
    auto_disabled: bool = False
    row: Integration | None = None

    @property
    def live(self) -> bool:
        """Usable right now: switched on, a real provider, and not tripped."""
        return self.enabled and self.provider != "console" and not self.auto_disabled

    def get(self, name: str, default: Any = None) -> Any:
        return self.secrets.get(name) or self.config.get(name) or default

    def missing_fields(self) -> list[str]:
        prov = provider_of(self.key, self.provider)
        if not prov:
            return []
        return [f.label for f in prov.fields if f.required and not self.get(f.name)]


async def row_for(db: AsyncSession, key: str) -> Integration:
    row = await db.get(Integration, key)
    if row is None:
        row = Integration(key=key, provider="console", enabled=False, config={})
        db.add(row)
        await db.flush()
    return row


async def state(db: AsyncSession, key: str) -> State:
    """Current wiring for a category. Falls back to the env-var settings for messaging
    categories, so an existing .env keeps working without touching the console."""
    row = await db.get(Integration, key)
    if row is None:
        return _from_env(key)
    auto = row.auto_disabled
    if auto and row.auto_disabled_at and utcnow() - row.auto_disabled_at > BREAKER_COOLDOWN:
        auto = False  # cooldown passed: let one call through to see if the vendor is back
    return State(key=key, provider=row.provider, enabled=row.enabled, config=dict(row.config or {}),
                 secrets=decrypt_secrets(row.secret_enc), sandbox=row.sandbox, auto_disabled=auto, row=row)


def _from_env(key: str) -> State:
    """Before anything is configured in the console, honour the .env provider settings."""
    s = settings
    env: dict[str, tuple[str, dict[str, Any]]] = {
        "sms": (s.sms_provider, {"auth_key": s.msg91_auth_key, "otp_template_id": s.msg91_otp_template_id,
                                 "resume_template_id": s.msg91_resume_template_id}),
        "whatsapp": (s.whatsapp_provider, {"token": s.meta_wa_token, "phone_number_id": s.meta_wa_phone_number_id,
                                           "otp_template": s.meta_wa_otp_template,
                                           "resume_template": s.meta_wa_resume_template}),
        "email": (s.email_provider, {"host": s.smtp_host, "port": s.smtp_port, "user": s.smtp_user,
                                     "password": s.smtp_password, "from_address": s.smtp_from}),
        "push": (s.push_provider, {}),
    }
    provider, cfg = env.get(key, ("console", {}))
    cfg = {k: v for k, v in cfg.items() if v is not None}
    return State(key=key, provider=provider, enabled=provider != "console", config=cfg)


async def all_states(db: AsyncSession) -> dict[str, State]:
    return {c.key: await state(db, c.key) for c in CATALOGUE}


# ---------------------------------------------------------------- calling a provider
class Skipped(Exception):
    """Raised by `guard` when the category is not usable. Callers catch it and degrade.

    `state` is the wiring that was skipped, so the caller can say which provider was off — or
    tell "nothing is connected yet" apart from "staff switched this off".
    """

    def __init__(self, reason: str, state: State | None = None):
        self.reason = reason
        self.state = state
        super().__init__(reason)


@dataclass
class Call:
    """Handed to the caller inside `guard`; the caller records the outcome on it."""
    state: State
    operation: str
    status_code: int | None = None
    meta: dict[str, Any] = field(default_factory=dict)


@asynccontextmanager
async def guard(db: AsyncSession, key: str, operation: str, customer_id: str | None = None):
    """Wrap one provider call: permission, timing, health and the call log.

        try:
            async with guard(db, "pan", "verify") as call:
                data = await _karza_pan(call.state, pan)
                call.meta = {"verified": True}
        except Skipped as e:
            ...carry on without it...

    Raises `Skipped` when the service is off, unconfigured or tripped. Any other exception is
    recorded as a failure, counts towards the breaker, and is re-raised for the caller to handle.
    """
    st = await state(db, key)
    if st.provider == "console":
        raise Skipped("no provider connected", st)
    if not st.enabled:
        raise Skipped("switched off in Admin > Integrations", st)
    if st.auto_disabled:
        raise Skipped(f"paused automatically after {BREAKER_THRESHOLD} failures in a row", st)
    missing = st.missing_fields()
    if missing:
        raise Skipped(f"not configured: {', '.join(missing)} missing", st)

    call = Call(state=st, operation=operation)
    started = time.perf_counter()
    try:
        yield call
    except Exception as exc:  # noqa: BLE001 - recorded, then re-raised
        await _record(db, st, call, ok=False, started=started, error=str(exc)[:500], customer_id=customer_id)
        raise
    else:
        await _record(db, st, call, ok=True, started=started, customer_id=customer_id)


async def _record(db: AsyncSession, st: State, call: Call, *, ok: bool, started: float,
                  error: str | None = None, customer_id: str | None = None) -> None:
    latency = int((time.perf_counter() - started) * 1000)
    db.add(IntegrationCall(key=st.key, provider=st.provider, operation=call.operation, ok=ok,
                           status_code=call.status_code, latency_ms=latency, error=error,
                           meta=call.meta, customer_id=customer_id))
    row = st.row or await row_for(db, st.key)
    now = utcnow()
    if ok:
        row.calls_ok += 1
        row.consecutive_failures = 0
        row.last_ok_at = now
        if row.auto_disabled:  # recovered during the cooldown probe
            row.auto_disabled = False
            row.auto_disabled_at = None
            log.info("Integration %s recovered and is live again", st.key)
    else:
        row.calls_failed += 1
        row.consecutive_failures += 1
        row.last_error_at = now
        row.last_error = error
        if row.consecutive_failures >= BREAKER_THRESHOLD and not row.auto_disabled:
            row.auto_disabled = True
            row.auto_disabled_at = now
            log.error("Integration %s paused after %d consecutive failures: %s",
                      st.key, row.consecutive_failures, error)
    if (row.calls_ok + row.calls_failed) % 500 == 0:
        await _trim_log(db, st.key)


async def _trim_log(db: AsyncSession, key: str) -> None:
    """Keep the last CALL_LOG_KEEP calls per service. The log is for reading after an outage,
    not an archive, and a busy SMS provider would otherwise fill the table."""
    cutoff = await db.scalar(
        select(IntegrationCall.id).where(IntegrationCall.key == key)
        .order_by(IntegrationCall.id.desc()).offset(CALL_LOG_KEEP).limit(1)
    )
    if cutoff is not None:
        await db.execute(delete(IntegrationCall).where(IntegrationCall.key == key,
                                                       IntegrationCall.id <= cutoff))


async def recent_calls(db: AsyncSession, key: str, limit: int = 50) -> list[IntegrationCall]:
    rows = await db.execute(select(IntegrationCall).where(IntegrationCall.key == key)
                            .order_by(IntegrationCall.created_at.desc()).limit(limit))
    return list(rows.scalars().all())


async def usable_keys(db: AsyncSession) -> set[str]:
    """Categories that can serve a call right now.

    `console` counts: it logs instead of calling a vendor, which is what makes the app runnable
    with nothing purchased. A category that is switched off, paused or half-configured does not.
    """
    out: set[str] = set()
    for cat in CATALOGUE:
        st = await state(db, cat.key)
        if st.provider == "console" or (st.live and not st.missing_fields()):
            out.add(cat.key)
    return out


async def health(db: AsyncSession) -> dict[str, str]:
    """One word per category for the dashboard: live | off | paused | unconfigured.

    A provider that is chosen but half-filled reads "unconfigured" even before it is switched
    on — that is the state staff are in mid-setup, and it is the one that needs an action.
    """
    out: dict[str, str] = {}
    for cat in CATALOGUE:
        st = await state(db, cat.key)
        if st.auto_disabled:
            out[cat.key] = "paused"
        elif st.provider != "console" and st.missing_fields():
            out[cat.key] = "unconfigured"
        elif not st.enabled or st.provider == "console":
            out[cat.key] = "off"
        else:
            out[cat.key] = "live"
    return out
