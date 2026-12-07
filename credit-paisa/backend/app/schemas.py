"""Request bodies. Responses are plain dicts built in app/serializers.py."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .i18n import LANGUAGES

PHONE_RE = re.compile(r"^[6-9]\d{9}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")


def normalize_phone(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    digits = re.sub(r"\D", "", value)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not PHONE_RE.match(digits):
        raise ValueError("Enter a valid 10-digit Indian mobile number")
    return digits


def normalize_email(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    v = value.strip().lower()
    if not EMAIL_RE.match(v) or len(v) > 254:
        raise ValueError("Enter a valid email address")
    return v


Lang = str


def _lang(v: str | None) -> str | None:
    if v is None:
        return None
    if v not in LANGUAGES:
        raise ValueError(f"Unsupported language '{v}'")
    return v


# ---------------------------------------------------------------- auth / profile
class GuestIn(BaseModel):
    device_id: str = Field(min_length=6, max_length=64)
    language: Lang = "hi"
    _v = field_validator("language")(_lang)


class OtpRequestIn(BaseModel):
    channel: Literal["sms", "whatsapp", "email"] = "sms"
    phone: str | None = None
    email: str | None = None
    resume_token: str | None = Field(default=None, max_length=64)
    purpose: Literal["login", "link", "resume"] = "login"
    language: Lang = "hi"

    _p = field_validator("phone")(normalize_phone)
    _e = field_validator("email")(normalize_email)
    _l = field_validator("language")(_lang)


class OtpVerifyIn(BaseModel):
    code: str = Field(min_length=4, max_length=8)
    phone: str | None = None
    email: str | None = None
    resume_token: str | None = Field(default=None, max_length=64)
    purpose: Literal["login", "link", "resume"] = "login"
    device_id: str | None = Field(default=None, max_length=64)
    language: Lang | None = None
    whatsapp_opt_in: bool = False

    _p = field_validator("phone")(normalize_phone)
    _e = field_validator("email")(normalize_email)
    _l = field_validator("language")(_lang)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    language: Lang | None = None
    push_token: str | None = Field(default=None, max_length=255)
    consents: dict[Literal["marketing", "whatsapp", "reminders"], bool] | None = None
    _l = field_validator("language")(_lang)


class InstallIn(BaseModel):
    device_id: str = Field(min_length=6, max_length=64)
    platform: Literal["android", "ios", "web"] = "android"
    app_version: str | None = Field(default=None, max_length=20)
    os_version: str | None = Field(default=None, max_length=40)
    device_model: str | None = Field(default=None, max_length=80)
    language: str | None = Field(default=None, max_length=8)
    utm_source: str | None = Field(default=None, max_length=80)
    utm_medium: str | None = Field(default=None, max_length=80)
    utm_campaign: str | None = Field(default=None, max_length=120)


class EventIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    props: dict[str, Any] = Field(default_factory=dict)


class EventsIn(BaseModel):
    device_id: str | None = Field(default=None, max_length=64)
    events: list[EventIn] = Field(max_length=100)


# ---------------------------------------------------------------- applications
class ApplicationCreate(BaseModel):
    channel: Literal["voice", "form", "chat"] = "voice"
    language: Lang | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    force_new: bool = False
    _l = field_validator("language")(_lang)


class ApplicationPatch(BaseModel):
    data: dict[str, Any] = Field(default_factory=dict)
    channel: Literal["voice", "form", "chat"] | None = None
    step: str | None = Field(default=None, max_length=20)  # the screen the customer is on (analytics)


class ConsentIn(BaseModel):
    share_with_lenders: bool
    bureau_check: bool = False
    method: Literal["tap", "voice"] = "tap"
    words: str | None = Field(default=None, max_length=500)


class ClickStatusIn(BaseModel):
    status: Literal["applied", "approved", "disbursed", "rejected", "not_applied"]
    amount: int | None = Field(default=None, ge=0, le=100_000_000)


class ResumeIn(BaseModel):
    device_id: str | None = Field(default=None, max_length=64)


# ---------------------------------------------------------------- agent / voice
class AgentTurnIn(BaseModel):
    conversation_id: str | None = None
    application_id: str | None = None
    channel: Literal["voice", "chat"] = "voice"
    text: str | None = Field(default=None, max_length=2000)
    event: Literal["start", "resume", "consent_recorded"] | None = None
    selected: dict[str, Any] | None = None
    input_mode: Literal["voice", "text"] = "voice"
    language: Lang | None = None
    _l = field_validator("language")(_lang)


class ParseIn(BaseModel):
    field: str = Field(max_length=40)
    text: str = Field(max_length=500)
    language: Lang | None = None


class TtsIn(BaseModel):
    text: str = Field(min_length=1, max_length=1500)
    language: Lang = "hi"


# ---------------------------------------------------------------- support
TicketCategory = Literal["query", "complaint", "grievance", "lender_issue", "technical", "data_privacy"]


class TicketCreate(BaseModel):
    category: TicketCategory = "query"
    subject: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    application_id: str | None = None
    channel: Literal["app", "chat", "voice"] = "app"


class TicketReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class CsatIn(BaseModel):
    score: int = Field(ge=1, le=5)


# ---------------------------------------------------------------- admin
class StaffLoginIn(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(max_length=200)


class LenderIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(default=None, max_length=80)
    lender_type: Literal["Bank", "NBFC", "SFB", "MFI", "Fintech NBFC", "Cooperative"] = "NBFC"
    rbi_reg_no: str | None = Field(default=None, max_length=60)
    logo_url: str | None = Field(default=None, max_length=500)
    brand_color: str = Field(default="#0A4A9E", pattern=r"^#[0-9A-Fa-f]{6}$")
    products: list[str] = Field(default_factory=list)
    min_amount: int = Field(default=10_000, ge=1000)
    max_amount: int = Field(default=500_000, ge=1000)
    min_tenure_months: int = Field(default=3, ge=1, le=360)
    max_tenure_months: int = Field(default=36, ge=1, le=360)
    interest_min: float = Field(default=12.0, ge=0, le=60)
    interest_max: float = Field(default=24.0, ge=0, le=60)
    processing_fee_pct: float = Field(default=2.0, ge=0, le=10)
    processing_fee_min: int = Field(default=0, ge=0)
    penal_charges: str | None = Field(default=None, max_length=255)
    disbursal_time: str = Field(default="24-48 hours", max_length=60)
    utm_url: str = Field(min_length=8, max_length=1000)
    kfs_url: str | None = Field(default=None, max_length=1000)
    grievance_name: str | None = Field(default=None, max_length=120)
    grievance_email: str | None = Field(default=None, max_length=255)
    grievance_phone: str | None = Field(default=None, max_length=30)
    documents: list[str] = Field(default_factory=list)
    criteria: dict[str, Any] = Field(default_factory=dict)
    is_active: bool = True
    daily_lead_cap: int | None = Field(default=None, ge=0)
    payout_per_lead: float = Field(default=0, ge=0)
    notes: str | None = Field(default=None, max_length=4000)

    @field_validator("utm_url", "kfs_url", "logo_url")
    @classmethod
    def _https(cls, v: str | None) -> str | None:
        if v and not v.startswith(("https://", "http://")):
            raise ValueError("Link must start with https://")
        return v


class LenderImportIn(BaseModel):
    csv: str = Field(min_length=10, max_length=2_000_000)
    dry_run: bool = False


class MatchTestIn(BaseModel):
    data: dict[str, Any]


class AppAdminPatch(BaseModel):
    staff_notes: str | None = Field(default=None, max_length=4000)
    nudges_paused: bool | None = None


class NudgeIn(BaseModel):
    channels: list[Literal["push", "whatsapp", "sms", "email"]] | None = None


class CustomerAdminPatch(BaseModel):
    status: Literal["active", "blocked"] | None = None


class TicketAdminPatch(BaseModel):
    status: Literal["open", "in_progress", "waiting_customer", "resolved", "closed"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    assigned_staff_id: str | None = None
    category: TicketCategory | None = None


class StaffReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    internal: bool = False


class ConversationMessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class StaffCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=255)
    password: str = Field(min_length=8, max_length=200)
    role: Literal["super_admin", "admin", "ops_manager", "lender_manager", "support_agent", "analyst", "telecaller"]
    _e = field_validator("email")(normalize_email)


class StaffPatch(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    # Tele-calling settings. Only meaningful for staff who work leads; ignored for the rest.
    languages: list[str] | None = Field(default=None, max_length=11)
    daily_lead_cap: int | None = Field(default=None, ge=1, le=500)
    max_uncontacted: int | None = Field(default=None, ge=1, le=100)
    role: Literal["super_admin", "admin", "ops_manager", "lender_manager", "support_agent", "analyst", "telecaller"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)


class SettingIn(BaseModel):
    value: Any


# One model per key in DEFAULT_SETTINGS. PUT /admin/settings/{key} merges the body over the current value,
# validates it here and stores the normalised result, so the reminder engine and the app never read bad types.
class _SettingModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SupportSetting(_SettingModel):
    phone: str = Field(min_length=3, max_length=40)
    email: str = Field(min_length=3, max_length=200)
    whatsapp: str = Field(default="", max_length=40)
    hours: str = Field(default="", max_length=80)


class GrievanceOfficerSetting(_SettingModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    phone: str = Field(min_length=3, max_length=40)
    address: str = Field(min_length=3, max_length=400)
    response_days: int = Field(ge=1, le=30)  # RBI: the customer may go to the Ombudsman after 30 days


class NudgesSetting(_SettingModel):
    enabled: bool
    delays_minutes: list[int] = Field(min_length=1, max_length=5)
    channels: list[Literal["push", "whatsapp", "sms", "email"]] = Field(min_length=1)
    quiet_start_hour: int = Field(ge=0, le=23)
    quiet_end_hour: int = Field(ge=0, le=23)
    expire_after_days: int = Field(ge=1, le=365)
    offers_reminder_hours: int = Field(ge=1, le=720)

    @field_validator("delays_minutes")
    @classmethod
    def _delays(cls, v: list[int]) -> list[int]:
        if any(d < 5 for d in v):
            raise ValueError("each reminder needs at least 5 minutes")
        if any(d > 60 * 24 * 60 for d in v):
            raise ValueError("a reminder can wait at most 60 days")
        # Reminder n goes out after reminder n-1, each measured from the last activity: keep them ascending.
        return sorted(set(v))

    @field_validator("channels")
    @classmethod
    def _channels(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))


class LeadsSetting(_SettingModel):
    enabled: bool
    idle_minutes: int = Field(ge=5, le=60 * 24 * 7)
    daily_cap_default: int = Field(ge=1, le=500)
    max_uncontacted_default: int = Field(ge=1, le=100)


class AiSetting(_SettingModel):
    enabled: bool


class BannerSetting(_SettingModel):
    enabled: bool
    text: str = Field(default="", max_length=160)

    @model_validator(mode="after")
    def _text_when_shown(self) -> BannerSetting:
        if self.enabled and not self.text:
            raise ValueError("write the message before showing the notice")
        return self


SETTING_MODELS: dict[str, type[_SettingModel]] = {
    "support": SupportSetting,
    "grievance_officer": GrievanceOfficerSetting,
    "nudges": NudgesSetting,
    "leads": LeadsSetting,
    "ai": AiSetting,
    "banner": BannerSetting,
}


# ---------------------------------------------------------------- integrations
class IntegrationPatch(BaseModel):
    """One change to a service's wiring in Admin > Integrations.

    Secrets arrive in `secrets` and are encrypted before they are stored; they are never read
    back. A blank value means "leave the stored key alone", so the console can show an empty
    field for a key that is already set. `clear_secrets` deletes one.
    """

    model_config = ConfigDict(extra="forbid")

    provider: str | None = Field(default=None, max_length=40)
    enabled: bool | None = None
    sandbox: bool | None = None
    config: dict[str, Any] | None = None
    secrets: dict[str, str] | None = None
    clear_secrets: list[str] | None = None


class IntegrationTestIn(BaseModel):
    """What to test with. A messaging test needs somewhere to send it; a verification test needs
    a real record to look up — staff use their own PAN or account while setting it up."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    to: str = Field(default="", max_length=200)
    value: str = Field(default="", max_length=40)
    ifsc: str = Field(default="", max_length=20)
    name: str = Field(default="", max_length=120)


# ---------------------------------------------------------------- KYC
class PanIn(BaseModel):
    # Loose here on purpose: the shape is checked in services/kyc.py, which answers in the
    # customer's own words ("PAN should look like ABCDE1234F") rather than pydantic's.
    pan: str = Field(min_length=1, max_length=20)
    application_id: str | None = Field(default=None, max_length=36)


class AadhaarOtpIn(BaseModel):
    aadhaar: str = Field(min_length=1, max_length=20)


class AadhaarVerifyIn(BaseModel):
    request_id: str = Field(min_length=1, max_length=120)
    otp: str = Field(min_length=4, max_length=8)
    application_id: str | None = Field(default=None, max_length=36)


class BankAccountIn(BaseModel):
    account_number: str = Field(min_length=6, max_length=20)
    ifsc: str = Field(min_length=11, max_length=11)


# ---------------------------------------------------------------- lender journey steps
class LenderTaskIn(BaseModel):
    """One post-approval step, as ops pastes it from the lender's mail or portal."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    kind: str = Field(max_length=40)
    url: str | None = Field(default=None, max_length=1200)
    label: str | None = Field(default=None, max_length=120)
    instructions: str | None = Field(default=None, max_length=600)
    due_at: datetime | None = None


class LenderTasksIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tasks: list[LenderTaskIn] = Field(min_length=1, max_length=12)
    notify: bool = True


class LenderTaskPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal["pending", "opened", "done", "not_needed", "expired"] | None = None
    url: str | None = Field(default=None, max_length=1200)
    label: str | None = Field(default=None, max_length=120)
    instructions: str | None = Field(default=None, max_length=600)
    due_at: datetime | None = None


# ---------------------------------------------------------------- tele-sales leads
class AvailabilityIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    availability: Literal["available", "busy", "break", "offline"]


class LeadCallIn(BaseModel):
    """What the executive logs at the end of a call."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    disposition: str = Field(max_length=24)
    notes: str | None = Field(default=None, max_length=2000)
    callback_at: datetime | None = None
    duration_seconds: int | None = Field(default=None, ge=0, le=60 * 60 * 4)


class LeadNoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    notes: str = Field(min_length=1, max_length=2000)


class LeadAssignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    staff_id: str | None = Field(default=None, max_length=36)  # None re-runs the engine for this lead


class LeadCreateIn(BaseModel):
    """Raising a lead by hand — a customer who rang in, or one a manager wants called."""

    model_config = ConfigDict(extra="forbid")

    application_id: str = Field(max_length=36)
    priority: Literal["hot", "warm", "cold"] = "warm"
    notes: str | None = Field(default=None, max_length=2000)
