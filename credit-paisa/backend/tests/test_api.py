from datetime import datetime, timezone

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Application, Customer, Notification
from app.services import nudges

from .conftest import FULL_PROFILE, guest, staff


async def test_config_and_lenders(client):
    cfg = (await client.get("/api/v1/config")).json()
    assert len(cfg["languages"]) == 11 and cfg["ai"]["engine"] == "rules" and cfg["partner_lenders"] >= 10
    lenders = (await client.get("/api/v1/lenders")).json()["lenders"]
    assert all("(Demo)" in x["name"] for x in lenders)


async def test_phone_otp_login_merges_guest(client):
    h = await guest(client, device="device-merge-01")
    app = (await client.post("/api/v1/applications", headers=h, json={"channel": "form"})).json()["application"]
    r = await client.post("/api/v1/auth/otp/request", json={"phone": "+91 98765 00001"})
    assert r.status_code == 200 and r.json()["dev_code"] == "123456" and r.json()["destination_masked"].startswith("98")
    again = await client.post("/api/v1/auth/otp/request", json={"phone": "9876500001"})
    assert again.status_code == 429  # resend cooldown
    bad = await client.post("/api/v1/auth/otp/verify", json={"phone": "9876500001", "code": "000000"})
    assert bad.status_code == 400 and bad.json()["code"] == "otp_invalid"
    ok = await client.post("/api/v1/auth/otp/verify", headers=h,
                           json={"phone": "9876500001", "code": "123456", "device_id": "device-merge-01"})
    assert ok.status_code == 200
    me = ok.json()["customer"]
    assert me["phone"] == "9876500001" and not me["is_guest"]
    h2 = {"Authorization": f"Bearer {ok.json()['token']}"}
    apps = (await client.get("/api/v1/applications", headers=h2)).json()["applications"]
    assert app["id"] in [a["id"] for a in apps]
    # OTP is never stored in clear text in the outbox
    async with SessionLocal() as db:
        notes = (await db.execute(select(Notification).where(Notification.template == "otp"))).scalars().all()
        assert notes and all("123456" not in n.body for n in notes)


async def test_form_journey_to_offers_and_lender(client):
    h = await guest(client, device="device-form-01")
    app = (await client.post("/api/v1/applications", headers=h, json={"channel": "form", "force_new": True})).json()["application"]
    r = await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json={"data": {"age": 12, "loan_amount": 1000}})
    assert set(r.json()["errors"]) == {"age", "loan_amount"}
    r = await client.post(f"/api/v1/applications/{app['id']}/submit", headers=h)
    assert r.status_code == 409  # incomplete
    r = await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json={"data": FULL_PROFILE, "channel": "form"})
    body = r.json()["application"]
    assert body["is_complete"] and body["progress_pct"] == 90 and body["current_step"] == "review"
    assert (await client.post(f"/api/v1/applications/{app['id']}/submit", headers=h)).status_code == 409  # no consent
    r = await client.post(f"/api/v1/applications/{app['id']}/consent", headers=h, json={"share_with_lenders": True})
    assert r.json()["application"]["consent_given"]
    offers = (await client.post(f"/api/v1/applications/{app['id']}/submit", headers=h)).json()
    assert offers["offers"], offers["not_eligible"]
    aprs = [o["apr"] for o in offers["offers"]]
    assert aprs == sorted(aprs)
    names = [o["lender"]["name"] for o in offers["offers"]]
    assert "Nari Shakti Credit (Demo)" in names  # women-only programme matches this applicant
    by_emi = (await client.get(f"/api/v1/applications/{app['id']}/offers?sort=emi", headers=h)).json()["offers"]
    assert [o["emi"] for o in by_emi] == sorted(o["emi"] for o in by_emi)
    go = (await client.post(f"/api/v1/offers/{offers['offers'][0]['id']}/apply", headers=h)).json()
    assert go["click_id"] in go["redirect_url"] and "utm_source=creditpaisa" in go["redirect_url"]
    assert "Sunita" not in go["redirect_url"]  # no personal data in lender URLs
    slug = offers["offers"][0]["lender"]["slug"]
    bad = await client.get(f"/api/v1/postback/{slug}", params={"secret": "nope", "click_id": go["click_id"], "status": "applied"})
    assert bad.status_code == 403
    ok = await client.post(f"/api/v1/postback/{slug}?secret=dev-postback-secret",
                           json={"click_id": go["click_id"], "status": "disbursed", "amount": 150000})
    assert ok.status_code == 200
    detail = (await client.get(f"/api/v1/applications/{app['id']}", headers=h)).json()["application"]
    assert detail["status"] == "disbursed" and detail["lender_redirects"][0]["disbursed_amount"] == 150000


async def test_resume_link_requires_otp_on_new_device(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "otp_resend_seconds", 0)  # second OTP to the same phone within the test
    h = await guest(client, device="device-resume-1")
    app = (await client.post("/api/v1/applications", headers=h, json={"channel": "voice", "force_new": True})).json()["application"]
    await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json={"data": {"loan_purpose": "medical"}})
    await client.post("/api/v1/auth/otp/request", json={"phone": "9876500002"})
    login = (await client.post("/api/v1/auth/otp/verify", headers=h,
                               json={"phone": "9876500002", "code": "123456", "device_id": "device-resume-1"})).json()
    token = app["resume_token"]
    same = (await client.post(f"/api/v1/resume/{token}", json={"device_id": "device-resume-1"})).json()
    assert same["otp_required"] is False and same["application"]["id"] == app["id"]
    other = (await client.post(f"/api/v1/resume/{token}", json={"device_id": "someone-elses-phone"})).json()
    assert other["otp_required"] is True and "9876500002" not in other["destination_masked"]
    r = await client.post("/api/v1/auth/otp/request", json={"purpose": "resume", "resume_token": token})
    assert r.status_code == 200
    v = await client.post("/api/v1/auth/otp/verify", json={"purpose": "resume", "resume_token": token, "code": "123456"})
    assert v.status_code == 200 and v.json()["customer"]["id"] == login["customer"]["id"]
    page = await client.get(f"/r/{token}")
    assert page.status_code == 200 and "creditpaisa://resume/" in page.text and "Continue" in page.text


async def test_reminders_respect_quiet_hours_and_schedule(client):
    h = await guest(client, device="device-nudge-1")
    app_id = (await client.post("/api/v1/applications", headers=h, json={"channel": "form", "force_new": True})).json()["application"]["id"]
    await client.patch(f"/api/v1/applications/{app_id}", headers=h, json={"data": {"loan_purpose": "education"}})
    await client.post("/api/v1/auth/otp/request", json={"phone": "9876500003"})
    await client.post("/api/v1/auth/otp/verify", headers=h, json={"phone": "9876500003", "code": "123456"})
    async with SessionLocal() as db:
        app = await db.get(Application, app_id)
        app.last_activity_at = datetime(2026, 12, 1, 6, 0, tzinfo=timezone.utc)  # 11:30 IST
        await db.commit()
        night = datetime(2026, 12, 1, 17, 0, tzinfo=timezone.utc)  # 22:30 IST
        assert (await nudges.run_due_nudges(db, now=night))["quiet_hours"] is True
        day = datetime(2026, 12, 2, 6, 0, tzinfo=timezone.utc)  # next day 11:30 IST, 24h idle
        result = await nudges.run_due_nudges(db, now=day)
        await db.commit()
        app = await db.get(Application, app_id)
        assert result["sent"] >= 1 and app.nudge_count == 1
        notes = (await db.execute(select(Notification).where(Notification.application_id == app_id))).scalars().all()
        assert any(n.channel == "sms" and f"/r/{app.resume_token}?n={n.id}" in n.body for n in notes)
        # opting out pauses reminders
        cust = await db.get(Customer, app.customer_id)
        cust.consents = {**cust.consents, "reminders": {"granted": False}}
        await db.commit()
        try:
            await nudges.send_resume_nudge(db, app, now=day)
            raise AssertionError("should not send")
        except nudges.NudgeError as e:
            assert e.code == "opted_out"


async def test_admin_rbac_masking_and_imports(client):
    admin = await staff(client)
    analyst = await staff(client, "analyst@creditpaisa.example")
    support = await staff(client, "support@creditpaisa.example")
    assert (await client.get("/api/admin/lenders", headers=support)).status_code == 403
    assert (await client.get("/api/admin/staff", headers=analyst)).status_code == 403
    apps = (await client.get("/api/admin/applications?page_size=50", headers=analyst)).json()["items"]
    phones = [a["customer"]["phone"] for a in apps if a["customer"]["phone"]]
    assert phones and all("X" in p for p in phones)  # analyst has no PII permission
    csv_text = ("name,utm_url,products,min_amount,max_amount,interest_min,interest_max,employment_types,city_tiers\n"
                "Real Partner Bank,https://partner.example/apply?src=cp&sub={click_id},business|personal,20000,300000,"
                "12,20,business_owner|salaried,2|3\n"
                "Broken Row,ftp://nope,business,1,2,3,4,,\n")
    dry = (await client.post("/api/admin/lenders/import", headers=admin, json={"csv": csv_text, "dry_run": True})).json()
    assert dry["summary"] == {"created": 1, "error": 1}
    real = (await client.post("/api/admin/lenders/import", headers=admin, json={"csv": csv_text})).json()
    assert real["summary"]["created"] == 1
    lenders = (await client.get("/api/admin/lenders", headers=admin)).json()["lenders"]
    imported = next(x for x in lenders if x["slug"] == "real-partner-bank")
    assert imported["criteria"] == {"employment_types": ["business_owner", "salaried"], "city_tiers": [2, 3]}
    again = (await client.post("/api/admin/lenders/import", headers=admin, json={"csv": csv_text})).json()
    assert again["summary"]["updated"] == 1  # re-upload updates by slug
    audit = (await client.get("/api/admin/audit?action=lenders_imported", headers=admin)).json()
    assert audit["total"] >= 2


async def test_ticket_flow(client):
    h = await guest(client, device="device-ticket-1")
    t = (await client.post("/api/v1/tickets", headers=h, json={"category": "complaint", "subject": "Agent asked fee",
                                                               "description": "Someone asked for Rs 1000"})).json()["ticket"]
    assert t["priority"] == "high" and t["ref_no"].startswith("TKT")
    admin = await staff(client, "support@creditpaisa.example")
    await client.post(f"/api/admin/tickets/{t['id']}/messages", headers=admin, json={"body": "Internal: check caller", "internal": True})
    await client.post(f"/api/admin/tickets/{t['id']}/messages", headers=admin, json={"body": "Please never pay any fee."})
    mine = (await client.get(f"/api/v1/tickets/{t['id']}", headers=h)).json()
    bodies = [m["body"] for m in mine["messages"]]
    assert "Please never pay any fee." in bodies and not any("Internal" in b for b in bodies)
    assert mine["ticket"]["status"] == "in_progress"


async def test_blocked_customer_is_signed_out_everywhere(client):
    h = await guest(client, device="device-block-01")
    me = (await client.get("/api/v1/me", headers=h)).json()["customer"]
    admin = await staff(client)
    r = await client.patch(f"/api/admin/customers/{me['id']}", json={"status": "blocked"}, headers=admin)
    assert r.status_code == 200 and r.json()["customer"]["status"] == "blocked"
    assert (await client.get("/api/v1/me", headers=h)).status_code == 401
    r = await client.post("/api/v1/auth/guest", json={"device_id": "device-block-01", "language": "en"})
    assert r.status_code == 403
    support = await staff(client, "support@creditpaisa.example")
    r = await client.patch(f"/api/admin/customers/{me['id']}", json={"status": "active"}, headers=support)
    assert r.status_code == 403  # support agents cannot block or unblock
    await client.patch(f"/api/admin/customers/{me['id']}", json={"status": "active"}, headers=admin)
    assert (await client.get("/api/v1/me", headers=h)).status_code == 200


async def test_settings_are_validated_and_audited(client):
    admin = await staff(client)
    url = "/api/admin/settings/nudges"
    before = (await client.get("/api/admin/settings", headers=admin)).json()["settings"]["nudges"]
    # partial update; delays come back sorted and de-duplicated, other keys untouched
    r = await client.put(url, headers=admin, json={"value": {"delays_minutes": [1440, 30, 30], "channels": ["sms", "sms", "push"]}})
    assert r.status_code == 200, r.text
    saved = r.json()["settings"]["nudges"]
    assert saved["delays_minutes"] == [30, 1440] and saved["channels"] == ["sms", "push"]
    assert saved["quiet_start_hour"] == before["quiet_start_hour"]
    for bad in ({"delays_minutes": [3]}, {"delays_minutes": []}, {"channels": ["fax"]}, {"quiet_end_hour": 24},
                {"enabled": "maybe"}, {"surprise": 1}):
        assert (await client.put(url, headers=admin, json={"value": bad})).status_code == 422, bad
    r = await client.put("/api/admin/settings/banner", headers=admin, json={"value": {"enabled": True, "text": "  "}})
    assert r.status_code == 422 and "message" in r.json()["detail"]
    assert (await client.put("/api/admin/settings/unknown", headers=admin, json={"value": {}})).status_code == 404
    support = await staff(client, "support@creditpaisa.example")
    assert (await client.put(url, headers=support, json={"value": {"enabled": False}})).status_code == 403
    entry = (await client.get("/api/admin/audit?action=setting_changed", headers=admin)).json()["items"][0]
    assert entry["details"]["delays_minutes"] == {"from": before["delays_minutes"], "to": [30, 1440]}
    assert (await client.put(url, headers=admin, json={"value": before})).status_code == 200


async def _reset_integration(key):
    from app.models import Integration, IntegrationCall
    async with SessionLocal() as db:
        row = await db.get(Integration, key)
        if row is not None:
            await db.delete(row)
        for c in (await db.execute(select(IntegrationCall).where(IntegrationCall.key == key))).scalars().all():
            await db.delete(c)
        await db.commit()


async def test_api_keys_are_write_only_and_cannot_be_half_configured(client):
    admin = await staff(client)
    try:
        body = (await client.get("/api/admin/integrations", headers=admin)).json()
        keys = [c["key"] for c in body["categories"]]
        assert {"sms", "whatsapp", "email", "push", "pan", "aadhaar", "bureau", "bank_account"} == set(keys)
        sms = next(c for c in body["categories"] if c["key"] == "sms")
        assert sms["state"]["health"] == "off" and body["editable"]
        assert [p["key"] for p in sms["providers"]][0] == "console"

        url = "/api/admin/integrations/sms"
        # switching it on with nothing filled in is refused, so a live service always has its keys
        r = await client.put(url, headers=admin, json={"provider": "msg91", "enabled": True})
        assert r.status_code == 422 and "Auth key" in r.json()["detail"]
        r = await client.put(url, headers=admin, json={
            "provider": "msg91", "config": {"sender_id": "CRDPSA", "otp_template_id": "t1", "nonsense": "x"},
            "secrets": {"auth_key": "super-secret-value"}})
        assert r.status_code == 200, r.text
        state = r.json()["state"]
        assert state["secrets_set"] == ["auth_key"] and state["config"] == {"sender_id": "CRDPSA", "otp_template_id": "t1"}
        assert state["health"] == "unconfigured" and "Reminder template ID" in state["missing"]

        r = await client.put(url, headers=admin, json={"config": {"resume_template_id": "t2"}, "enabled": True})
        assert r.status_code == 200 and r.json()["state"]["health"] == "live"

        # the key itself is never served back, in any field
        raw = (await client.get("/api/admin/integrations", headers=admin)).text
        assert "super-secret-value" not in raw
        entry = (await client.get("/api/admin/audit?action=integration_changed", headers=admin)).json()["items"][-1]
        assert entry["details"]["keys_set"] == ["auth_key"] and "super-secret-value" not in str(entry)

        analyst = await staff(client, "analyst@creditpaisa.example")
        assert (await client.put(url, headers=analyst, json={"enabled": False})).status_code == 403
        assert (await client.put("/api/admin/integrations/nope", headers=admin, json={"enabled": False})).status_code == 404
        assert (await client.put(url, headers=admin, json={"provider": "carrier-pigeon"})).status_code == 422
    finally:
        await _reset_integration("sms")


async def test_a_failing_provider_pauses_itself_and_the_customer_still_hears_from_us(client, monkeypatch):
    from app.models import Integration, IntegrationCall
    from app.services import integrations as ix
    from app.services import notify

    admin = await staff(client)
    try:
        r = await client.put("/api/admin/integrations/sms", headers=admin, json={
            "provider": "msg91", "enabled": True,
            "config": {"sender_id": "CRDPSA", "otp_template_id": "t1", "resume_template_id": "t2"},
            "secrets": {"auth_key": "k"}})
        assert r.status_code == 200 and r.json()["state"]["health"] == "live"

        async def dead(st, to, template, variables):
            return notify.SendResult("failed", "msg91", error="HTTP 502: gateway down", status_code=502)

        monkeypatch.setattr(notify, "_sms_msg91", dead)

        async with SessionLocal() as db:
            cust = (await db.execute(select(Customer).where(Customer.email.is_not(None)).limit(1))).scalar_one()
            for _ in range(ix.BREAKER_THRESHOLD):
                note = await notify.dispatch(db, channel="sms", to="9876500001", template="resume_1",
                                             body="test", customer_id=cust.id)
                assert note.status == "failed" and note.error.startswith("HTTP 502")
                await db.commit()
            # five in a row is enough: the service switches itself off instead of timing out forever
            row = await db.get(Integration, "sms")
            assert row.auto_disabled and row.consecutive_failures == ix.BREAKER_THRESHOLD
            skipped = await notify.dispatch(db, channel="sms", to="9876500001", template="resume_1",
                                            body="test", customer_id=cust.id)
            await db.commit()
            assert skipped.status == "skipped" and "paused automatically" in skipped.error
            # the journey is unaffected: SMS drops out of the channel list, the rest stay
            assert "sms" not in await notify.channels_for(db, cust)
            calls = (await db.execute(select(IntegrationCall).where(IntegrationCall.key == "sms"))).scalars().all()
            assert len(calls) == ix.BREAKER_THRESHOLD and all(c.status_code == 502 for c in calls)

        health = (await client.get("/api/admin/integrations", headers=admin)).json()["categories"]
        assert next(c for c in health if c["key"] == "sms")["state"]["health"] == "paused"
        log = (await client.get("/api/admin/integrations/sms/calls", headers=admin)).json()["calls"]
        assert log[0]["error"].startswith("HTTP 502") and log[0]["operation"] == "send"
        r = await client.post("/api/admin/integrations/sms/resume", headers=admin)
        assert r.status_code == 200 and r.json()["state"]["health"] == "live"
    finally:
        await _reset_integration("sms")


async def test_verification_is_skipped_rather_than_blocking_when_it_is_off(client):
    from app.services import kyc

    async with SessionLocal() as db:
        bad = await kyc.verify_pan(db, "not-a-pan")
        assert not bad.ok and not bad.skipped and "ABCDE1234F" in bad.reason  # rejected before any vendor call
        off = await kyc.verify_pan(db, "ABCDE1234F")
        assert off.skipped and off.reason == "no provider connected" and not off.verified
        assert (await kyc.bureau_pull(db, name="Sunita Devi", phone="9876500001")).skipped

    assert kyc.name_matches("Sunita Devi", "SUNITA DEVI KUMARI")
    assert not kyc.name_matches("Sunita Devi", "Rakesh Sharma")
    assert kyc.band_for(781) == "750_plus" and kyc.band_for(None) is None


async def test_pan_check_fills_the_form_in_and_never_blocks(client, monkeypatch):
    from app.services import kyc

    h = await guest(client, device="device-kyc-01")
    app = (await client.post("/api/v1/applications", headers=h, json={"channel": "form", "force_new": True})).json()["application"]
    admin = await staff(client)
    try:
        # Nothing connected: the PAN is kept, marked unchecked, and the journey carries on.
        bad = await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "NOPE"})
        assert bad.status_code == 422 and "ABCDE1234F" in bad.json()["detail"]
        r = await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "abcde1234f", "application_id": app["id"]})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "unchecked" and body["reason"] == "no provider connected" and body["filled"] == {}
        assert body["application"]["data"]["pan_masked"] == "XXXXX1234F" and "pan" not in body["application"]["data"]

        # Connect a vendor. Now the same PAN fills the name and age in for the customer.
        r = await client.put("/api/admin/integrations/pan", headers=admin, json={
            "provider": "custom", "enabled": True,
            "config": {"url": "https://vendor.example/pan"}, "secrets": {"api_key": "k"}})
        assert r.status_code == 200 and r.json()["state"]["health"] == "live"

        async def fake(st, pan):
            return {"_status": 200, "name": "SUNITA DEVI KUMARI", "dob": "1988-03-02"}

        monkeypatch.setattr(kyc, "_pan_custom", fake)
        r = await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "ABCDE1234F", "application_id": app["id"]})
        body = r.json()
        assert body["status"] == "verified" and body["name"] == "SUNITA DEVI KUMARI"
        assert body["filled"] == {"full_name": "Sunita Devi Kumari", "age": 38}
        assert body["application"]["data"]["full_name"] == "Sunita Devi Kumari"

        # An answer the customer already gave is never overwritten by a vendor.
        await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json={"data": {"full_name": "Sunita D"}})
        r = await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "ABCDE1234F", "application_id": app["id"]})
        assert r.json()["filled"] == {} and r.json()["application"]["data"]["full_name"] == "Sunita D"

        # The customer sees a badge and never the number; staff see it masked without the PII role.
        mine = (await client.get("/api/v1/kyc", headers=h)).json()["kyc"]
        assert mine["pan"] == {"status": "verified", "last4": "234F", "name": "SUNITA DEVI KUMARI",
                               "verified_at": mine["pan"]["verified_at"], "attempts_left": 2}
        me = (await client.get("/api/v1/me", headers=h)).json()["customer"]
        analyst = await staff(client, "analyst@creditpaisa.example")
        seen = (await client.get(f"/api/admin/customers/{me['id']}", headers=analyst)).json()["customer"]
        assert seen["kyc"]["pan"]["number"] == "XXXXX234F" and seen["kyc"]["pan"]["dob"] is None
        full = (await client.get(f"/api/admin/customers/{me['id']}", headers=admin)).json()["customer"]
        assert full["kyc"]["pan"]["number"] == "ABCDE1234F" and full["kyc"]["pan"]["dob"] == "1988-03-02"

        # Five tries a day, then the door closes until tomorrow — but the journey is untouched.
        for _ in range(2):
            assert (await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "ABCDE1234F"})).status_code == 200
        over = await client.post("/api/v1/kyc/pan", headers=h, json={"pan": "ABCDE1234F"})
        assert over.status_code == 429
        assert (await client.get(f"/api/v1/applications/{app['id']}", headers=h)).status_code == 200
    finally:
        await _reset_integration("pan")


async def test_the_lender_journey_links_reach_the_customer_and_track_themselves(client):
    """After a lender approves it sends KYC / NACH / agreement links. Ops pastes them against
    the lead, the customer sees exactly what is pending, and every tap is recorded."""
    h = await guest(client, device="device-journey-1")
    r = await client.post("/api/v1/auth/otp/request", json={"phone": "9876500042"})
    assert r.json()["dev_code"] == "123456"
    ok = (await client.post("/api/v1/auth/otp/verify", headers=h,
                            json={"phone": "9876500042", "code": "123456", "device_id": "device-journey-1"})).json()
    h = {"Authorization": f"Bearer {ok['token']}"}
    app = (await client.post("/api/v1/applications", headers=h, json={"channel": "form", "force_new": True})).json()["application"]
    await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json={"data": FULL_PROFILE})
    await client.post(f"/api/v1/applications/{app['id']}/consent", headers=h, json={"share_with_lenders": True})
    offers = (await client.post(f"/api/v1/applications/{app['id']}/submit", headers=h)).json()
    go = (await client.post(f"/api/v1/offers/{offers['offers'][0]['id']}/apply", headers=h)).json()
    click_id = go["click_id"]

    admin = await staff(client)
    # A link that is not a link is refused before it ever reaches a customer.
    bad = await client.post(f"/api/admin/clicks/{click_id}/steps", headers=admin,
                            json={"tasks": [{"kind": "kyc", "url": "javascript:alert(1)"}]})
    assert bad.status_code == 422

    saved = await client.post(f"/api/admin/clicks/{click_id}/steps", headers=admin, json={
        "tasks": [
            {"kind": "V-KYC", "url": "https://partner.example/vkyc/abc"},      # lender's own spelling
            {"kind": "eNACH", "url": "https://partner.example/nach/abc"},
            {"kind": "physical_verification", "instructions": "Our agent will visit on Tuesday."},
        ],
        "notify": True,
    })
    assert saved.status_code == 200, saved.text
    kinds = [s["kind"] for s in saved.json()["steps"]]
    assert kinds == ["video_kyc", "nach", "physical_verification"]  # normalised and ordered
    assert any(n["status"] == "sent" for n in saved.json()["notified"])

    # One message listing everything, not one per step, and it names the steps.
    async with SessionLocal() as db:
        notes = (await db.execute(select(Notification).where(Notification.template == "lender_task"))).scalars().all()
    assert len(notes) >= 1 and "Video KYC" in notes[0].body and "e-NACH" in notes[0].body

    # The customer sees it lender by lender.
    track = (await client.get(f"/api/v1/applications/{app['id']}/tracking", headers=h)).json()
    assert track["pending_count"] == 3 and len(track["lenders"]) == 1
    row = track["lenders"][0]
    assert row["pending_count"] == 3 and row["stage"]["index"] == 0
    visit = next(s for s in row["tasks"] if s["kind"] == "physical_verification")
    assert visit["open_url"] is None and not visit["needs_link"]  # a visit has no link to tap

    steps = (await client.get("/api/v1/lender-steps", headers=h)).json()
    assert steps["count"] == 3 and steps["steps"][0]["lender"]["name"]

    # Tapping the tracked link records the open and then hands over to the lender.
    vkyc = next(s for s in row["tasks"] if s["kind"] == "video_kyc")
    landing = await client.get(f"/t/{vkyc['id']}")
    assert landing.status_code == 200 and "https://partner.example/vkyc/abc" in landing.text
    after = (await client.get(f"/api/v1/applications/{app['id']}/tracking", headers=h)).json()["lenders"][0]
    assert next(s for s in after["tasks"] if s["kind"] == "video_kyc")["status"] == "opened"

    # The customer says they finished one; re-pasting that link must not reopen it.
    done = await client.post(f"/api/v1/lender-steps/{vkyc['id']}/done", headers=h)
    assert done.json()["step"]["status"] == "done"
    await client.post(f"/api/admin/clicks/{click_id}/steps", headers=admin,
                      json={"tasks": [{"kind": "video_kyc", "url": "https://partner.example/vkyc/new"}], "notify": False})
    again = (await client.get(f"/api/v1/applications/{app['id']}/tracking", headers=h)).json()["lenders"][0]
    assert next(s for s in again["tasks"] if s["kind"] == "video_kyc")["status"] == "done"
    assert again["pending_count"] == 2

    # A lender with an API pushes the same rows itself.
    slug = offers["offers"][0]["lender"]["slug"]
    pushed = await client.post(f"/api/v1/postback/{slug}?secret=dev-postback-secret", json={
        "click_id": click_id, "status": "approved",
        "tasks": [{"kind": "agreement", "url": "https://partner.example/esign/abc"}],
    })
    assert pushed.status_code == 200 and pushed.json()["steps"] == ["agreement"]
    final = (await client.get(f"/api/v1/applications/{app['id']}/tracking", headers=h)).json()["lenders"][0]
    assert final["status"] == "approved" and final["stage"]["index"] == 2
    agreement = next(s for s in final["tasks"] if s["kind"] == "agreement")
    assert agreement["status"] == "pending"

    # Staff can see where the customer is stuck without opening the app.
    detail = (await client.get(f"/api/admin/applications/{app['id']}", headers=admin)).json()
    block = next(c for c in detail["clicks"] if c["id"] == click_id)
    assert {s["kind"]: s["source"] for s in block["steps"]}["agreement"] == "postback"
    assert next(s for s in block["steps"] if s["kind"] == "video_kyc")["opened_at"]
