"""The loan origination journey: steps, fields, validation and progress.

The mobile app (lib/journey.ts) mirrors this definition; keep the two in sync.
Both the form screens and the voice / chat agent write through `apply_updates`,
so every channel is validated the same way.
"""

from __future__ import annotations

import hashlib
import hmac
import re
from dataclasses import dataclass, field
from typing import Any

from ..config import settings

STEPS: list[str] = ["loan", "personal", "work", "credit", "review"]
STEP_TITLES = {
    "loan": "Loan need",
    "personal": "About you",
    "work": "Work & income",
    "credit": "Credit profile",
    "review": "Review & consent",
    "offers": "Offers",
}

LOAN_PURPOSES = [
    "business",  # dukaan / working capital / stock / expansion
    "agriculture",  # kheti, seeds, equipment, dairy
    "personal",  # emergency / personal need
    "medical",
    "education",
    "home_improvement",
    "vehicle",  # two-wheeler / small commercial vehicle
    "wedding",
]
EMPLOYMENT_TYPES = [
    "salaried",
    "business_owner",  # shop / small business / trader
    "msme",  # registered MSME / manufacturer (Udyam / GST)
    "farmer",
    "gig_worker",  # delivery, driver, cab
    "professional",  # doctor, CA, tutor, consultant
    "other",  # student / homemaker / retired
]
BUSINESS_TYPES = [
    "kirana_retail",
    "trading_wholesale",
    "manufacturing",
    "services",
    "food_restaurant",
    "transport",
    "agri_business",
    "other",
]
CREDIT_BANDS = ["750_plus", "700_749", "650_699", "below_650", "unknown"]
INCOME_MODES = ["bank", "upi", "cash", "mixed"]
GENDERS = ["male", "female", "other"]

BUSINESS_EMPLOYMENT = {"business_owner", "msme"}
WORK_YEARS_REQUIRED = {"salaried", "business_owner", "msme", "farmer", "gig_worker", "professional"}

PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
PINCODE_RE = re.compile(r"^[1-9][0-9]{5}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")


@dataclass(frozen=True)
class FieldDef:
    key: str
    step: str
    kind: str  # enum | int | float | str | bool | email | pan | pincode
    required: bool = False
    options: list[str] = field(default_factory=list)
    min: float | None = None
    max: float | None = None
    required_when: tuple[str, frozenset[str]] | None = None  # (other_field, values)


FIELDS: dict[str, FieldDef] = {
    f.key: f
    for f in [
        FieldDef("loan_purpose", "loan", "enum", True, LOAN_PURPOSES),
        FieldDef("loan_amount", "loan", "int", True, min=5_000, max=5_000_000),
        FieldDef("tenure_months", "loan", "int", False, min=3, max=84),
        FieldDef("full_name", "personal", "str", True, min=2, max=80),
        FieldDef("age", "personal", "int", True, min=18, max=75),
        FieldDef("gender", "personal", "enum", False, GENDERS),
        FieldDef("pincode", "personal", "pincode", True),
        FieldDef("email", "personal", "email", False),
        FieldDef("employment_type", "work", "enum", True, EMPLOYMENT_TYPES),
        FieldDef("monthly_income", "work", "int", True, min=0, max=10_000_000),
        FieldDef(
            "business_type", "work", "enum", False, BUSINESS_TYPES,
            required_when=("employment_type", frozenset(BUSINESS_EMPLOYMENT)),
        ),
        FieldDef(
            "work_years", "work", "float", False, min=0, max=60,
            required_when=("employment_type", frozenset(WORK_YEARS_REQUIRED)),
        ),
        FieldDef(
            "land_acres", "work", "float", False, min=0, max=1000,
            required_when=("employment_type", frozenset({"farmer"})),
        ),
        FieldDef("annual_turnover", "work", "int", False, min=0, max=10_000_000_000),
        FieldDef("gst_registered", "work", "bool", False),
        FieldDef("udyam_registered", "work", "bool", False),
        FieldDef("income_mode", "work", "enum", False, INCOME_MODES),
        FieldDef("existing_emi", "credit", "int", True, min=0, max=10_000_000),
        FieldDef("credit_score_range", "credit", "enum", True, CREDIT_BANDS),
        FieldDef("has_defaults", "credit", "bool", False),
        FieldDef("has_bank_account", "credit", "bool", False),
        FieldDef("pan", "credit", "pan", False),
    ]
}

# Order the agent asks questions in (required first, then useful optional ones).
ASK_ORDER = [
    "loan_purpose", "loan_amount", "full_name", "age", "pincode", "employment_type",
    "business_type", "work_years", "land_acres", "monthly_income", "existing_emi",
    "credit_score_range", "tenure_months",
]


class FieldError(ValueError):
    def __init__(self, key: str, code: str, message: str):
        super().__init__(message)
        self.key = key
        self.code = code
        self.message = message


def is_required(fd: FieldDef, data: dict[str, Any]) -> bool:
    if fd.required:
        return True
    if fd.required_when:
        other, values = fd.required_when
        return data.get(other) in values
    return False


def _to_number(value: Any) -> float:
    if isinstance(value, bool):
        raise ValueError("bool is not a number")
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        cleaned = value.replace(",", "").replace("₹", "").strip()
        return float(cleaned)
    raise ValueError("not a number")


def mask_pan(pan: str) -> str:
    return f"XXXXX{pan[5:9]}{pan[9]}"


def pan_hash(pan: str) -> str:
    return hmac.new(settings.jwt_secret.encode(), pan.encode(), hashlib.sha256).hexdigest()


def normalize_field(key: str, value: Any) -> Any:
    """Validate one field and return the normalised value, or raise FieldError."""
    fd = FIELDS.get(key)
    if fd is None:
        raise FieldError(key, "unknown_field", f"Unknown field '{key}'")
    if value is None or value == "":
        return None
    try:
        if fd.kind == "enum":
            v = str(value).strip().lower()
            if v not in fd.options:
                raise FieldError(key, "invalid_option", f"'{value}' is not a valid option")
            return v
        if fd.kind in ("int", "float"):
            num = _to_number(value)
            if fd.min is not None and num < fd.min:
                raise FieldError(key, "too_small", f"Minimum is {fd.min:g}")
            if fd.max is not None and num > fd.max:
                raise FieldError(key, "too_large", f"Maximum is {fd.max:g}")
            return int(round(num)) if fd.kind == "int" else round(num, 1)
        if fd.kind == "bool":
            if isinstance(value, bool):
                return value
            v = str(value).strip().lower()
            if v in ("true", "yes", "1", "y"):
                return True
            if v in ("false", "no", "0", "n"):
                return False
            raise FieldError(key, "invalid_bool", "Expected yes or no")
        if fd.kind == "str":
            v = re.sub(r"\s+", " ", str(value)).strip()
            if fd.min is not None and len(v) < fd.min:
                raise FieldError(key, "too_short", "Too short")
            if fd.max is not None and len(v) > fd.max:
                raise FieldError(key, "too_long", "Too long")
            if key == "full_name":
                if re.search(r"\d", v):
                    raise FieldError(key, "invalid_name", "Name cannot contain numbers")
                v = " ".join(w[:1].upper() + w[1:] if w.isascii() else w for w in v.split(" "))
            return v
        if fd.kind == "email":
            v = str(value).strip().lower()
            if not EMAIL_RE.match(v):
                raise FieldError(key, "invalid_email", "Invalid email address")
            return v
        if fd.kind == "pincode":
            v = re.sub(r"\D", "", str(value))
            if not PINCODE_RE.match(v):
                raise FieldError(key, "invalid_pincode", "Pincode must be 6 digits")
            return v
        if fd.kind == "pan":
            v = re.sub(r"\s", "", str(value)).upper()
            if not PAN_RE.match(v):
                raise FieldError(key, "invalid_pan", "PAN format is ABCDE1234F")
            return v
    except FieldError:
        raise
    except (ValueError, TypeError):
        raise FieldError(key, "invalid_value", f"Invalid value for {key}") from None
    return value


def apply_updates(data: dict[str, Any], updates: dict[str, Any]) -> tuple[dict[str, Any], list[str], list[FieldError]]:
    """Return (new_data, changed_keys, errors). Invalid fields are skipped, valid ones kept."""
    new = dict(data)
    changed: list[str] = []
    errors: list[FieldError] = []
    for key, raw in updates.items():
        try:
            value = normalize_field(key, raw)
        except FieldError as e:
            errors.append(e)
            continue
        if key == "pan" and value:
            new["pan_masked"] = mask_pan(value)
            new["pan_hash"] = pan_hash(value)
            new.pop("pan", None)
            changed.append("pan")
            continue
        if value is None:
            if key in new:
                new.pop(key)
                changed.append(key)
            continue
        if new.get(key) != value:
            new[key] = value
            changed.append(key)
    # Business-only fields make no sense for other work types: drop stale values.
    if "employment_type" in changed:
        emp = new.get("employment_type")
        if emp not in BUSINESS_EMPLOYMENT:
            new.pop("business_type", None)
        if emp != "farmer":
            new.pop("land_acres", None)
    return new, changed, errors


def missing_required(data: dict[str, Any]) -> list[str]:
    out = []
    for key in ASK_ORDER + [k for k in FIELDS if k not in ASK_ORDER]:
        fd = FIELDS[key]
        if is_required(fd, data) and data.get(key) in (None, ""):
            out.append(key)
    return out


def next_field_to_ask(data: dict[str, Any], include_optional: bool = False) -> str | None:
    for key in ASK_ORDER:
        fd = FIELDS[key]
        if data.get(key) not in (None, ""):
            continue
        if is_required(fd, data) or (include_optional and key == "tenure_months"):
            return key
    return None


def compute_progress(data: dict[str, Any], status: str) -> tuple[str, int]:
    """Return (current_step, progress_pct) for an application's data."""
    if status in ("offers_ready", "no_offers", "redirected", "applied", "approved", "disbursed", "rejected"):
        return "offers", 100
    required = [k for k, fd in FIELDS.items() if is_required(fd, data)]
    filled = [k for k in required if data.get(k) not in (None, "")]
    pct = int(round(90 * len(filled) / max(1, len(required))))
    for step in STEPS[:-1]:
        if any(FIELDS[k].step == step for k in required if k not in filled):
            return step, pct
    return "review", max(pct, 90)


def is_complete(data: dict[str, Any]) -> bool:
    return not missing_required(data)


def public_view(data: dict[str, Any]) -> dict[str, Any]:
    """Application data safe to return to clients (PAN hash removed)."""
    return {k: v for k, v in data.items() if k != "pan_hash"}
