"""One-time passwords for phone / email login, with rate limits.

Codes are stored only as HMAC hashes. In dev mode (never in production) no SMS
is sent and `settings.otp_dev_code` is accepted, so the app can be demoed.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import utcnow
from ..i18n import t
from ..models import OtpChallenge
from ..security import mask_email, mask_phone
from .notify import dispatch


class OtpError(Exception):
    def __init__(self, code: str, message: str, status: int = 400, retry_after: int | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retry_after = retry_after


def dev_mode() -> bool:
    return settings.otp_dev_mode and not settings.is_production


def _hash(destination: str, code: str) -> str:
    return hmac.new(settings.jwt_secret.encode(), f"{destination}:{code}".encode(), hashlib.sha256).hexdigest()


def masked(destination: str) -> str:
    return mask_email(destination) if "@" in destination else mask_phone(destination)


async def request_otp(
    db: AsyncSession,
    *,
    channel: str,
    destination: str,
    purpose: str = "login",
    language: str = "hi",
    customer_id: str | None = None,
) -> dict:
    now = utcnow()
    recent = (
        await db.execute(
            select(OtpChallenge)
            .where(OtpChallenge.destination == destination, OtpChallenge.created_at >= now - timedelta(hours=1))
            .order_by(OtpChallenge.created_at.desc())
        )
    ).scalars().all()
    if len(recent) >= settings.otp_max_per_hour:
        oldest = recent[-1].created_at
        wait = int((oldest + timedelta(hours=1) - now).total_seconds()) + 1
        raise OtpError("otp_rate_limited", "Too many OTP requests. Please try again later.", 429, wait)
    if recent:
        since = (now - recent[0].created_at).total_seconds()
        if since < settings.otp_resend_seconds:
            wait = int(settings.otp_resend_seconds - since) + 1
            raise OtpError("otp_resend_wait", f"Please wait {wait} seconds before asking for a new OTP.", 429, wait)

    code = settings.otp_dev_code if dev_mode() else f"{secrets.randbelow(10**6):06d}"
    challenge = OtpChallenge(
        channel=channel,
        destination=destination,
        purpose=purpose,
        code_hash=_hash(destination, code),
        expires_at=now + timedelta(seconds=settings.otp_ttl_seconds),
    )
    db.add(challenge)

    body = t("otp", language, code=code)
    redacted = t("otp", language, code="******")
    if dev_mode():
        # Record the attempt in the outbox without contacting any provider.
        await dispatch(db, channel=channel, to=destination, template="otp", body=redacted, language=language,
                       customer_id=customer_id, stored_body=redacted)
    else:
        note = await dispatch(db, channel=channel, to=destination, template="otp", body=body, language=language,
                              customer_id=customer_id, variables={"code": code}, stored_body=redacted)
        if note.status == "failed":
            await db.commit()
            raise OtpError("otp_send_failed", "We could not send the OTP. Please try another option.", 502)
    await db.flush()
    return {
        "challenge_id": challenge.id,
        "channel": channel,
        "destination_masked": masked(destination),
        "expires_in": settings.otp_ttl_seconds,
        "resend_in": settings.otp_resend_seconds,
        "dev_code": code if dev_mode() else None,
    }


async def verify_otp(db: AsyncSession, *, destination: str, code: str) -> OtpChallenge:
    now = utcnow()
    challenge = (
        await db.execute(
            select(OtpChallenge)
            .where(OtpChallenge.destination == destination, OtpChallenge.consumed_at.is_(None))
            .order_by(OtpChallenge.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if challenge is None or challenge.expires_at < now:
        raise OtpError("otp_expired", "This OTP has expired. Please request a new one.")
    if challenge.attempts >= settings.otp_max_attempts:
        raise OtpError("otp_locked", "Too many wrong attempts. Please request a new OTP.", 429)
    challenge.attempts += 1
    code = "".join(ch for ch in (code or "") if ch.isdigit())
    if not hmac.compare_digest(challenge.code_hash, _hash(destination, code)):
        await db.commit()
        left = settings.otp_max_attempts - challenge.attempts
        raise OtpError("otp_invalid", f"Wrong OTP. {left} attempts left." if left > 0 else "Wrong OTP.")
    challenge.consumed_at = now
    return challenge
