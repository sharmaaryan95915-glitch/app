"""Loan maths: EMI, affordable principal and APR (annualised cost incl. fees)."""

from __future__ import annotations

GST_ON_FEES = 0.18


def emi(principal: float, annual_rate_pct: float, months: int) -> float:
    if months <= 0:
        raise ValueError("months must be positive")
    r = annual_rate_pct / 12 / 100
    if r == 0:
        return principal / months
    f = (1 + r) ** months
    return principal * r * f / (f - 1)


def max_principal_for_emi(monthly_emi: float, annual_rate_pct: float, months: int) -> float:
    if monthly_emi <= 0 or months <= 0:
        return 0.0
    r = annual_rate_pct / 12 / 100
    if r == 0:
        return monthly_emi * months
    f = (1 + r) ** months
    return monthly_emi * (f - 1) / (r * f)


def apr(principal: float, upfront_charges: float, monthly_emi: float, months: int) -> float:
    """APR in % p.a.: the rate at which the EMIs discount back to the net amount received.

    Mirrors the RBI Key Fact Statement method: net disbursal = principal - fees.
    """
    net = principal - upfront_charges
    if net <= 0 or monthly_emi <= 0:
        return 0.0
    lo, hi = 0.0, 1.0  # monthly rate bounds
    for _ in range(100):
        mid = (lo + hi) / 2
        pv = monthly_emi * months if mid == 0 else monthly_emi * (1 - (1 + mid) ** -months) / mid
        if pv > net:
            lo = mid
        else:
            hi = mid
    return round(((lo + hi) / 2) * 12 * 100, 2)


def processing_fee(amount: int, fee_pct: float, fee_min: int = 0) -> int:
    """Processing fee including 18% GST, rounded to the rupee."""
    base = max(fee_min, amount * fee_pct / 100)
    return int(round(base * (1 + GST_ON_FEES)))


def summary(amount: int, annual_rate_pct: float, months: int, fee: int = 0) -> dict[str, float | int]:
    m = emi(amount, annual_rate_pct, months)
    total = m * months
    return {
        "emi": int(round(m)),
        "total_interest": int(round(total - amount)),
        "total_payable": int(round(total + fee)),
        "apr": apr(amount, fee, m, months),
    }
