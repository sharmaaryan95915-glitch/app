"""Outbound notifications: SMS, WhatsApp, email and push, written to an outbox.

Every message is stored in `notifications` (the admin "Outbox"), then handed to
the configured provider. Providers default to "console" (log only) so the app
runs locally without accounts. Production setup:

* SMS: MSG91 Flow API. Indian SMS needs TRAI DLT-registered templates; the
  template's variables must be named like the keys passed here (name, link, otp).
* WhatsApp: Meta WhatsApp Cloud API with pre-approved templates. The customer
  must have opted in to WhatsApp (consents.whatsapp).
* Email: any SMTP server (SES, SendGrid, Zoho...).
* Push: Expo push service (the mobile app registers an Expo push token).
"""

from __future__ import annotations

import asyncio
import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from html import escape
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import utcnow
from ..i18n import EMAIL_SUBJECTS, t
from ..models import Customer, Notification, new_id

log = logging.getLogger("creditpaisa.notify")

WA_LANGS = {"en", "hi", "bn", "mr", "te", "ta", "gu", "kn", "ml", "pa"}
WA_TEMPLATE_PARAMS: dict[str, list[str]] = {
    "otp": ["code"],
    "resume_1": ["name", "link"],
    "resume_2": ["name", "link"],
    "resume_3": ["name", "link"],
    "offers_ready": ["name", "count", "amount", "link"],
    "ticket_update": ["ref"],
}
PUSH_TITLES = {
    "resume_1": "Your loan application is waiting",
    "resume_2": "Lenders are waiting for you",
    "resume_3": "Last reminder",
    "offers_ready": "Your loan offers are ready",
    "ticket_update": "Update on your request",
    "staff_reply": "New message from Credit Paisa",
}


@dataclass
class SendResult:
    status: str  # sent | failed | skipped
    provider: str
    provider_ref: str | None = None
    error: str | None = None


def intl_phone(phone: str) -> str:
    digits = "".join(ch for ch in phone if ch.isdigit())
    return digits if len(digits) > 10 else f"91{digits}"


# ---------------------------------------------------------------- providers
async def _send_sms(to: str, body: str, template: str, variables: dict[str, Any]) -> SendResult:
    if settings.sms_provider != "msg91":
        log.info("[sms:console] to=%s template=%s body=%s", to, template, body)
        return SendResult("sent", "console")
    template_id = settings.msg91_otp_template_id if template == "otp" else settings.msg91_resume_template_id
    if not (settings.msg91_auth_key and template_id):
        return SendResult("failed", "msg91", error="MSG91 auth key or DLT template id not configured")
    recipient = {"mobiles": intl_phone(to), **{k: str(v) for k, v in variables.items()}}
    if template == "otp":
        recipient["otp"] = str(variables.get("code", ""))
    payload = {"template_id": template_id, "short_url": "0", "recipients": [recipient]}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(
                "https://control.msg91.com/api/v5/flow",
                json=payload,
                headers={"authkey": settings.msg91_auth_key, "accept": "application/json"},
            )
        if r.status_code >= 400:
            return SendResult("failed", "msg91", error=f"HTTP {r.status_code}: {r.text[:200]}")
        data = r.json() if r.content else {}
        if data.get("type") == "error":
            return SendResult("failed", "msg91", error=str(data.get("message"))[:300])
        return SendResult("sent", "msg91", provider_ref=str(data.get("message") or "")[:120])
    except httpx.HTTPError as e:
        return SendResult("failed", "msg91", error=f"{type(e).__name__}: {e}"[:300])


async def _send_whatsapp(to: str, template: str, language: str, variables: dict[str, Any], body: str) -> SendResult:
    if settings.whatsapp_provider != "meta":
        log.info("[whatsapp:console] to=%s template=%s body=%s", to, template, body)
        return SendResult("sent", "console")
    if not (settings.meta_wa_token and settings.meta_wa_phone_number_id):
        return SendResult("failed", "meta", error="WhatsApp Cloud API token / phone number id not configured")
    if template == "otp":
        name = settings.meta_wa_otp_template
    elif template.startswith("resume_"):
        name = settings.meta_wa_resume_template
    else:
        name = template
    params = [{"type": "text", "text": str(variables.get(k, ""))} for k in WA_TEMPLATE_PARAMS.get(template, [])]
    components: list[dict[str, Any]] = [{"type": "body", "parameters": params}] if params else []
    if template == "otp":  # authentication templates carry the code in the copy-code button too
        components.append(
            {"type": "button", "sub_type": "url", "index": "0",
             "parameters": [{"type": "text", "text": str(variables.get("code", ""))}]}
        )
    payload = {
        "messaging_product": "whatsapp",
        "to": intl_phone(to),
        "type": "template",
        "template": {"name": name, "language": {"code": language if language in WA_LANGS else "en"},
                     "components": components},
    }
    url = f"https://graph.facebook.com/{settings.meta_graph_version}/{settings.meta_wa_phone_number_id}/messages"
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(url, json=payload, headers={"Authorization": f"Bearer {settings.meta_wa_token}"})
        if r.status_code >= 400:
            return SendResult("failed", "meta", error=f"HTTP {r.status_code}: {r.text[:200]}")
        msgs = r.json().get("messages") or [{}]
        return SendResult("sent", "meta", provider_ref=msgs[0].get("id"))
    except httpx.HTTPError as e:
        return SendResult("failed", "meta", error=f"{type(e).__name__}: {e}"[:300])


def _email_html(body: str, link: str | None) -> str:
    button = (
        f'<p style="margin:28px 0"><a href="{escape(link)}" style="background:#FF7A1A;color:#fff;'
        f'padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:700">Continue</a></p>'
        if link else ""
    )
    return (
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#14213D">'
        '<div style="font-size:22px;font-weight:800;color:#0B2A6F">Credit <span style="color:#FF7A1A">Paisa</span></div>'
        f'<p style="font-size:16px;line-height:1.5;margin-top:20px">{escape(body)}</p>{button}'
        '<p style="font-size:12px;color:#6B7280;margin-top:32px">Credit Paisa never asks for OTP, PIN or any fee. '
        'You received this because you started a loan application. Reply STOP to unsubscribe.</p></div>'
    )


def _smtp_send(to: str, subject: str, body: str, link: str | None) -> None:
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body + (f"\n\n{link}" if link else ""))
    msg.add_alternative(_email_html(body, link), subtype="html")
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password or "")
        smtp.send_message(msg)


async def _send_email(to: str, subject: str, body: str, link: str | None) -> SendResult:
    if settings.email_provider != "smtp":
        log.info("[email:console] to=%s subject=%s body=%s", to, subject, body)
        return SendResult("sent", "console")
    if not settings.smtp_host:
        return SendResult("failed", "smtp", error="SMTP host not configured")
    try:
        await asyncio.to_thread(_smtp_send, to, subject, body, link)
        return SendResult("sent", "smtp")
    except (smtplib.SMTPException, OSError) as e:
        return SendResult("failed", "smtp", error=f"{type(e).__name__}: {e}"[:300])


async def _send_push(token: str, title: str, body: str, link: str | None) -> SendResult:
    if settings.push_provider != "expo":
        log.info("[push:console] to=%s title=%s body=%s", token[:24], title, body)
        return SendResult("sent", "console")
    message = {"to": token, "title": title, "body": body, "sound": "default", "data": {"url": link} if link else {}}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post("https://exp.host/--/api/v2/push/send", json=message,
                                  headers={"accept": "application/json"})
        if r.status_code >= 400:
            return SendResult("failed", "expo", error=f"HTTP {r.status_code}: {r.text[:200]}")
        data = r.json().get("data") or {}
        if isinstance(data, list):
            data = data[0] if data else {}
        if data.get("status") == "error":
            return SendResult("failed", "expo", error=str(data.get("message"))[:300])
        return SendResult("sent", "expo", provider_ref=data.get("id"))
    except httpx.HTTPError as e:
        return SendResult("failed", "expo", error=f"{type(e).__name__}: {e}"[:300])


# ---------------------------------------------------------------- outbox
async def dispatch(
    db: AsyncSession,
    *,
    channel: str,
    to: str,
    template: str,
    body: str,
    subject: str | None = None,
    link: str | None = None,
    customer_id: str | None = None,
    application_id: str | None = None,
    language: str = "hi",
    variables: dict[str, Any] | None = None,
    stored_body: str | None = None,
    notification_id: str | None = None,
) -> Notification:
    """Send one message and record it. `stored_body` replaces secrets (OTP) in the outbox copy."""
    note = Notification(
        id=notification_id or new_id(),
        customer_id=customer_id,
        application_id=application_id,
        channel=channel,
        template=template,
        language=language,
        to=to,
        subject=subject,
        body=stored_body or body,
        link=link,
        status="queued",
    )
    db.add(note)
    variables = variables or {}
    if channel == "sms":
        result = await _send_sms(to, body, template, variables)
    elif channel == "whatsapp":
        result = await _send_whatsapp(to, template, language, variables, body)
    elif channel == "email":
        result = await _send_email(to, subject or EMAIL_SUBJECTS.get(template, "Credit Paisa"), body, link)
    elif channel == "push":
        result = await _send_push(to, PUSH_TITLES.get(template, "Credit Paisa"), body, link)
    else:
        result = SendResult("failed", "none", error=f"unknown channel {channel}")
    note.status = result.status
    note.provider = result.provider
    note.provider_ref = result.provider_ref
    note.error = result.error
    if result.status == "sent":
        note.sent_at = utcnow()
    return note


def reachable_channels(customer: Customer, wanted: list[str] | None = None) -> list[str]:
    """Channels we can use for this customer, in priority order."""
    wanted = wanted or ["push", "whatsapp", "sms", "email"]
    consents = customer.consents or {}
    out: list[str] = []
    for ch in wanted:
        if ch == "push" and customer.push_token:
            out.append(ch)
        elif ch == "whatsapp" and customer.phone and customer.phone_verified and consents.get("whatsapp", {}).get("granted"):
            out.append(ch)
        elif ch == "sms" and customer.phone and customer.phone_verified:
            out.append(ch)
        elif ch == "email" and customer.email:
            out.append(ch)
    # One phone channel is enough: prefer WhatsApp when the customer opted in.
    if "whatsapp" in out and "sms" in out:
        out.remove("sms")
    return out


def destination(customer: Customer, channel: str) -> str | None:
    if channel in ("sms", "whatsapp"):
        return customer.phone
    if channel == "email":
        return customer.email
    if channel == "push":
        return customer.push_token
    return None


async def notify_customer(
    db: AsyncSession,
    customer: Customer,
    template: str,
    *,
    params: dict[str, Any],
    link_builder=None,
    application_id: str | None = None,
    channels: list[str] | None = None,
) -> list[Notification]:
    """Send a templated message on every reachable channel (body text from i18n)."""
    sent: list[Notification] = []
    lang = customer.language or "hi"
    for ch in reachable_channels(customer, channels):
        to = destination(customer, ch)
        if not to:
            continue
        nid = new_id()
        link = link_builder(nid) if link_builder else params.get("link")
        variables = {**params, "link": link} if link else dict(params)
        body = t(template, lang, **variables)
        note = await dispatch(
            db, channel=ch, to=to, template=template, body=body, link=link, customer_id=customer.id,
            application_id=application_id, language=lang, variables=variables, notification_id=nid,
        )
        sent.append(note)
    return sent
