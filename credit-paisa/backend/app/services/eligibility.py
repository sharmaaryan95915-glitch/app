"""Criteria-based lender matching.

Every active lender is evaluated against the applicant. Eligible lenders get an
indicative offer (amount, tenure, estimated rate, EMI, fee, APR); the others get
reason codes so the app can show "why not" and the admin can tune criteria.

Supported `Lender.criteria` keys (all optional):
    min_age, max_age                int
    min_monthly_income              int (Rs per month)
    employment_types                list[str]   allowed work types
    min_work_years                  float
    min_credit_band                 "750_plus" | "700_749" | "650_699" | "below_650"
    allow_new_to_credit             bool  (credit band "unknown" accepted; default True)
    allow_defaults                  bool  (default False)
    states                          list[str]   serviceable states (empty = all India)
    excluded_pincode_prefixes       list[str]
    city_tiers                      list[int]   e.g. [2, 3]
    requires_gst, requires_udyam    bool
    min_land_acres                  float (farm loans)
    min_annual_turnover             int
    genders                         list[str]   e.g. women-only programmes
    requires_bank_account           bool  (default True)
    max_foir                        float (share of income that can go to EMIs, default 0.5)

Ranking is never influenced by `payout_per_lead` (RBI Digital Lending Directions:
offers must be shown in an unbiased manner).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from . import emi as loan_math
from .pincode import lookup as pincode_lookup

BAND_ORDER = {"below_650": 0, "650_699": 1, "700_749": 2, "750_plus": 3}
BAND_RISK = {"750_plus": 0.0, "700_749": 0.25, "650_699": 0.5, "below_650": 0.8, "unknown": 0.6}

REASON_TEXT = {
    "product_not_offered": "Does not offer loans for this purpose",
    "age_below_min": "Minimum age {min_age} years",
    "age_above_max": "Maximum age {max_age} years",
    "income_below_min": "Minimum monthly income Rs {min_monthly_income:,}",
    "employment_not_supported": "Does not lend to this type of work",
    "work_years_below_min": "Needs at least {min_work_years:g} years in current work",
    "credit_band_below_min": "Needs a better credit score",
    "new_to_credit_not_allowed": "Needs an existing credit history",
    "defaults_not_allowed": "Past loan defaults not accepted",
    "location_not_serviceable": "Not serviceable in your area yet",
    "gst_required": "GST registration required",
    "udyam_required": "Udyam (MSME) registration required",
    "land_below_min": "Needs at least {min_land_acres:g} acres of land",
    "turnover_below_min": "Minimum annual turnover Rs {min_annual_turnover:,}",
    "gender_programme": "Special programme for selected applicants only",
    "bank_account_required": "A bank account is required",
    "emi_capacity_exceeded": "Existing EMIs are too high for this income",
    "amount_below_lender_min": "Minimum loan is Rs {min_amount:,}",
    "income_too_low_for_min_amount": "Income supports less than the minimum loan of Rs {min_amount:,}",
    "lender_capacity_full": "Not accepting new applications today",
}


@dataclass
class MatchResult:
    lender_id: str
    eligible: bool
    reasons: list[dict[str, Any]] = field(default_factory=list)
    matched: list[str] = field(default_factory=list)
    amount: int | None = None
    max_amount: int | None = None
    tenure_months: int | None = None
    interest_rate: float | None = None
    interest_min: float | None = None
    interest_max: float | None = None
    apr: float | None = None
    emi: int | None = None
    processing_fee: int | None = None
    total_interest: int | None = None
    total_payable: int | None = None


def reason_text(code: str, params: dict[str, Any]) -> str:
    template = REASON_TEXT.get(code, code)
    try:
        return template.format(**params)
    except (KeyError, ValueError):
        return template


def estimate_rate(lender: Any, data: dict[str, Any]) -> float:
    lo, hi = float(lender.interest_min), float(lender.interest_max)
    spread = max(0.0, hi - lo)
    risk = BAND_RISK.get(data.get("credit_score_range") or "unknown", 0.6)
    income = data.get("monthly_income") or 0
    if income >= 75_000:
        risk -= 0.15
    elif income >= 40_000:
        risk -= 0.08
    if (data.get("work_years") or 0) >= 3:
        risk -= 0.05
    if data.get("existing_emi") and income and data["existing_emi"] / income > 0.3:
        risk += 0.1
    risk = min(1.0, max(0.0, risk))
    rate = lo + spread * risk
    return round(rate * 4) / 4  # nearest 0.25%


def default_tenure(amount: int) -> int:
    """Tenure used when the customer did not choose one: small loans short, bigger loans longer."""
    if amount <= 50_000:
        return 12
    if amount <= 200_000:
        return 24
    return 36


def _fail(res: MatchResult, code: str, **params: Any) -> None:
    res.eligible = False
    res.reasons.append({"code": code, "params": params, "text": reason_text(code, params)})


def evaluate(lender: Any, data: dict[str, Any], *, leads_today: int = 0) -> MatchResult:
    c: dict[str, Any] = lender.criteria or {}
    res = MatchResult(lender_id=lender.id, eligible=True,
                      interest_min=lender.interest_min, interest_max=lender.interest_max)

    purpose = data.get("loan_purpose")
    if lender.products and purpose not in lender.products:
        _fail(res, "product_not_offered")

    age = data.get("age")
    if age is not None:
        if c.get("min_age") and age < c["min_age"]:
            _fail(res, "age_below_min", min_age=c["min_age"])
        elif c.get("max_age") and age > c["max_age"]:
            _fail(res, "age_above_max", max_age=c["max_age"])
        else:
            res.matched.append("age")

    income = int(data.get("monthly_income") or 0)
    if c.get("min_monthly_income") and income < c["min_monthly_income"]:
        _fail(res, "income_below_min", min_monthly_income=int(c["min_monthly_income"]))
    elif c.get("min_monthly_income"):
        res.matched.append("income")

    emp = data.get("employment_type")
    if c.get("employment_types") and emp not in c["employment_types"]:
        _fail(res, "employment_not_supported")
    elif emp:
        res.matched.append("employment")

    if c.get("min_work_years") and (data.get("work_years") or 0) < c["min_work_years"]:
        _fail(res, "work_years_below_min", min_work_years=float(c["min_work_years"]))

    band = data.get("credit_score_range") or "unknown"
    if band == "unknown":
        if c.get("allow_new_to_credit") is False:
            _fail(res, "new_to_credit_not_allowed")
    elif c.get("min_credit_band") and BAND_ORDER.get(band, 0) < BAND_ORDER.get(c["min_credit_band"], 0):
        _fail(res, "credit_band_below_min")
    else:
        res.matched.append("credit")

    if data.get("has_defaults") and not c.get("allow_defaults", False):
        _fail(res, "defaults_not_allowed")

    loc = pincode_lookup(data.get("pincode"))
    pincode = data.get("pincode") or ""
    if c.get("states") and loc["state"] not in c["states"]:
        _fail(res, "location_not_serviceable")
    elif c.get("city_tiers") and loc["tier"] not in c["city_tiers"]:
        _fail(res, "location_not_serviceable")
    elif any(pincode.startswith(p) for p in c.get("excluded_pincode_prefixes", [])):
        _fail(res, "location_not_serviceable")
    else:
        res.matched.append("location")

    if c.get("requires_gst") and not data.get("gst_registered"):
        _fail(res, "gst_required")
    if c.get("requires_udyam") and not data.get("udyam_registered"):
        _fail(res, "udyam_required")
    if c.get("min_land_acres") and (data.get("land_acres") or 0) < c["min_land_acres"]:
        _fail(res, "land_below_min", min_land_acres=float(c["min_land_acres"]))
    if c.get("min_annual_turnover") and (data.get("annual_turnover") or 0) < c["min_annual_turnover"]:
        _fail(res, "turnover_below_min", min_annual_turnover=int(c["min_annual_turnover"]))
    if c.get("genders") and data.get("gender") not in c["genders"]:
        _fail(res, "gender_programme")
    if c.get("requires_bank_account", True) and data.get("has_bank_account") is False:
        _fail(res, "bank_account_required")
    if lender.daily_lead_cap and leads_today >= lender.daily_lead_cap:
        _fail(res, "lender_capacity_full")

    requested = int(data.get("loan_amount") or 0)
    if requested and requested < lender.min_amount:
        _fail(res, "amount_below_lender_min", min_amount=int(lender.min_amount))

    if not res.eligible:
        return res

    # ---- indicative offer ------------------------------------------------
    rate = estimate_rate(lender, data)
    foir = float(c.get("max_foir", 0.5))
    capacity = income * foir - float(data.get("existing_emi") or 0)
    if capacity <= 0:
        _fail(res, "emi_capacity_exceeded")
        return res

    preferred = int(data.get("tenure_months") or default_tenure(requested or lender.max_amount))
    t_min, t_max = int(lender.min_tenure_months), int(lender.max_tenure_months)
    preferred = min(max(preferred, t_min), t_max)
    target = min(requested or lender.max_amount, lender.max_amount)

    tenure, amount = None, None
    candidates = sorted({preferred, *range(preferred, t_max + 1, 6), t_max})
    for t in candidates:
        if loan_math.emi(target, rate, t) <= capacity:
            tenure, amount = t, target
            break
    if amount is None:
        tenure = t_max
        affordable = loan_math.max_principal_for_emi(capacity, rate, t_max)
        amount = int(math.floor(min(target, affordable) / 1000) * 1000)
    if amount < lender.min_amount:
        _fail(res, "income_too_low_for_min_amount", min_amount=int(lender.min_amount))
        return res

    max_affordable = loan_math.max_principal_for_emi(capacity, rate, t_max)
    fee = loan_math.processing_fee(amount, lender.processing_fee_pct, lender.processing_fee_min)
    s = loan_math.summary(amount, rate, tenure, fee)
    res.amount = int(amount)
    res.max_amount = int(min(lender.max_amount, math.floor(max_affordable / 1000) * 1000))
    res.tenure_months = tenure
    res.interest_rate = rate
    res.emi = int(s["emi"])
    res.processing_fee = fee
    res.total_interest = int(s["total_interest"])
    res.total_payable = int(s["total_payable"])
    res.apr = float(s["apr"])
    return res


SORTS = {
    "apr": lambda o: (o.apr if o.apr is not None else 999, -(o.amount or 0)),
    "emi": lambda o: (o.emi or 10**12, o.apr or 999),
    "amount": lambda o: (-(o.amount or 0), o.apr or 999),
}


def rank(results: list[MatchResult], sort: str = "apr") -> list[MatchResult]:
    key = SORTS.get(sort, SORTS["apr"])
    eligible = sorted([r for r in results if r.eligible], key=key)
    others = [r for r in results if not r.eligible]
    return eligible + others
