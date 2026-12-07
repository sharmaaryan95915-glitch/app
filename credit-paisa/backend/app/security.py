"""Tokens, password hashing and FastAPI auth dependencies (customers + staff RBAC)."""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .db import get_db, utcnow
from .models import Customer, StaffUser

ALGO = "HS256"
bearer = HTTPBearer(auto_error=False)

# Role -> permissions. "*" means everything.
ROLE_PERMISSIONS: dict[str, set[str]] = {
    "super_admin": {"*"},
    "admin": {"*"},
    "ops_manager": {
        "dashboard", "applications", "applications:write", "customers", "customers:write", "pii",
        "dropoffs", "nudges", "lenders", "tickets", "tickets:write", "conversations",
        "conversations:write", "notifications", "exports", "audit", "integrations",
        "leads", "leads:work", "leads:assign",
    },
    "lender_manager": {"dashboard", "lenders", "lenders:write", "applications", "exports"},
    "support_agent": {
        "dashboard", "applications", "customers", "tickets", "tickets:write", "conversations",
        "conversations:write", "dropoffs", "nudges",
    },
    "analyst": {"dashboard", "applications", "customers", "dropoffs", "lenders", "exports"},
    # Tele-sales. Sees the leads assigned to them and the customer's phone number, and nothing
    # that would let them change an application or a lender.
    "telecaller": {
        "dashboard", "leads", "leads:work", "pii", "applications", "customers", "nudges",
    },
}
ROLES = list(ROLE_PERMISSIONS)


def has_perm(role: str, perm: str) -> bool:
    perms = ROLE_PERMISSIONS.get(role, set())
    return "*" in perms or perm in perms


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode()[:72], hashed.encode())
    except ValueError:
        return False


def create_token(subject: str, kind: str, extra: dict | None = None) -> str:
    lifetime = timedelta(days=settings.customer_token_days) if kind == "customer" else timedelta(hours=settings.staff_token_hours)
    now = utcnow()
    payload = {"sub": subject, "typ": kind, "iat": int(now.timestamp()), "exp": int((now + lifetime).timestamp())}
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from None


async def optional_customer(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Customer | None:
    if not creds:
        return None
    payload = decode_token(creds.credentials)
    if payload.get("typ") != "customer":
        return None
    customer = await db.get(Customer, payload["sub"])
    if customer is None or customer.status != "active":
        return None
    return customer


async def current_customer(customer: Annotated[Customer | None, Depends(optional_customer)]) -> Customer:
    if customer is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login required")
    return customer


async def current_staff(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StaffUser:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Staff login required")
    payload = decode_token(creds.credentials)
    if payload.get("typ") != "staff":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Staff login required")
    staff = await db.get(StaffUser, payload["sub"])
    if staff is None or not staff.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account disabled")
    return staff


def require(perm: str):
    async def dep(staff: Annotated[StaffUser, Depends(current_staff)]) -> StaffUser:
        if not has_perm(staff.role, perm):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Your role cannot access '{perm}'")
        return staff

    return dep


def client_ip(request: Request) -> str | None:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else None


def mask_phone(phone: str | None) -> str | None:
    if not phone:
        return phone
    return phone[:2] + "X" * max(0, len(phone) - 4) + phone[-2:]


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return email
    user, domain = email.split("@", 1)
    return (user[:2] + "***@" + domain) if len(user) > 2 else ("***@" + domain)
