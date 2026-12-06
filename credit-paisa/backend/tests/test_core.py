from types import SimpleNamespace

import pytest

from app.i18n import LANGUAGES, T, format_inr
from app.services import eligibility, emi, journey, nlu


def test_emi_and_apr():
    m = emi.emi(100000, 12, 12)
    assert round(m) == 8885
    assert emi.max_principal_for_emi(m, 12, 12) == pytest.approx(100000, rel=1e-6)
    s = emi.summary(100000, 12, 12, fee=2360)
    assert s["apr"] > 12  # fees push the annual cost above the nominal rate
    assert emi.processing_fee(100000, 2) == 2360  # 2% + 18% GST


def test_format_inr():
    assert format_inr(250000) == "₹2,50,000"
    assert format_inr(12345678) == "₹1,23,45,678"
    assert format_inr(999) == "₹999"


@pytest.mark.parametrize("text,expected", [
    ("2 lakh", 200000), ("dedh lakh", 150000), ("डेढ़ लाख", 150000), ("ढाई लाख", 250000),
    ("50 हज़ार", 50000), ("पचास हजार", 50000), ("1,50,000", 150000), ("50k", 50000),
    ("sawa lakh", 125000), ("२ लाख", 200000), ("2 lakh 50 hazaar", 250000), ("ek lakh", 100000),
])
def test_amount_parsing(text, expected):
    assert nlu.extract_amount(text) == expected


def test_field_parsing():
    assert nlu.parse_field("loan_purpose", "दुकान का माल लेना है") == "business"
    assert nlu.parse_field("loan_purpose", "kheti ke liye") == "agriculture"
    assert nlu.parse_field("employment_type", "Swiggy में डिलीवरी करता हूँ") == "gig_worker"
    assert nlu.parse_field("tenure_months", "2 saal") == 24
    assert nlu.parse_field("age", "मेरी उम्र 35 साल है") == 35
    assert nlu.parse_field("pincode", "4 5 2 0 0 1") == "452001"
    assert nlu.parse_field("full_name", "मेरा नाम रमेश कुमार है") == "रमेश कुमार"
    assert nlu.parse_field("full_name", "my name is Sunita Devi") == "Sunita Devi"
    assert nlu.parse_field("existing_emi", "नहीं") == 0
    assert nlu.parse_field("credit_score_range", "pata nahi") == "unknown"
    assert nlu.parse_field("credit_score_range", "720") == "700_749"
    assert nlu.parse_field("monthly_income", "saal ka 6 lakh") == 50000
    assert nlu.extract_yes_no("हाँ जी") is True
    assert nlu.extract_yes_no("nahi") is False


def test_opportunistic_extraction():
    found = nlu.opportunistic_extract("mujhe dukaan ke liye 2 lakh ka loan chahiye", skip=set())
    assert found["loan_purpose"] == "business" and found["loan_amount"] == 200000


def test_journey_validation_and_pan_masking():
    data, changed, errors = journey.apply_updates({}, {"age": 15, "pincode": "012345", "pan": "abcde1234f",
                                                       "loan_amount": "75,000"})
    assert {e.key for e in errors} == {"age", "pincode"}
    assert data["loan_amount"] == 75000
    assert "pan" not in data and data["pan_masked"] == "XXXXX1234F" and "pan_hash" in data
    assert "pan_hash" not in journey.public_view(data)
    # business_type becomes required only for business owners
    d2, _, _ = journey.apply_updates({}, {"employment_type": "business_owner"})
    assert "business_type" in journey.missing_required(d2)
    d3, _, _ = journey.apply_updates(d2, {"employment_type": "salaried", "business_type": None})
    assert "business_type" not in journey.missing_required(d3)


def lender(**kw):
    base = dict(id="L1", products=["business"], criteria={}, min_amount=10000, max_amount=500000, min_tenure_months=3,
                max_tenure_months=36, interest_min=14, interest_max=24, processing_fee_pct=2, processing_fee_min=0,
                daily_lead_cap=None)
    base.update(kw)
    return SimpleNamespace(**base)


def test_eligibility_offer_and_reasons():
    data = {"loan_purpose": "business", "loan_amount": 200000, "monthly_income": 40000, "existing_emi": 0,
            "employment_type": "business_owner", "credit_score_range": "unknown", "pincode": "452001", "age": 35}
    ok = eligibility.evaluate(lender(), data)
    assert ok.eligible and ok.amount == 200000 and ok.emi <= 20000 and ok.apr >= ok.interest_rate
    capped = eligibility.evaluate(lender(), {**data, "monthly_income": 12000})
    assert capped.eligible and capped.amount < 200000  # affordable amount is reduced, not rejected
    no = eligibility.evaluate(lender(criteria={"min_credit_band": "700_749", "allow_new_to_credit": False,
                                               "states": ["Kerala"]}), data)
    assert not no.eligible
    codes = {r["code"] for r in no.reasons}
    assert {"new_to_credit_not_allowed", "location_not_serviceable"} <= codes


def test_ranking_ignores_payout():
    a = eligibility.MatchResult("a", True, apr=18.0, amount=100000)
    b = eligibility.MatchResult("b", True, apr=16.0, amount=90000)
    c = eligibility.MatchResult("c", False)
    assert [r.lender_id for r in eligibility.rank([a, c, b])] == ["b", "a", "c"]


def test_every_template_has_all_languages():
    for key, entry in T.items():
        missing = set(LANGUAGES) - set(entry)
        assert not missing or key in ("ack", "ack_simple", "invalid", "thanks"), (key, missing)
