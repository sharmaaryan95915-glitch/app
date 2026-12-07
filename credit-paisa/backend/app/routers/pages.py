"""Small server-rendered pages: the resume-journey landing page behind every
reminder link, and the public legal pages (privacy, terms, partner lenders)."""

from __future__ import annotations

import json
from html import escape
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_db, utcnow
from ..models import Application, Customer, Lender, LenderTask, Notification
from ..schemas import ResumeIn
from ..security import create_token, mask_email, mask_phone
from ..serializers import application_self, customer_self
from ..services import lender_tasks as lt
from ..services.common import all_settings, log_event

router = APIRouter(tags=["pages"])
DB = Annotated[AsyncSession, Depends(get_db)]

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{title} · Credit Paisa</title>
<style>
:root{{--ink:#00357F;--green:#178A0E;--green-dark:#0F6A0A;--accent:#F05000;--bg:#F4F8FC;--muted:#55637A}}
*{{box-sizing:border-box}}body{{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;
background:var(--bg);color:#10243F}}main{{max-width:560px;margin:auto;padding:28px 20px 48px}}
.brand{{display:block;width:min(260px,72%);height:auto}}
.tag{{color:var(--muted);font-size:13px;margin-top:8px}}.card{{background:#fff;border-radius:20px;padding:22px;
margin-top:22px;box-shadow:0 6px 24px rgba(0,53,127,.09)}}h1{{font-size:22px;margin:0 0 8px}}
.bar{{height:10px;border-radius:9px;background:#E1E9F3;overflow:hidden;margin:16px 0 6px}}
.bar i{{display:block;height:100%;background:linear-gradient(90deg,var(--green),#4FA200)}}
.btn{{display:block;text-align:center;padding:16px;border-radius:14px;font-weight:700;text-decoration:none;
margin-top:14px;font-size:17px}}.primary{{background:var(--green);color:#fff}}.ghost{{border:2px solid var(--ink);color:var(--ink)}}
.muted{{color:var(--muted);font-size:13px;line-height:1.5}}table{{width:100%;border-collapse:collapse;font-size:14px}}
td,th{{text-align:left;padding:10px 6px;border-bottom:1px solid #E6ECF4}}p{{line-height:1.55}}
</style></head><body><main><img class="brand" src="/static/logo-full.png" alt="Credit Paisa"
width="1200" height="480">
<div class="tag">Built for Bharat · Think for India · Scale for Hindustan</div>{body}
<p class="muted" style="margin-top:28px">Credit Paisa never asks for OTP, PIN or any fee. Loans are given by RBI-regulated
partner banks and NBFCs.</p></main>{script}</body></html>"""


def page(title: str, body: str, script: str = "") -> HTMLResponse:
    return HTMLResponse(PAGE.format(title=escape(title), body=body, script=script))


@router.get("/r/{token}", response_class=HTMLResponse, include_in_schema=False)
async def resume_landing(token: str, db: DB, n: str | None = None) -> HTMLResponse:
    app = (await db.execute(select(Application).where(Application.resume_token == token))).scalar_one_or_none()
    if app is None:
        return page("Link expired", '<div class="card"><h1>This link is not valid</h1>'
                    '<p>Open the Credit Paisa app to start or continue your application.</p>'
                    f'<a class="btn primary" href="{escape(settings.play_store_url)}">Get the app</a></div>')
    if n:
        note = await db.get(Notification, n)
        if note is not None and note.application_id == app.id and note.clicked_at is None:
            note.clicked_at = utcnow()
            await log_event(db, app, "nudge_clicked", payload={"channel": note.channel, "template": note.template})
            await db.commit()
    deep = f"{settings.app_scheme}://resume/{token}"
    intent = (f"intent://resume/{quote(token)}#Intent;scheme={settings.app_scheme};package=in.creditpaisa.app;"
              f"S.browser_fallback_url={quote(settings.play_store_url, safe='')};end")
    expired = app.status == "expired"
    done = app.status not in ("draft", "in_progress")
    headline = ("Your offers are ready" if app.status == "offers_ready"
                else "This application has expired" if expired
                else "Your application is with the lender" if done
                else "Continue your loan application")
    body = (
        f'<div class="card"><h1>{headline}</h1>'
        f'<div class="muted">Application {escape(app.ref_no)}</div>'
        f'<div class="bar"><i style="width:{int(app.progress_pct)}%"></i></div>'
        f'<div class="muted">{int(app.progress_pct)}% complete · takes about 2 minutes to finish</div>'
        f'<a class="btn primary" id="open" href="{escape(deep)}">Open in Credit Paisa app</a>'
        f'<a class="btn ghost" href="{escape(settings.play_store_url)}">Don\'t have the app? Install</a>'
        '<p class="muted">Speak in your own language, Saathi will fill the form for you.</p></div>'
    )
    script = (
        "<script>(function(){var a=/android/i.test(navigator.userAgent);"
        f"var u=a?{json.dumps(intent)}:{json.dumps(deep)};document.getElementById('open').href=u;"
        "setTimeout(function(){window.location.href=u;},400);})();</script>"
    )
    return page("Continue your application", body, script)


@router.post("/api/v1/resume/{token}")
async def resume_exchange(token: str, body: ResumeIn, db: DB) -> dict:
    """Opened from a reminder link inside the app. Same device: continue straight away.
    Another device: the customer verifies an OTP sent to the phone/email on file first."""
    app = (await db.execute(select(Application).where(Application.resume_token == token))).scalar_one_or_none()
    if app is None:
        raise HTTPException(404, "This link is not valid")
    customer = await db.get(Customer, app.customer_id)
    if customer is None or customer.status != "active":
        raise HTTPException(404, "This link is not valid")
    if app.status == "expired":
        app.status = "in_progress" if app.data else "draft"
        await log_event(db, app, "reactivated")
    same_device = bool(body.device_id) and body.device_id == customer.device_id
    contactless = not (customer.phone_verified or customer.email)
    if not (same_device or contactless):
        channel = "sms" if customer.phone_verified else "email"
        await db.commit()
        return {
            "otp_required": True,
            "channel": channel,
            "destination_masked": mask_phone(customer.phone) if channel == "sms" else mask_email(customer.email),
        }
    app.resumed_count += 1
    app.last_activity_at = utcnow()
    await log_event(db, app, "resumed", payload={"via": "link"})
    await db.commit()
    return {"otp_required": False, "token": create_token(customer.id, "customer"),
            "customer": customer_self(customer), "application": application_self(app)}


# ---------------------------------------------------------------- legal
@router.get("/t/{task_id}", response_class=HTMLResponse, include_in_schema=False)
async def lender_step_landing(task_id: str, db: DB) -> HTMLResponse:
    """Behind every journey link we send. It records the tap, then hands over to the lender.

    A page rather than a bare redirect on purpose: the customer is about to leave Credit
    Paisa for a lender's own site, and should be told whose site it is before they go.
    """
    task = await db.get(LenderTask, task_id)
    if task is None:
        return page("Link not found", '<div class="card"><h1>This link is not valid</h1>'
                    '<p>Open the Credit Paisa app to see what is pending on your loan.</p>'
                    f'<a class="btn primary" href="{escape(settings.play_store_url)}">Get the app</a></div>')
    customer = await db.get(Customer, task.customer_id)
    lender = await db.get(Lender, task.lender_id)
    name = lt.title(task, customer.language if customer else "en")
    lender_name = lender.name if lender else "your lender"
    if task.status in lt.DONE_STATUSES:
        return page(name, f'<div class="card"><h1>Already done</h1><p>{escape(name)} with '
                    f'{escape(lender_name)} is complete. Nothing is pending on this step.</p></div>')
    if task.status == "pending":
        task.status = "opened"
        task.opened_at = utcnow()
        app = await db.get(Application, task.application_id)
        if app is not None:
            await log_event(db, app, "lender_step_opened", step="offers",
                            payload={"kind": task.kind, "click_id": task.click_id})
        await db.commit()
    action = (f'<a class="btn primary" href="{escape(task.url)}" rel="noopener">Continue on '
              f'{escape(lender_name)}</a>' if task.url else "")
    note = (f'<p class="muted">{escape(task.instructions)}</p>' if task.instructions else
            '<p class="muted">Credit Paisa only passes you to the lender. The lender runs this step '
            'and holds whatever you submit there.</p>')
    body = (
        f'<div class="card"><h1>{escape(name)}</h1>'
        f'<div class="muted">Asked for by {escape(lender_name)} to move your loan forward.</div>'
        f'{action}{note}'
        f'<a class="btn ghost" href="{escape(settings.play_store_url)}">See all pending steps in the app</a></div>'
    )
    return page(name, body)


@router.get("/legal/partners", response_class=HTMLResponse, include_in_schema=False)
async def partners_page(db: DB) -> HTMLResponse:
    lenders = (await db.execute(select(Lender).where(Lender.is_active.is_(True)).order_by(Lender.name))).scalars().all()
    rows = "".join(
        f"<tr><td><b>{escape(x.name)}</b><br><span class='muted'>{escape(x.lender_type)}"
        f"{' · RBI ' + escape(x.rbi_reg_no) if x.rbi_reg_no else ''}</span></td>"
        f"<td>{x.interest_min:g}% - {x.interest_max:g}% p.a.</td>"
        f"<td class='muted'>{escape(x.grievance_email or '-')}</td></tr>"
        for x in lenders
    )
    body = ('<div class="card"><h1>Our partner lenders</h1><p class="muted">Credit Paisa is a Lending Service Provider. '
            'Loans are sanctioned and disbursed only by these regulated entities.</p>'
            f'<table><tr><th>Lender</th><th>Interest</th><th>Grievance</th></tr>{rows}</table></div>')
    return page("Partner lenders", body)


@router.get("/legal/privacy", response_class=HTMLResponse, include_in_schema=False)
async def privacy_page(db: DB) -> HTMLResponse:
    g = (await all_settings(db))["grievance_officer"]
    body = (
        '<div class="card"><h1>Privacy notice</h1>'
        "<p><b>What we collect:</b> the details you give for your loan (need, amount, name, age, pincode, work, income, "
        "existing EMIs, credit score range), your mobile number or email, device and app usage data, and voice "
        "recordings only while you hold the mic (converted to text; audio is not stored).</p>"
        "<p><b>Why:</b> to show loan offers from our partner lenders, to remind you about an unfinished application, "
        "and to resolve your queries. We share your details with a lender only after you agree, and only the details "
        "the lender needs.</p>"
        "<p><b>Your rights (DPDP Act, 2023):</b> see, correct or download your data, withdraw consent, turn off "
        "reminders, and ask us to delete your account from Profile > Privacy in the app.</p>"
        f"<p><b>Grievance Officer:</b> {escape(g['name'])}, {escape(g['email'])}, {escape(g['phone'])}. "
        f"We reply within {int(g.get('response_days', 30))} days.</p>"
        '<p class="muted">Data is stored in India. Have this notice reviewed by your legal team before launch.</p></div>'
    )
    return page("Privacy", body)


@router.get("/legal/terms", response_class=HTMLResponse, include_in_schema=False)
async def terms_page() -> HTMLResponse:
    body = (
        '<div class="card"><h1>Terms of use</h1>'
        "<p>Credit Paisa is a free loan marketplace. We are not a lender. Offers shown are indicative; the lender "
        "decides final approval, amount, interest rate and charges as per its Key Fact Statement.</p>"
        "<p>We never charge you a fee, and we never ask for OTPs, PINs or passwords. Report anyone who does.</p>"
        '<p class="muted">Placeholder text - replace with terms approved by your legal team.</p></div>'
    )
    return page("Terms", body)
