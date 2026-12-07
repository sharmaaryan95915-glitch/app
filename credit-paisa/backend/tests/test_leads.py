"""The tele-sales rules, checked one at a time.

The business asked for: a lead when an OTP-verified customer stops at 20/30/50%, handed out by
availability, never more than the daily cap, never to someone sitting on uncalled leads, and
never in a language the executive cannot hold a call in. Each of those is a test below.
"""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal, utcnow
from app.models import Application, Customer, Lead, LeadActivity, StaffUser
from app.security import hash_password
from app.services import leads as engine
from app.services.common import new_resume_token

from .conftest import staff

PASSWORD = "Demo@12345"


async def _verified_customer(client, *, phone, device, lang="hi"):
    """An OTP-verified customer with one application, returned as (headers, app_id)."""
    h = await guest_with(client, device, lang)
    app = (await client.post("/api/v1/applications", headers=h,
                             json={"channel": "form", "force_new": True})).json()["application"]
    await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    r = await client.post("/api/v1/auth/otp/verify", headers=h,
                          json={"phone": phone, "code": "123456", "device_id": device})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}, app["id"]


async def guest_with(client, device, lang):
    r = await client.post("/api/v1/auth/guest", json={"device_id": device, "language": lang})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def _agent(db, name, email, *, languages, availability="available", daily=100, uncontacted=10):
    s = StaffUser(name=name, email=email, password_hash=hash_password(PASSWORD), role="telecaller",
                  languages=languages, availability=availability, daily_lead_cap=daily,
                  max_uncontacted=uncontacted)
    db.add(s)
    await db.flush()
    return s


async def _app_at(db, app_id, pct, *, language="hi"):
    app = await db.get(Application, app_id)
    app.progress_pct = pct
    app.language = language
    customer = await db.get(Customer, app.customer_id)
    return app, customer


async def test_a_lead_is_raised_only_for_a_reachable_customer_who_got_far_enough(client):
    h, app_id = await _verified_customer(client, phone="+91 98765 41001", device="dev-lead-01")
    async with SessionLocal() as db:
        app, customer = await _app_at(db, app_id, 10)

        # Too early to be worth anyone's time.
        assert await engine.raise_for_application(db, app, customer) is None

        app.progress_pct = 20
        lead = await engine.raise_for_application(db, app, customer)
        assert lead is not None and lead.band == 20 and lead.status == "new" and lead.source == "dropoff"
        assert lead.priority == "cold" and lead.language == "hi"

        # Same place they were last time: no second lead, no noise.
        assert await engine.raise_for_application(db, app, customer) is None

        # They came back, got further, stopped again: the one lead moves up a band.
        app.progress_pct = 55
        again = await engine.raise_for_application(db, app, customer)
        assert again is not None and again.id == lead.id and again.band == 50 and again.priority == "hot"
        await db.commit()

        open_leads = (await db.execute(select(Lead).where(Lead.application_id == app_id))).scalars().all()
        assert len(open_leads) == 1

        # Nobody rings a customer who asked not to be called.
        customer.consents = {**(customer.consents or {}), "calls": {"granted": False}}
        app2 = Application(customer_id=customer.id, ref_no="CP-TEST-NOCALL", channel="form",
                           language="hi", progress_pct=50, status="in_progress", data={},
                           resume_token=new_resume_token())
        db.add(app2)
        await db.flush()
        assert await engine.raise_for_application(db, app2, customer) is None
        await db.rollback()


async def test_a_guest_with_no_verified_phone_is_never_a_lead(client):
    h = await guest_with(client, "dev-lead-guest", "hi")
    app_id = (await client.post("/api/v1/applications", headers=h,
                                json={"channel": "form", "force_new": True})).json()["application"]["id"]
    async with SessionLocal() as db:
        app, customer = await _app_at(db, app_id, 50)
        assert customer.phone is None
        assert await engine.raise_for_application(db, app, customer) is None
        await db.rollback()


async def test_language_comes_first_then_the_two_caps(client):
    h, app_id = await _verified_customer(client, phone="+91 98765 41002", device="dev-lead-02", lang="ta")
    async with SessionLocal() as db:
        app, customer = await _app_at(db, app_id, 50, language="ta")
        lead = await engine.raise_for_application(db, app, customer)
        assert lead is not None and lead.language == "ta"

        hindi = await _agent(db, "Hindi Only (Test)", "t-hi@test.example", languages=["hi"])
        tamil = await _agent(db, "Tamil Desk (Test)", "t-ta@test.example", languages=["ta", "en"])
        anyone = await _agent(db, "Any Language (Test)", "t-any@test.example", languages=[])
        offline = await _agent(db, "Gone Home (Test)", "t-off@test.example", languages=["ta"],
                               availability="offline")

        # A Tamil call does not go to someone who cannot hold it, or to someone logged off.
        picked = await engine.pick_agent(db, lead, [hindi, tamil, anyone, offline], {})
        assert picked is tamil
        assert await engine.pick_agent(db, lead, [hindi, offline], {}) is None

        # Nobody at all available means it waits rather than going to the wrong person.
        assert await engine.pick_agent(db, lead, [offline], {}) is None

        # Someone with no languages set is the fallback, not the first choice.
        assert await engine.pick_agent(db, lead, [hindi, anyone], {}) is anyone

        # The daily cap stops them even while they are available and idle.
        at_daily = {tamil.id: {"today": tamil.daily_lead_cap, "uncontacted": 0, "open": 0}}
        assert await engine.pick_agent(db, lead, [tamil], at_daily) is None

        # So does sitting on leads they have not called yet.
        at_uncontacted = {tamil.id: {"today": 0, "uncontacted": tamil.max_uncontacted, "open": 0}}
        assert await engine.pick_agent(db, lead, [tamil], at_uncontacted) is None

        # Otherwise: the least loaded, and the longest waiting to break a tie.
        two = await _agent(db, "Second Tamil (Test)", "t-ta2@test.example", languages=["ta"])
        busier = {tamil.id: {"today": 3, "uncontacted": 1, "open": 4}, two.id: {"today": 1, "uncontacted": 0, "open": 1}}
        assert await engine.pick_agent(db, lead, [tamil, two], busier) is two
        await db.rollback()


async def test_run_assignment_hands_out_up_to_the_cap_and_takes_back_what_an_absent_owner_holds(client):
    h, app_id = await _verified_customer(client, phone="+91 98765 41003", device="dev-lead-03")
    async with SessionLocal() as db:
        # A desk of our own, with nothing else in the queue: the demo data is parked for this
        # test and the transaction is rolled back at the end, so the seeded desk is untouched.
        for s in await engine.available_agents(db):
            s.availability = "offline"
        for parked in (await db.execute(select(Lead).where(Lead.status.in_(engine.OPEN_STATUSES)))).scalars().all():
            parked.status = "closed"
        one = await _agent(db, "Cap Of Two (Test)", "t-cap2@test.example", languages=[], daily=2, uncontacted=2)
        two = await _agent(db, "Cap Of One (Test)", "t-cap1@test.example", languages=[], daily=1, uncontacted=5)

        app, customer = await _app_at(db, app_id, 50)
        made = []
        for i in range(6):
            extra = Application(customer_id=customer.id, ref_no=f"CP-TEST-Q{i}", channel="form",
                                language="hi", progress_pct=50, status="in_progress", data={},
                                resume_token=new_resume_token())
            db.add(extra)
            await db.flush()
            lead = await engine.raise_for_application(db, extra, customer)
            assert lead is not None
            made.append(lead.id)
        await db.flush()

        result = await engine.run_assignment(db)
        # Two caps, so three go out and the rest wait for a free agent rather than overloading one.
        assert result["assigned"] == 3 and result["waiting"] >= 3
        counts = await engine._counts(db, [one.id, two.id], engine.day_start())
        assert counts[one.id]["today"] == 2 and counts[two.id]["today"] == 1

        # One of them leaves for the day without calling: their lead goes back to the queue.
        one.availability = "offline"
        released = await engine.run_assignment(db)
        assert released["released"] >= 2
        back = (await db.execute(select(Lead).where(Lead.id.in_(made), Lead.status == "new"))).scalars().all()
        assert len(back) == 5
        await db.rollback()


async def test_what_the_executive_picks_at_the_end_of_a_call_decides_what_happens_next(client):
    h, app_id = await _verified_customer(client, phone="+91 98765 41004", device="dev-lead-04")
    async with SessionLocal() as db:
        app, customer = await _app_at(db, app_id, 50)
        lead = await engine.raise_for_application(db, app, customer)
        assert lead is not None
        agent = await _agent(db, "Caller (Test)", "t-call@test.example", languages=[])
        await engine.assign(db, lead, agent)
        assert lead.status == "assigned" and lead.assigned_staff_id == agent.id

        # "Call me back" without a time is not a valid outcome.
        with pytest.raises(engine.LeadError):
            await engine.record_call(db, lead, agent, disposition="call_back")
        with pytest.raises(engine.LeadError):
            await engine.record_call(db, lead, agent, disposition="made_up")

        # Nobody picked up: the system decides when to try again.
        await engine.record_call(db, lead, agent, disposition="no_answer")
        assert lead.status == "callback" and lead.attempts == 1 and lead.callback_at is not None
        assert lead.callback_at > utcnow() + timedelta(hours=3)

        # Its time comes round: back to the top of the same person's queue.
        lead.callback_at = utcnow() - timedelta(minutes=1)
        assert await engine.due_callbacks(db) >= 1
        assert lead.status == "assigned" and lead.priority == "hot"

        # A language problem is nobody's fault: free it so someone else can call.
        await engine.record_call(db, lead, agent, disposition="language_barrier", notes="Speaks Odia only")
        assert lead.status == "new" and lead.assigned_staff_id is None

        # Five tries with nobody answering is enough; the reminders take over.
        await engine.assign(db, lead, agent)
        for _ in range(4):
            lead.status = "assigned"
            await engine.record_call(db, lead, agent, disposition="no_answer")
        assert lead.attempts == 6 and lead.status == "lost" and lead.closed_at is not None
        assert lead.callback_at is None

        acts = (await db.execute(select(LeadActivity).where(LeadActivity.lead_id == lead.id))).scalars().all()
        assert [a.type for a in acts].count("call") == 6 and any(a.type == "assigned" for a in acts)
        await db.rollback()


async def test_the_desk_works_the_queue_through_the_api(client):
    """The telecaller's own screen and the supervisor's board, end to end."""
    tele = await staff(client, "tele1@creditpaisa.example")
    admin = await staff(client)

    on = await client.put("/api/admin/leads/availability", headers=tele, json={"availability": "available"})
    assert on.status_code == 200 and on.json()["availability"] == "available"

    # A manager can raise one by hand for a customer who rang in.
    h, app_id = await _verified_customer(client, phone="+91 98765 41005", device="dev-lead-05")
    async with SessionLocal() as db:
        app, _ = await _app_at(db, app_id, 50)
        await db.commit()
    made = await client.post("/api/admin/leads", headers=admin,
                             json={"application_id": app_id, "priority": "hot", "notes": "Rang the office"})
    assert made.status_code == 200, made.text
    lead_id = made.json()["lead"]["id"]

    # Asking the engine to place it either finds someone or says plainly that nobody is free —
    # it never drops the lead on an executive who is over a cap.
    auto = await client.post(f"/api/admin/leads/{lead_id}/assign", headers=admin, json={"staff_id": None})
    assert auto.status_code in (200, 409)
    if auto.status_code == 409:
        assert "available" in auto.json()["detail"].lower()

    # A supervisor can hand it over by name, over the engine's head.
    me = (await client.get("/api/admin/me", headers=tele)).json()["staff"]["id"]
    given = await client.post(f"/api/admin/leads/{lead_id}/assign", headers=admin, json={"staff_id": me})
    assert given.status_code == 200, given.text
    assert given.json()["lead"]["assigned_staff_id"] == me

    queue = (await client.get("/api/admin/leads/queue", headers=tele)).json()
    assert queue["caps"]["daily_lead_cap"] >= 1 and queue["dispositions"]
    row = next(r for r in queue["now"] + queue["later"] if r["id"] == lead_id)
    assert row["phone"] and row["phone"].startswith("98765")  # they need the real number to dial
    assert row["ref_no"] and row["progress_pct"] == 50

    call = await client.post(f"/api/admin/leads/{lead_id}/call", headers=tele,
                             json={"disposition": "interested", "notes": "Will finish tonight",
                                   "duration_seconds": 190})
    assert call.status_code == 200, call.text
    assert call.json()["lead"]["status"] == "contacted" and call.json()["lead"]["priority"] == "hot"

    noted = await client.post(f"/api/admin/leads/{lead_id}/note", headers=tele,
                              json={"notes": "Wants the Ujjwal offer"})
    assert noted.status_code == 200

    # The call and the note are both on the record, newest first.
    detail = (await client.get(f"/api/admin/leads/{lead_id}", headers=tele)).json()
    kinds = [(a["type"], a["disposition"]) for a in detail["activities"]]
    assert ("note", None) in kinds and ("call", "interested") in kinds
    assert detail["application"]["ref_no"] and detail["customer"]["phone"]

    bad = await client.post(f"/api/admin/leads/{lead_id}/call", headers=tele, json={"disposition": "call_back"})
    assert bad.status_code == 422 and "called back" in bad.json()["detail"].lower()

    # The supervisor's board, and a telecaller may not see it.
    board = (await client.get("/api/admin/leads/board", headers=admin)).json()
    assert board["agents"] and all("daily_lead_cap" in a for a in board["agents"])
    assert set(board["queue"]) == {"unassigned", "assigned", "contacted", "callback"}
    assert (await client.get("/api/admin/leads/agents/list", headers=tele)).status_code == 403

    # The supervisor's list, filtered the way the screen filters it.
    listed = (await client.get("/api/admin/leads", headers=admin,
                               params={"status": "contacted", "page_size": 100})).json()
    assert lead_id in [r["id"] for r in listed["items"]]
    assert all(r["status"] == "contacted" for r in listed["items"])

    # Someone else's executive cannot log a call on this lead.
    other = await staff(client, "tele2@creditpaisa.example")
    poach = await client.post(f"/api/admin/leads/{lead_id}/call", headers=other,
                              json={"disposition": "not_interested"})
    assert poach.status_code == 403 and "someone else" in poach.json()["detail"].lower()
