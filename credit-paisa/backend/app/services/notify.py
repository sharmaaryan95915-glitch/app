"""Outbound notifications: SMS, WhatsApp, email and push, written to an outbox.

Every message is stored in `notifications` (the admin "Outbox"), then handed to whichever
provider is wired into that channel in **Admin > Integrations**. Nothing here reads an API key
directly: the key, the provider and the on/off switch all come from `integrations.state()`, and
every real call goes through `integrations.guard()` so that

* turning a channel off, or a provider breaking, never raises into the journey — the message is
  recorded as `skipped` and the customer is reached on another channel instead;
* five failures in a row pause the channel automatically, so one dead vendor does not cost every
  customer a 10-second timeout.

With nothing connected a channel falls back to `console`: the message is written to the log and
the outbox, which is how the app runs locally with no accounts purchased.

Production notes that are easy to miss:

* Indian SMS needs TRAI **DLT-registered templates**; the template's variables must be named like
  the keys passed here (name, link, otp).
* WhatsApp business-initiated messages need **pre-approved templates**, and the customer must have
  opted in (`consents.whatsapp`).
"""

from __future__ import annotations

import asyncio
import json
import logging
import smtplib
from collections.abc import Awaitable, Callable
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
from . import integrations as ix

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
    "lender_task": "A lender needs one more step from you",
}


@dataclass
class SendResult:
    status: str  # sent | failed | skipped
    provider: str
    provider_ref: str | None = None
    error: str | None = None
    status_code: int | None = None


class _ProviderError(RuntimeError):
    """A vendor accepted the request but rejected the message. Counts towards the breaker."""

    def __init__(self, result: SendResult):
        self.result = result
        super().__init__(result.error or "send failed")


def intl_phone(phone: str) -> str:
    digits = "".join(ch for ch in phone if ch.isdigit())
    return digits if len(digits) > 10 else f"91{digits}"


async def _via(
    db: AsyncSession,
    key: str,
    customer_id: str | None,
    send: Callable[[ix.State], Awaitable[SendResult]],
    console: Callable[[], None],
) -> SendResult:
    """Run one send through the integration guard, and decide what "off" means for a message.

    * Nothing connected -> the console stub: logged, and recorded as sent, so development works.
    * Switched off, unconfigured or paused -> `skipped`, with the reason on the outbox row. The
      caller picks another channel; the customer still hears from us.
    * The vendor rejected it -> `failed`, and the failure counts towards the breaker.
    """
    try:
        async with ix.guard(db, key, "send", customer_id) as call:
            result = await send(call.state)
            call.status_code = result.status_code
            if result.status != "sent":
                raise _ProviderError(result)
            return result
    except ix.Skipped as e:
        if e.state is None or e.state.provider == "console":
            console()
            return SendResult("sent", "console")
        return SendResult("skipped", e.state.provider, error=e.reason)
    except _ProviderError as e:
        return e.result
    except httpx.HTTPError as e:
        return SendResult("failed", "unknown", error=f"{type(e).__name__}: {e}"[:300])


# ---------------------------------------------------------------- SMS
async def _sms_msg91(st: ix.State, to: str, template: str, variables: dict[str, Any]) -> SendResult:
    template_id = st.get("otp_template_id") if template == "otp" else st.get("resume_template_id")
    if not template_id:
        return SendResult("failed", "msg91", error=f"No DLT template id configured for '{template}'")
    recipient = {"mobiles": intl_phone(to), **{k: str(v) for k, v in variables.items()}}
    if template == "otp":
        recipient["otp"] = str(variables.get("code", ""))
    payload = {"template_id": template_id, "short_url": "0", "recipients": [recipient]}
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post("https://control.msg91.com/api/v5/flow", json=payload,
                              headers={"authkey": str(st.get("auth_key")), "accept": "application/json"})
    if r.status_code >= 400:
        return SendResult("failed", "msg91", error=f"HTTP {r.status_code}: {r.text[:200]}", status_code=r.status_code)
    data = r.json() if r.content else {}
    if data.get("type") == "error":
        return SendResult("failed", "msg91", error=str(data.get("message"))[:300], status_code=r.status_code)
    return SendResult("sent", "msg91", provider_ref=str(data.get("message") or "")[:120], status_code=r.status_code)


async def _sms_twilio(st: ix.State, to: str, body: str) -> SendResult:
    sid = str(st.get("account_sid"))
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
            data={"From": str(st.get("from_number")), "To": f"+{intl_phone(to)}", "Body": body},
            auth=(sid, str(st.get("auth_token"))),
        )
    if r.status_code >= 400:
        return SendResult("failed", "twilio", error=f"HTTP {r.status_code}: {r.text[:200]}", status_code=r.status_code)
    return SendResult("sent", "twilio", provider_ref=r.json().get("sid"), status_code=r.status_code)


async def _send_sms(db: AsyncSession, to: str, body: str, template: str, variables: dict[str, Any],
                    customer_id: str | None) -> SendResult:
    async def send(st: ix.State) -> SendResult:
        if st.provider == "msg91":
            return await _sms_msg91(st, to, template, variables)
        if st.provider == "twilio":
            return await _sms_twilio(st, to, body)
        return SendResult("failed", st.provider, error=f"No adapter for SMS provider '{st.provider}'")

    return await _via(db, "sms", customer_id, send,
                      lambda: log.info("[sms:console] to=%s template=%s body=%s", to, template, body))


# ---------------------------------------------------------------- WhatsApp
async def _wa_meta(st: ix.State, to: str, template: str, language: str, variables: dict[str, Any]) -> SendResult:
    if template == "otp":
        name = st.get("otp_template", settings.meta_wa_otp_template)
    elif template.startswith("resume_"):
        name = st.get("resume_template", settings.meta_wa_resume_template)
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
    url = f"https://graph.facebook.com/{settings.meta_graph_version}/{st.get('phone_number_id')}/messages"
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post(url, json=payload, headers={"Authorization": f"Bearer {st.get('token')}"})
    if r.status_code >= 400:
        return SendResult("failed", "meta", error=f"HTTP {r.status_code}: {r.text[:200]}", status_code=r.status_code)
    msgs = r.json().get("messages") or [{}]
    return SendResult("sent", "meta", provider_ref=msgs[0].get("id"), status_code=r.status_code)


async def _wa_gupshup(st: ix.State, to: str, body: str) -> SendResult:
    form = {
        "channel": "whatsapp",
        "source": str(st.get("source_number")),
        "destination": intl_phone(to),
        "src.name": str(st.get("app_name")),
        "message": json.dumps({"type": "text", "text": body}),
    }
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post("https://api.gupshup.io/wa/api/v1/msg", data=form,
                              headers={"apikey": str(st.get("api_key"))})
    if r.status_code >= 400:
        return SendResult("failed", "gupshup", error=f"HTTP {r.status_code}: {r.text[:200]}",
                          status_code=r.status_code)
    return SendResult("sent", "gupshup", provider_ref=(r.json() or {}).get("messageId"), status_code=r.status_code)


async def _send_whatsapp(db: AsyncSession, to: str, template: str, language: str, variables: dict[str, Any],
                         body: str, customer_id: str | None) -> SendResult:
    async def send(st: ix.State) -> SendResult:
        if st.provider == "meta":
            return await _wa_meta(st, to, template, language, variables)
        if st.provider == "gupshup":
            return await _wa_gupshup(st, to, body)
        return SendResult("failed", st.provider, error=f"No adapter for WhatsApp provider '{st.provider}'")

    return await _via(db, "whatsapp", customer_id, send,
                      lambda: log.info("[whatsapp:console] to=%s template=%s body=%s", to, template, body))


# ---------------------------------------------------------------- email
def _email_html(body: str, link: str | None) -> str:
    """The HTML part. The logo is loaded from PUBLIC_BASE_URL; most clients block images by
    default, so the wordmark is also written in text underneath and the alt text carries it."""
    button = (
        f'<p style="margin:28px 0"><a href="{escape(link)}" style="background:#178A0E;color:#fff;'
        f'padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:700">Continue</a></p>'
        if link else ""
    )
    logo = f"{settings.public_base_url.rstrip('/')}/static/logo-full.png"
    return (
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#10243F">'
        f'<img src="{escape(logo)}" alt="Credit Paisa" width="240" '
        'style="display:block;width:240px;max-width:70%;height:auto">'
        '<div style="font-size:12px;color:#55637A;margin-top:6px">Loans Made Easy, Dreams Made Possible</div>'
        f'<p style="font-size:16px;line-height:1.5;margin-top:20px">{escape(body)}</p>{button}'
        '<p style="font-size:12px;color:#6B7280;margin-top:32px">Credit Paisa never asks for OTP, PIN or any fee. '
        'You received this because you started a loan application. Reply STOP to unsubscribe.</p></div>'
    )


def _smtp_send(st: ix.State, to: str, subject: str, body: str, link: str | None) -> None:
    msg = EmailMessage()
    msg["From"] = str(st.get("from_address", settings.smtp_from))
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body + (f"\n\n{link}" if link else ""))
    msg.add_alternative(_email_html(body, link), subtype="html")
    with smtplib.SMTP(str(st.get("host")), int(st.get("port", 587) or 587), timeout=15) as smtp:
        smtp.starttls()
        if st.get("user"):
            smtp.login(str(st.get("user")), str(st.get("password") or ""))
        smtp.send_message(msg)


async def _send_email(db: AsyncSession, to: str, subject: str, body: str, link: str | None,
                      customer_id: str | None) -> SendResult:
    async def send(st: ix.State) -> SendResult:
        if st.provider != "smtp":
            return SendResult("failed", st.provider, error=f"No adapter for email provider '{st.provider}'")
        try:
            await asyncio.to_thread(_smtp_send, st, to, subject, body, link)
        except (smtplib.SMTPException, OSError) as e:
            return SendResult("failed", "smtp", error=f"{type(e).__name__}: {e}"[:300])
        return SendResult("sent", "smtp")

    return await _via(db, "email", customer_id, send,
                      lambda: log.info("[email:console] to=%s subject=%s body=%s", to, subject, body))


# ---------------------------------------------------------------- push
async def _push_expo(st: ix.State, token: str, title: str, body: str, link: str | None) -> SendResult:
    message = {"to": token, "title": title, "body": body, "sound": "default", "data": {"url": link} if link else {}}
    headers = {"accept": "application/json"}
    if st.get("access_token"):
        headers["Authorization"] = f"Bearer {st.get('access_token')}"
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post("https://exp.host/--/api/v2/push/send", json=message, headers=headers)
    if r.status_code >= 400:
        return SendResult("failed", "expo", error=f"HTTP {r.status_code}: {r.text[:200]}", status_code=r.status_code)
    data = r.json().get("data") or {}
    if isinstance(data, list):
        data = data[0] if data else {}
    if data.get("status") == "error":
        return SendResult("failed", "expo", error=str(data.get("message"))[:300], status_code=r.status_code)
    return SendResult("sent", "expo", provider_ref=data.get("id"), status_code=r.status_code)


async def _send_push(db: AsyncSession, token: str, title: str, body: str, link: str | None,
                     customer_id: str | None) -> SendResult:
    async def send(st: ix.State) -> SendResult:
        if st.provider == "expo":
            return await _push_expo(st, token, title, body, link)
        return SendResult("failed", st.provider, error=f"No adapter for push provider '{st.provider}'")

    return await _via(db, "push", customer_id, send,
                      lambda: log.info("[push:console] to=%s title=%s body=%s", token[:24], title, body))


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
        result = await _send_sms(db, to, body, template, variables, customer_id)
    elif channel == "whatsapp":
        result = await _send_whatsapp(db, to, template, language, variables, body, customer_id)
    elif channel == "email":
        subj = subject or EMAIL_SUBJECTS.get(template, "Credit Paisa")
        result = await _send_email(db, to, subj, body, link, customer_id)
    elif channel == "push":
        result = await _send_push(db, to, PUSH_TITLES.get(template, "Credit Paisa"), body, link, customer_id)
    else:
        result = SendResult("failed", "none", error=f"unknown channel {channel}")
    note.status = result.status
    note.provider = result.provider
    note.provider_ref = result.provider_ref
    note.error = result.error
    if result.status == "sent":
        note.sent_at = utcnow()
    return note


def reachable_channels(customer: Customer, wanted: list[str] | None = None,
                       allowed: set[str] | None = None) -> list[str]:
    """Channels we can use for this customer, in priority order.

    `allowed` is the set of channels whose provider can actually deliver right now (see
    `channels_for`). It is applied before the WhatsApp/SMS preference, so a customer who opted
    into WhatsApp still gets an SMS while WhatsApp is switched off.
    """
    wanted = wanted or ["push", "whatsapp", "sms", "email"]
    consents = customer.consents or {}
    out: list[str] = []
    for ch in wanted:
        if allowed is not None and ch not in allowed:
            continue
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


async def channels_for(db: AsyncSession, customer: Customer, wanted: list[str] | None = None) -> list[str]:
    """`reachable_channels`, narrowed to the channels that are switched on and working."""
    return reachable_channels(customer, wanted, allowed=await ix.usable_keys(db))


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
    """Send a templated message on every reachable, working channel (body text from i18n)."""
    sent: list[Notification] = []
    lang = customer.language or "hi"
    for ch in await channels_for(db, customer, channels):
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
