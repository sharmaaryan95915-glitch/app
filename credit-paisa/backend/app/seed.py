"""Demo data so the admin dashboard and the app have something to show.

Everything here is fictional: lender names end in "(Demo)" and use example.com
links, phone numbers start with 5 (not a valid Indian mobile prefix), emails
use example.com. Replace the demo lenders with your real partners and their
UTM links in Admin > Lenders (form or CSV import).
"""

from __future__ import annotations

import logging
import random
import zlib
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .db import utcnow
from .i18n import format_inr, t
from .models import (
    AnalyticsEvent,
    AppInstall,
    Application,
    ApplicationEvent,
    AuditLog,
    Conversation,
    Customer,
    Lender,
    LenderClick,
    LenderTask,
    Message,
    Notification,
    StaffUser,
    Ticket,
    TicketMessage,
    new_id,
)
from .security import hash_password
from .services import leads as lead_engine
from .services.common import new_application_ref, new_resume_token, new_ticket_ref
from .services.journey import apply_updates, compute_progress
from .services.matching import denormalize, generate_offers

log = logging.getLogger("creditpaisa.seed")

DEMO_PASSWORD = "Demo@12345"
EXPIRE_DAYS = 30
# name, email, role, languages they can hold a call in (empty = any)
DEMO_STAFF = [
    ("Aarti Sharma (Demo)", "admin@creditpaisa.example", "super_admin", []),
    ("Rohit Verma (Demo)", "ops@creditpaisa.example", "ops_manager", []),
    ("Neha Gupta (Demo)", "lenders@creditpaisa.example", "lender_manager", []),
    ("Imran Khan (Demo)", "support@creditpaisa.example", "support_agent", []),
    ("Priya Nair (Demo)", "support2@creditpaisa.example", "support_agent", []),
    ("Vikas Rao (Demo)", "analyst@creditpaisa.example", "analyst", []),
    # The in-house tele-sales desk.
    ("Kavita Yadav (Demo)", "tele1@creditpaisa.example", "telecaller", ["hi", "en"]),
    ("Suresh Patil (Demo)", "tele2@creditpaisa.example", "telecaller", ["mr", "hi", "en"]),
    ("Lakshmi Iyer (Demo)", "tele3@creditpaisa.example", "telecaller", ["ta", "te", "en"]),
    ("Arjun Das (Demo)", "tele4@creditpaisa.example", "telecaller", ["bn", "or", "hi"]),
]


def demo_lender(name: str, slug: str, **kw: Any) -> dict[str, Any]:
    return {
        "name": name, "slug": slug,
        "utm_url": f"https://example.com/apply/{slug}?utm_source=creditpaisa&utm_medium=app&click_id={{click_id}}",
        "kfs_url": f"https://example.com/kfs/{slug}.pdf",
        "rbi_reg_no": f"DEMO-{zlib.crc32(slug.encode()) % 9000 + 1000}",
        "grievance_name": "Grievance Officer (Demo)", "grievance_email": f"grievance@{slug}.example",
        "grievance_phone": "1800-000-0000", "penal_charges": "2% per month on overdue EMI (demo)",
        "notes": "Demo lender - replace with a real partner and its UTM link.", **kw,
    }


DEMO_LENDERS = [
    demo_lender("Bharat Udyam Finance (Demo)", "bharat-udyam-finance", lender_type="NBFC", brand_color="#1A3A85",
                products=["business"], min_amount=50_000, max_amount=1_000_000, min_tenure_months=12,
                max_tenure_months=36, interest_min=16, interest_max=26, processing_fee_pct=2,
                documents=["PAN", "Aadhaar", "6 months bank statement", "Shop photo"], disbursal_time="2-3 days",
                criteria={"min_age": 23, "max_age": 60, "min_monthly_income": 15_000,
                          "employment_types": ["business_owner", "msme"], "min_work_years": 1,
                          "min_credit_band": "650_699"}, payout_per_lead=120),
    demo_lender("Kisan Mitra Agri Loans (Demo)", "kisan-mitra-agri", lender_type="NBFC", brand_color="#2E7D32",
                products=["agriculture"], min_amount=25_000, max_amount=300_000, min_tenure_months=6,
                max_tenure_months=24, interest_min=14, interest_max=24, processing_fee_pct=1.5,
                documents=["Aadhaar", "Land record (Khatauni / 7-12)", "Bank passbook"], disbursal_time="3-5 days",
                criteria={"min_age": 21, "max_age": 65, "employment_types": ["farmer"], "min_land_acres": 0.5,
                          "min_monthly_income": 6_000, "city_tiers": [2, 3]}, payout_per_lead=90),
    demo_lender("Gramin Vikas Small Finance Bank (Demo)", "gramin-vikas-sfb", lender_type="SFB", brand_color="#6A1B9A",
                products=["business", "agriculture", "personal", "home_improvement"], min_amount=10_000,
                max_amount=500_000, min_tenure_months=6, max_tenure_months=36, interest_min=13, interest_max=22,
                processing_fee_pct=1, documents=["Aadhaar", "PAN", "Bank statement"], disbursal_time="2-4 days",
                criteria={"min_age": 21, "max_age": 60, "min_monthly_income": 10_000, "city_tiers": [2, 3]},
                payout_per_lead=70),
    demo_lender("Nari Shakti Credit (Demo)", "nari-shakti-credit", lender_type="NBFC", brand_color="#C2185B",
                products=["business", "education", "home_improvement"], min_amount=10_000, max_amount=200_000,
                min_tenure_months=6, max_tenure_months=24, interest_min=18, interest_max=26, processing_fee_pct=1,
                documents=["Aadhaar", "PAN", "Bank passbook"], disbursal_time="48 hours",
                criteria={"min_age": 21, "max_age": 58, "genders": ["female"], "min_monthly_income": 8_000},
                payout_per_lead=80),
    demo_lender("Saral Personal Loans (Demo)", "saral-personal-loans", lender_type="Fintech NBFC", brand_color="#00838F",
                products=["personal", "medical", "wedding", "education"], min_amount=10_000, max_amount=300_000,
                min_tenure_months=3, max_tenure_months=24, interest_min=18, interest_max=32, processing_fee_pct=2.5,
                documents=["PAN", "Aadhaar", "Salary slip or bank statement"], disbursal_time="Same day",
                criteria={"min_age": 21, "max_age": 55, "min_monthly_income": 15_000,
                          "employment_types": ["salaried", "professional", "gig_worker"],
                          "min_credit_band": "650_699"}, payout_per_lead=150),
    demo_lender("GigShakti Finance (Demo)", "gigshakti-finance", lender_type="Fintech NBFC", brand_color="#EF6C00",
                products=["personal", "vehicle", "medical"], min_amount=5_000, max_amount=100_000,
                min_tenure_months=3, max_tenure_months=12, interest_min=20, interest_max=34, processing_fee_pct=3,
                documents=["Aadhaar", "PAN", "Platform earnings screenshot"], disbursal_time="Same day",
                criteria={"min_age": 20, "max_age": 50, "min_monthly_income": 12_000,
                          "employment_types": ["gig_worker"], "min_work_years": 0.5}, payout_per_lead=60),
    demo_lender("Udyam MSME Capital Bank (Demo)", "udyam-msme-capital", lender_type="Bank", brand_color="#0D47A1",
                products=["business"], min_amount=100_000, max_amount=2_500_000, min_tenure_months=12,
                max_tenure_months=60, interest_min=11, interest_max=18, processing_fee_pct=1,
                documents=["Udyam certificate", "GST returns", "ITR 2 years", "12 months bank statement"],
                disbursal_time="5-7 days",
                criteria={"min_age": 25, "max_age": 65, "employment_types": ["msme", "business_owner"],
                          "requires_udyam": True, "min_credit_band": "700_749", "min_monthly_income": 50_000,
                          "min_work_years": 2, "allow_new_to_credit": False}, payout_per_lead=400),
    demo_lender("Vidya Dhan Education Loans (Demo)", "vidya-dhan", lender_type="NBFC", brand_color="#4527A0",
                products=["education"], min_amount=25_000, max_amount=500_000, min_tenure_months=6,
                max_tenure_months=48, interest_min=11, interest_max=16, processing_fee_pct=1,
                documents=["Admission letter", "Fee structure", "Parent PAN"], disbursal_time="3-5 days",
                criteria={"min_age": 18, "max_age": 60, "min_monthly_income": 12_000}, payout_per_lead=100),
    demo_lender("Swasthya Health Credit (Demo)", "swasthya-health-credit", lender_type="Fintech NBFC",
                brand_color="#AD1457", products=["medical"], min_amount=10_000, max_amount=300_000,
                min_tenure_months=3, max_tenure_months=24, interest_min=14, interest_max=24, processing_fee_pct=1.5,
                documents=["Hospital estimate", "Aadhaar", "PAN"], disbursal_time="24 hours",
                criteria={"min_age": 21, "max_age": 65, "min_monthly_income": 10_000}, payout_per_lead=90),
    demo_lender("Vahan Two-Wheeler Finance (Demo)", "vahan-two-wheeler", lender_type="NBFC", brand_color="#37474F",
                products=["vehicle"], min_amount=20_000, max_amount=150_000, min_tenure_months=12,
                max_tenure_months=36, interest_min=12, interest_max=20, processing_fee_pct=1.5,
                documents=["Aadhaar", "PAN", "Dealer quotation"], disbursal_time="24-48 hours",
                criteria={"min_age": 21, "max_age": 60, "min_monthly_income": 12_000}, payout_per_lead=110),
    demo_lender("Pragati Home Improvement Loans (Demo)", "pragati-home", lender_type="NBFC", brand_color="#5D4037",
                products=["home_improvement"], min_amount=50_000, max_amount=1_000_000, min_tenure_months=12,
                max_tenure_months=84, interest_min=11, interest_max=15, processing_fee_pct=1,
                documents=["Property papers", "Aadhaar", "PAN", "Income proof"], disbursal_time="5-7 days",
                criteria={"min_age": 25, "max_age": 60, "min_monthly_income": 20_000, "min_credit_band": "700_749"},
                payout_per_lead=200),
    demo_lender("Dukaan Plus Working Capital (Demo)", "dukaan-plus", lender_type="Fintech NBFC", brand_color="#F57C00",
                products=["business"], min_amount=10_000, max_amount=500_000, min_tenure_months=3,
                max_tenure_months=18, interest_min=20, interest_max=30, processing_fee_pct=2,
                documents=["Aadhaar", "PAN", "UPI / QR collections"], disbursal_time="Same day",
                criteria={"min_age": 21, "max_age": 60, "employment_types": ["business_owner"],
                          "min_monthly_income": 10_000}, payout_per_lead=100),
]

FIRST = ["Ramesh", "Sunita", "Mohd. Arif", "Lakshmi", "Suresh", "Kavita", "Rajendra", "Pooja", "Abdul", "Meena",
         "Gurpreet", "Anil", "Savitri", "Manoj", "Farida", "Deepak", "Shanthi", "Prakash", "Rekha", "Sanjay",
         "Babita", "Harish", "Nasreen", "Vijay", "Geeta", "Murugan", "Asha", "Dinesh", "Kiran", "Yusuf"]
LAST = ["Kumar", "Devi", "Patel", "Yadav", "Singh", "Sharma", "Reddy", "Das", "Khan", "Jadhav", "Naidu", "Gowda",
        "Mishra", "Pillai", "Bhai", "Mehta", "Rathore", "Kaur", "Sahu", "Ansari"]
PINCODES = ["452001", "302001", "226001", "800001", "834001", "492001", "440001", "395003", "641001", "520001",
            "846004", "823001", "854301", "845401", "273001", "221001", "474001", "342001", "313001", "144001",
            "248001", "570001", "580020", "506002", "680001", "734001", "751001", "781001", "413001", "416003",
            "476001", "335001", "263139", "686001", "609001", "387001"]
LANGS = (["hi"] * 45 + ["en"] * 8 + ["mr"] * 8 + ["bn"] * 7 + ["te"] * 6 + ["ta"] * 6 + ["gu"] * 6 + ["kn"] * 4
         + ["pa"] * 4 + ["ml"] * 3 + ["or"] * 3)
SOURCES = ["organic"] * 40 + ["facebook"] * 18 + ["youtube"] * 12 + ["whatsapp_share"] * 14 + ["field_agent"] * 10 \
    + ["referral"] * 6
PROFILES = {
    "business_owner": (30, ["business"] * 8 + ["home_improvement", "medical"], (12_000, 80_000)),
    "msme": (8, ["business"], (45_000, 300_000)),
    "farmer": (14, ["agriculture"] * 6 + ["home_improvement", "education"], (7_000, 40_000)),
    "gig_worker": (14, ["personal", "vehicle", "medical", "personal"], (11_000, 35_000)),
    "salaried": (22, ["personal", "education", "medical", "wedding", "home_improvement", "vehicle"], (12_000, 90_000)),
    "professional": (6, ["business", "personal", "education"], (30_000, 200_000)),
    "other": (6, ["personal", "education", "medical"], (5_000, 20_000)),
}
STEP_ORDER = ["loan", "personal", "work", "credit", "review"]
STEP_FIELDS = {
    "loan": ["loan_purpose", "loan_amount", "tenure_months"],
    "personal": ["full_name", "age", "gender", "pincode"],
    "work": ["employment_type", "business_type", "work_years", "land_acres", "monthly_income", "udyam_registered",
             "gst_registered"],
    "credit": ["existing_emi", "credit_score_range"],
}
USER_SAYS_HI = {
    "loan_purpose": {"business": "दुकान का माल लेना है", "agriculture": "खेती के लिए, बीज और खाद",
                     "personal": "घर की ज़रूरत है", "medical": "माँ का इलाज करवाना है", "education": "बेटी की पढ़ाई की फीस",
                     "home_improvement": "घर की मरम्मत", "vehicle": "नई बाइक लेनी है", "wedding": "बहन की शादी है"},
    "employment_type": {"business_owner": "मेरी किराना दुकान है", "msme": "छोटी फैक्ट्री है, उद्यम रजिस्टर्ड",
                        "farmer": "मैं किसान हूँ", "gig_worker": "Swiggy में डिलीवरी करता हूँ",
                        "salaried": "प्राइवेट कंपनी में नौकरी", "professional": "ट्यूशन पढ़ाती हूँ", "other": "गृहिणी हूँ"},
}


def _amount_for(purpose: str, income: int, rng: random.Random) -> int:
    choices = {
        "business": [50_000, 100_000, 150_000, 200_000, 300_000, 500_000],
        "agriculture": [30_000, 50_000, 75_000, 100_000, 150_000],
        "personal": [15_000, 25_000, 50_000, 75_000, 100_000],
        "medical": [25_000, 50_000, 100_000, 150_000],
        "education": [30_000, 50_000, 100_000, 200_000],
        "home_improvement": [50_000, 100_000, 200_000, 300_000],
        "vehicle": [40_000, 60_000, 80_000, 100_000],
        "wedding": [100_000, 150_000, 200_000, 300_000],
    }[purpose]
    amt = rng.choice(choices)
    if income > 100_000 and purpose == "business":
        amt = rng.choice([500_000, 800_000, 1_200_000, 2_000_000])
    return amt


def _profile(rng: random.Random) -> dict[str, Any]:
    emp = rng.choices(list(PROFILES), weights=[p[0] for p in PROFILES.values()])[0]
    _, purposes, (lo, hi) = PROFILES[emp]
    purpose = rng.choice(purposes)
    income = int(round(rng.randint(lo, hi) / 500) * 500)
    gender = rng.choices(["male", "female"], weights=[68, 32])[0]
    first = rng.choice(FIRST)
    data: dict[str, Any] = {
        "loan_purpose": purpose,
        "loan_amount": _amount_for(purpose, income, rng),
        "full_name": f"{first} {rng.choice(LAST)}",
        "age": rng.randint(21, 58),
        "gender": gender,
        "pincode": rng.choice(PINCODES),
        "employment_type": emp,
        "monthly_income": income,
        "existing_emi": 0 if rng.random() < 0.55 else int(round(rng.randint(1_000, max(1_500, income // 4)) / 100) * 100),
        "credit_score_range": rng.choices(["750_plus", "700_749", "650_699", "below_650", "unknown"],
                                          weights=[18, 22, 18, 10, 32])[0],
    }
    if rng.random() < 0.6:
        data["tenure_months"] = rng.choice([12, 18, 24, 36])
    if emp in ("business_owner", "msme"):
        data["business_type"] = rng.choice(["kirana_retail", "trading_wholesale", "services", "food_restaurant",
                                            "transport"] if emp == "business_owner" else ["manufacturing", "trading_wholesale"])
        data["udyam_registered"] = rng.random() < (0.7 if emp == "msme" else 0.2)
        data["gst_registered"] = rng.random() < (0.7 if emp == "msme" else 0.25)
    if emp != "other":
        data["work_years"] = round(rng.uniform(0.5 if emp == "gig_worker" else 1, 20 if emp != "gig_worker" else 4), 1)
    if emp == "farmer":
        data["land_acres"] = round(rng.uniform(0.4, 8), 1)
    return data


def _partial(data: dict[str, Any], stop_step: str, rng: random.Random) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for step in STEP_ORDER[: STEP_ORDER.index(stop_step)]:
        for k in STEP_FIELDS.get(step, []):
            if k in data:
                out[k] = data[k]
    # some fields of the step they stopped on
    current = [k for k in STEP_FIELDS.get(stop_step, []) if k in data]
    for k in current[: rng.randint(0, max(0, len(current) - 1))]:
        out[k] = data[k]
    return out


async def seed_if_empty(db: AsyncSession) -> bool:
    if (await db.execute(select(func.count()).select_from(StaffUser))).scalar_one():
        return False
    await seed_staff(db)
    if settings.seed_demo_data:
        await seed_lenders(db)
        await db.flush()
        await seed_activity(db)
        await db.flush()
        await seed_leads(db)
    await db.commit()
    log.warning("Seeded demo data. Demo staff login: admin@creditpaisa.example / %s (change it!)", DEMO_PASSWORD)
    return True


async def seed_staff(db: AsyncSession) -> None:
    pw = hash_password(DEMO_PASSWORD)
    for name, email, role, languages in DEMO_STAFF:
        db.add(StaffUser(name=name, email=email, password_hash=pw, role=role, languages=languages,
                         # The demo desk is on shift so the queue has something in it.
                         availability="available" if role == "telecaller" else "offline"))


async def seed_leads(db: AsyncSession) -> None:
    """Run the real engine over the demo drop-offs, so the tele-sales queue has work in it
    and the demo shows the same assignment rules production would apply."""
    rng = random.Random(7)
    now = utcnow()
    rows = (await db.execute(
        select(Application, Customer).join(Customer, Customer.id == Application.customer_id).where(
            Customer.phone.is_not(None), Customer.phone_verified.is_(True),
            Application.status.in_(("draft", "in_progress", "offers_ready", "no_offers")),
            Application.progress_pct >= lead_engine.BANDS[0],
        )
    )).all()
    raised = []
    for app, cust in rows:
        source = "offers_idle" if app.status == "offers_ready" else "dropoff"
        lead = await lead_engine.raise_for_application(db, app, cust, source=source,
                                                       now=app.last_activity_at + timedelta(minutes=45))
        if lead is not None:
            raised.append(lead)
    await db.flush()
    await lead_engine.run_assignment(db, now)
    await db.flush()
    # Give some of them a history, so the board is not a wall of untouched rows.
    staff = {s.id: s for s in (await db.execute(select(StaffUser))).scalars().all()}
    for lead in raised:
        if lead.assigned_staff_id is None or rng.random() > 0.55:
            continue
        agent = staff[lead.assigned_staff_id]
        outcome = rng.choices(
            ["no_answer", "call_back", "interested", "not_interested", "converted", "busy"],
            weights=[26, 18, 18, 14, 14, 10])[0]
        callback = now + timedelta(hours=rng.randint(1, 48)) if outcome == "call_back" else None
        await lead_engine.record_call(
            db, lead, agent, disposition=outcome, callback_at=callback,
            notes=rng.choice(["Will complete tonight after shop closes.", "Asked about the interest rate.",
                              "Wants a bigger amount than he is eligible for.", "Phone with family member.",
                              "Says he already took a loan last month.", None]),
            duration_seconds=rng.randint(20, 320) if outcome not in ("no_answer", "busy") else rng.randint(3, 20),
            now=now - timedelta(hours=rng.randint(1, 20)))


async def seed_lenders(db: AsyncSession) -> None:
    for spec in DEMO_LENDERS:
        db.add(Lender(**spec))


async def seed_activity(db: AsyncSession, n_customers: int = 190, days: int = 30, rng_seed: int = 42) -> None:
    rng = random.Random(rng_seed)
    now = utcnow()
    staff = (await db.execute(select(StaffUser))).scalars().all()
    support = [s for s in staff if s.role in ("support_agent", "ops_manager")]
    lenders = (await db.execute(select(Lender))).scalars().all()
    by_id = {x.id: x for x in lenders}

    def when(day_back: float) -> datetime:
        base = now - timedelta(days=day_back)
        # Activity mostly 9 AM - 10 PM IST (03:30 - 16:30 UTC)
        return base.replace(hour=rng.randint(4, 16), minute=rng.randint(0, 59), second=rng.randint(0, 59))

    # ---- installs (more installs than customers)
    devices: list[AppInstall] = []
    for _ in range(int(n_customers * 2.3)):
        back = rng.random() ** 0.8 * days
        first = when(back)
        if first > now:
            first = now - timedelta(minutes=rng.randint(5, 600))
        src = rng.choice(SOURCES)
        inst = AppInstall(device_id=new_id().replace("-", "")[:24], platform=rng.choices(["android", "ios"], [93, 7])[0],
                          app_version=rng.choices(["1.0.0", "1.0.1", "1.1.0"], [15, 30, 55])[0],
                          os_version=rng.choice(["Android 11", "Android 12", "Android 13", "Android 14", "iOS 17"]),
                          device_model=rng.choice(["Redmi 12", "Samsung A14", "Realme C55", "Vivo Y16", "Moto G54",
                                                   "iPhone 12", "Oppo A78"]),
                          language=rng.choice(LANGS), utm_source=None if src == "organic" else src,
                          utm_medium=None if src == "organic" else rng.choice(["cpc", "social", "referral", "offline"]),
                          utm_campaign=None if src == "organic" else rng.choice(["bharat_launch", "kirana_week",
                                                                                 "kisan_credit", "gig_diwali"]),
                          first_open_at=first, last_open_at=first + timedelta(hours=rng.randint(0, 200)),
                          open_count=rng.randint(1, 14))
        if inst.last_open_at > now:
            inst.last_open_at = now
        db.add(inst)
        devices.append(inst)
    devices.sort(key=lambda d: d.first_open_at)

    # ---- customers + applications
    used_devices = rng.sample(devices, n_customers)
    for i, device in enumerate(used_devices):
        lang = device.language or "hi"
        profile = _profile(rng)
        created = device.first_open_at + timedelta(minutes=rng.randint(1, 90))
        if created > now:
            created = now - timedelta(minutes=rng.randint(1, 30))
        kind = rng.choices(["phone", "email", "guest"], weights=[68, 12, 20])[0]
        phone = f"5{rng.randint(100000000, 999999999)}" if kind == "phone" else None
        first_name = profile["full_name"].split()[0].replace(".", "").lower()
        email = f"{first_name}.{i + 101}@example.com" if kind == "email" or (kind == "phone" and rng.random() < 0.25) else None
        consents = {"whatsapp": {"granted": True, "at": created.isoformat()}} if phone and rng.random() < 0.6 else {}
        cust = Customer(phone=phone, phone_verified=bool(phone), email=email, email_verified=bool(email and kind == "email"),
                        is_guest=kind == "guest", language=lang, device_id=device.device_id, consents=consents,
                        acquisition={"utm_source": device.utm_source} if device.utm_source else {},
                        created_at=created, last_seen_at=created, push_token=None if rng.random() < 0.3 else f"ExponentPushToken[demo{i}]")
        db.add(cust)
        await db.flush()
        device.customer_id = cust.id

        channel = rng.choices(["voice", "form", "chat"], weights=[60, 30, 10])[0]
        # Where did they stop? None = finished the journey
        stop = rng.choices([None, "loan", "personal", "work", "credit", "review"], weights=[52, 13, 11, 9, 8, 7])[0]
        data_in = profile if stop is None or stop == "review" else _partial(profile, stop, rng)
        data, _, _ = apply_updates({}, data_in)
        app = Application(ref_no=await new_application_ref(db), customer_id=cust.id, channel=channel,
                          channels_used=[channel] + (["form"] if channel == "voice" and rng.random() < 0.2 else []),
                          language=lang, data=data, resume_token=new_resume_token(), created_at=created,
                          last_activity_at=created, status="in_progress" if data else "draft")
        denormalize(app)
        app.current_step, app.progress_pct = compute_progress(data, app.status)
        db.add(app)
        await db.flush()
        if data.get("full_name") and not cust.is_guest:
            cust.name = data["full_name"]
        cust.pincode, cust.city, cust.state = data.get("pincode"), app.city, app.state

        t_cursor = created
        events = [ApplicationEvent(application_id=app.id, customer_id=cust.id, type="started", step="loan",
                                   payload={"channel": channel, "language": lang}, created_at=t_cursor)]
        reached = STEP_ORDER if stop is None else STEP_ORDER[: STEP_ORDER.index(stop)]
        for step in reached[:-1] if stop is None else reached:
            t_cursor += timedelta(seconds=rng.randint(25, 160))
            events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="step_completed", step=step,
                                           payload={"via": channel}, created_at=t_cursor))
        if rng.random() < 0.25:
            field = rng.choice(["pincode", "monthly_income", "age", "loan_amount", "pan"])
            events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="field_error",
                                           step=app.current_step, payload={"field": field, "code": "invalid_value"},
                                           created_at=t_cursor))
        app.last_activity_at = t_cursor

        if stop is None:  # consent + offers
            t_cursor += timedelta(seconds=rng.randint(20, 90))
            app.consent_share = True
            events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="consent_given",
                                           step="review", payload={"method": "voice" if channel == "voice" else "tap"},
                                           created_at=t_cursor))
            t_cursor += timedelta(seconds=3)
            eligible, _ = await generate_offers(db, app, now=t_cursor)
            if eligible and rng.random() < 0.62:
                offer = rng.choice(eligible[: min(3, len(eligible))])
                t_cursor += timedelta(minutes=rng.randint(1, 40))
                status = rng.choices(["clicked", "applied", "approved", "disbursed", "rejected"],
                                     weights=[34, 22, 10, 22, 12])[0]
                click = LenderClick(id=new_id(), application_id=app.id, customer_id=cust.id, lender_id=offer.lender_id,
                                    offer_id=offer.id, amount=offer.amount,
                                    redirect_url=by_id[offer.lender_id].utm_url.replace("{click_id}", "demo"),
                                    status=status, status_source=rng.choice(["postback", "customer"]) if status != "clicked" else "click",
                                    disbursed_amount=offer.amount if status == "disbursed" else None,
                                    created_at=t_cursor,
                                    status_updated_at=t_cursor + timedelta(days=rng.randint(0, 4)) if status != "clicked" else None)
                db.add(click)
                app.status = {"clicked": "redirected", "applied": "applied", "approved": "approved",
                              "disbursed": "disbursed", "rejected": "rejected"}[status]
                events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="lender_redirect",
                                               step="offers", payload={"lender": by_id[offer.lender_id].slug},
                                               created_at=t_cursor))
                # Once a lender approves it sends its own journey links. Ops pastes them in,
                # so approved and disbursed leads carry a few steps at different stages.
                if status in ("approved", "disbursed"):
                    lender = by_id[offer.lender_id]
                    at = (click.status_updated_at or t_cursor) + timedelta(hours=1)
                    plan = [("kyc", "done"), ("video_kyc", "done" if status == "disbursed" else "opened"),
                            ("bank_verification", "done" if status == "disbursed" else "pending"),
                            ("nach", "done" if status == "disbursed" else "pending"),
                            ("agreement", "done" if status == "disbursed" else "pending")]
                    for kind, st in plan:
                        db.add(LenderTask(
                            click_id=click.id, application_id=app.id, customer_id=cust.id,
                            lender_id=lender.id, kind=kind, status=st, source="staff",
                            created_by="Ops Executive",
                            url=f"https://partner.{lender.slug}.example/{kind.replace('_', '-')}/{click.id[:8]}",
                            notified_at=at, created_at=at, updated_at=at,
                            opened_at=at + timedelta(minutes=12) if st in ("opened", "done") else None,
                            completed_at=at + timedelta(hours=2) if st == "done" else None,
                        ))
            app.last_activity_at = t_cursor
        elif (now - app.last_activity_at) > timedelta(days=EXPIRE_DAYS):
            app.status = "expired"

        # Resume reminders for drop-offs we can reach
        if stop is not None and app.status != "expired" and (cust.phone or cust.email or cust.push_token):
            for n_idx, delay in enumerate([30, 1440, 4320]):
                at = app.last_activity_at + timedelta(minutes=delay)
                if at > now:
                    break
                channels = ["push"] if cust.push_token else []
                channels += ["whatsapp"] if cust.phone and cust.consents.get("whatsapp") else (["sms"] if cust.phone else [])
                channels += ["email"] if cust.email else []
                template = f"resume_{n_idx + 1}"
                clicked = rng.random() < 0.22
                for ch in channels:
                    nid = new_id()
                    link = f"{settings.public_base_url}/r/{app.resume_token}?n={nid}"
                    name = (data.get("full_name") or "").split(" ")[0] or "नमस्ते"
                    db.add(Notification(id=nid, customer_id=cust.id, application_id=app.id, channel=ch, template=template,
                                        language=lang, to={"push": cust.push_token, "email": cust.email}.get(ch, cust.phone) or "",
                                        body=t(template, lang, name=name, progress=app.progress_pct, link=link), link=link,
                                        status="sent" if rng.random() > 0.04 else "failed", provider="console",
                                        created_at=at, sent_at=at, clicked_at=at + timedelta(minutes=rng.randint(1, 300)) if clicked and ch == channels[0] else None))
                app.nudge_count = n_idx + 1
                app.last_nudge_at = at
                events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="nudge_sent",
                                               payload={"template": template, "channels": channels}, created_at=at))
                if clicked:
                    events.append(ApplicationEvent(application_id=app.id, customer_id=cust.id, type="nudge_clicked",
                                                   payload={"channel": channels[0] if channels else "push"},
                                                   created_at=at + timedelta(minutes=5)))
                    app.resumed_count += 1
                    break
        elif app.status == "offers_ready" and cust.phone and rng.random() < 0.5:
            at = app.last_activity_at + timedelta(hours=24)
            if at < now:
                db.add(Notification(customer_id=cust.id, application_id=app.id, channel="sms", template="offers_ready",
                                    language=lang, to=cust.phone,
                                    body=t("offers_ready", lang, name=(data.get('full_name') or '').split(' ')[0],
                                           count=app.eligible_count, amount=format_inr(app.best_offer_amount),
                                           link=f"{settings.public_base_url}/r/{app.resume_token}"),
                                    status="sent", provider="console", created_at=at, sent_at=at))
                app.nudge_count = 1
                app.last_nudge_at = at
        for ev in events:
            db.add(ev)

        # Saathi conversation transcript
        if channel in ("voice", "chat"):
            await _seed_conversation(db, rng, cust, app, data, channel, lang, created)

        # Analytics events, with the names the app sends (mobile/src/lib/analytics.ts)
        names = ["language_selected"] + (["guest_login"] if cust.is_guest else ["otp_requested", "login_success"])
        if channel == "form":
            names += ["form_opened"] + ["form_step_done"] * len(reached[:-1] if stop is None else reached)
        else:
            names += ["saathi_opened"] + ["saathi_turn"] * rng.randint(4, 14)
        if stop is None:
            names += ["offers_generated", "offers_viewed"]
        if app.status in ("redirected", "applied", "approved", "disbursed", "rejected"):
            names.append("lender_redirect")
        if app.nudge_count and rng.random() < 0.35:
            names.append("resumed")
        for name in names:
            db.add(AnalyticsEvent(device_id=device.device_id, customer_id=cust.id, name=name,
                                  props={"lang": lang, "channel": channel}, created_at=created))

    await db.flush()
    await _seed_tickets(db, rng, support, now)
    for s in staff:
        db.add(AuditLog(actor_type="staff", actor_id=s.id, actor_name=s.name, action="login",
                        created_at=now - timedelta(hours=rng.randint(1, 72)), ip="10.0.0.12"))


async def _seed_conversation(db: AsyncSession, rng: random.Random, cust: Customer, app: Application,
                             data: dict[str, Any], channel: str, lang: str, start: datetime) -> None:
    status = rng.choices(["bot", "escalated", "human", "closed"], weights=[80, 7, 5, 8])[0]
    conv = Conversation(customer_id=cust.id, application_id=app.id, channel=channel, language=lang, status=status,
                        engine="rules", created_at=start, last_message_at=start, state={})
    if status in ("escalated", "human"):
        conv.escalation_reason = rng.choice(["query: Customer asked for a team member",
                                             "complaint: Lender asked for advance fee",
                                             "query: Unable to understand CIBIL question"])
    db.add(conv)
    await db.flush()
    msgs: list[tuple[str, str]] = [("assistant", f"{t('greet', lang)} {t('ask_loan_purpose', lang)}")]
    hi_like = lang in ("hi", "mr", "gu", "pa")
    if data.get("loan_purpose"):
        said = USER_SAYS_HI["loan_purpose"].get(data["loan_purpose"]) if hi_like else data["loan_purpose"].replace("_", " ")
        msgs += [("user", said), ("assistant", f"{t('ack_simple', lang)} {t('ask_loan_amount', lang)}")]
    if data.get("loan_amount"):
        amt = data["loan_amount"]
        said = (f"{amt // 100000} लाख" if amt % 100000 == 0 and hi_like else
                f"{amt // 1000} हज़ार" if hi_like else f"{amt:,}")
        msgs += [("user", said), ("assistant", f"{t('ack', lang, value=format_inr(amt))} {t('ask_full_name', lang)}")]
    if data.get("full_name"):
        msgs += [("user", data["full_name"]), ("assistant", f"{t('ack', lang, value=data['full_name'])} {t('ask_age', lang)}")]
    if data.get("age"):
        msgs += [("user", str(data["age"])), ("assistant", t("ask_pincode", lang))]
    if data.get("employment_type") and hi_like:
        msgs += [("user", USER_SAYS_HI["employment_type"][data["employment_type"]]),
                 ("assistant", t("ack_simple", lang))]
    if app.consent_share:
        msgs += [("assistant", t("ask_consent", lang)), ("user", "हाँ" if hi_like else "yes")]
        if app.status != "no_offers":
            msgs.append(("assistant", t("offers_found", lang, count=app.eligible_count,
                                        amount=format_inr(app.best_offer_amount), emi=format_inr(rng.randint(2, 12) * 1000))))
        else:
            msgs.append(("assistant", t("no_offers", lang)))
    if status in ("escalated", "human"):
        msgs += [("user", "मुझे किसी इंसान से बात करनी है" if hi_like else "I want to talk to a person"),
                 ("assistant", t("escalated", lang, ref="TKT" + str(rng.randint(10001, 10050))))]
    if status == "human":
        msgs += [("system", "Imran Khan (Demo) joined the conversation"),
                 ("staff", "नमस्ते, मैं Credit Paisa टीम से इमरान। बताइए मैं आपकी क्या मदद कर सकता हूँ?")]
    at = start
    for role, text in msgs:
        at += timedelta(seconds=rng.randint(4, 40))
        db.add(Message(conversation_id=conv.id, role=role, text=text,
                       api_content=[{"type": "text", "text": text}] if role in ("user", "assistant") else None,
                       input_mode=("voice" if channel == "voice" else "text") if role == "user" else None,
                       language=lang, created_at=at))
    conv.message_count = sum(1 for r, _ in msgs if r in ("user", "assistant", "staff"))
    conv.last_message_at = at


TICKET_SAMPLES = [
    ("complaint", "Recovery agent called my family", "A recovery agent from a lender called my relatives and used rude language."),
    ("complaint", "Someone asked for advance fee", "A caller said he is from Credit Paisa and asked Rs 2,000 processing fee before loan."),
    ("lender_issue", "Applied but no update from lender", "I applied with the lender 5 days ago but no call or SMS yet."),
    ("query", "Which documents are needed?", "For the shop loan which documents should I keep ready?"),
    ("query", "Can I take loan without CIBIL?", "I never took a loan before. Can I still get one?"),
    ("technical", "OTP not received", "I am not getting OTP on my number since morning."),
    ("technical", "Mic not working in app", "When I press the mic button nothing happens."),
    ("data_privacy", "Delete my data", "Please delete my account and my details."),
    ("grievance", "Interest rate higher than shown", "The lender is charging more interest than shown in the app."),
    ("query", "How to increase loan amount?", "Offer is only 50,000. I need 1 lakh. What can I do?"),
]


async def _seed_tickets(db: AsyncSession, rng: random.Random, support: list[StaffUser], now: datetime) -> None:
    custs = (await db.execute(select(Customer).where(Customer.is_guest.is_(False)).limit(80))).scalars().all()
    for _ in range(30):
        cat, subject, desc = rng.choice(TICKET_SAMPLES)
        cust = rng.choice(custs)
        app_id = (await db.execute(select(Application.id).where(Application.customer_id == cust.id))).scalar()
        status = rng.choices(["open", "in_progress", "waiting_customer", "resolved", "closed"], [26, 22, 10, 30, 12])[0]
        recent = status in ("open", "in_progress", "waiting_customer")
        created = now - timedelta(hours=rng.randint(1, 40 if recent else 24 * 25))
        sla = {"complaint": 24, "grievance": 72, "lender_issue": 48, "data_privacy": 72}.get(cat, 24)
        ticket = Ticket(ref_no=await new_ticket_ref(db), customer_id=cust.id, application_id=app_id, category=cat,
                        subject=subject, description=desc, priority="high" if cat in ("complaint", "grievance") else
                        rng.choice(["low", "medium", "medium"]), status=status, channel=rng.choice(["app", "voice", "chat"]),
                        assigned_staff_id=rng.choice(support).id if status != "open" and support else None,
                        sla_due_at=created + timedelta(hours=sla), created_at=created, updated_at=created,
                        resolved_at=created + timedelta(hours=rng.randint(2, sla)) if status in ("resolved", "closed") else None,
                        csat=rng.choice([3, 4, 5, 5, 5]) if status == "closed" else None)
        db.add(ticket)
        await db.flush()
        db.add(TicketMessage(ticket_id=ticket.id, author_type="customer", author_id=cust.id, author_name=cust.name,
                             body=desc, created_at=created))
        if status != "open" and support:
            agent = rng.choice(support)
            db.add(TicketMessage(ticket_id=ticket.id, author_type="staff", author_id=agent.id, author_name=agent.name,
                                 body="Thank you for reaching out. We are checking this with the team and will update you soon.",
                                 created_at=created + timedelta(hours=1)))
