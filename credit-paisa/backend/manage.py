"""Operator commands for a running Credit Paisa server.

Run them inside the API container, from the project folder on the server:

    docker compose -f docker-compose.prod.yml exec backend python manage.py staff
    docker compose -f docker-compose.prod.yml exec backend python manage.py reset-password you@example.com
    docker compose -f docker-compose.prod.yml exec backend python manage.py add-staff "Your Name" you@example.com super_admin

Locked out of the console? `reset-password` is the way back in. It prints a new
password; change it in Staff & roles once you are signed in.
"""

from __future__ import annotations

import asyncio
import secrets
import sys

from sqlalchemy import select

from app.db import SessionLocal, create_all
from app.models import StaffUser
from app.security import ROLES, hash_password

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"


def new_password() -> str:
    """Twelve characters, no letters that are easy to confuse out loud."""
    return "".join(secrets.choice(ALPHABET) for _ in range(12))


async def list_staff() -> int:
    async with SessionLocal() as db:
        rows = (await db.execute(select(StaffUser).order_by(StaffUser.created_at))).scalars().all()
    if not rows:
        print("No staff accounts yet. Add one with:  python manage.py add-staff \"Your Name\" you@example.com super_admin")
        return 0
    width = max(len(s.email) for s in rows)
    print(f"{'EMAIL'.ljust(width)}  {'ROLE'.ljust(15)}  SIGN IN  NAME")
    for s in rows:
        print(f"{s.email.ljust(width)}  {s.role.ljust(15)}  {'yes' if s.is_active else 'no ':<7}  {s.name}")
    return 0


async def reset_password(email: str, password: str | None) -> int:
    password = password or new_password()
    if len(password) < 8:
        print("A password needs at least 8 characters.")
        return 1
    async with SessionLocal() as db:
        member = (await db.execute(select(StaffUser).where(StaffUser.email == email.lower()))).scalars().first()
        if member is None:
            print(f"No staff account with the email {email}. Run `python manage.py staff` to see the list.")
            return 1
        member.password_hash = hash_password(password)
        member.is_active = True
        await db.commit()
    print(f"\nPassword reset for {email}\n\n    {password}\n\nSign in with it, then change it in Staff & roles.\n")
    return 0


async def add_staff(name: str, email: str, role: str) -> int:
    if role not in ROLES:
        print(f"'{role}' is not a role. Pick one of: {', '.join(ROLES)}")
        return 1
    password = new_password()
    async with SessionLocal() as db:
        exists = (await db.execute(select(StaffUser).where(StaffUser.email == email.lower()))).scalars().first()
        if exists is not None:
            print(f"{email} already exists. To give them a new password:\n    python manage.py reset-password {email}")
            return 1
        db.add(StaffUser(name=name, email=email.lower(), password_hash=hash_password(password), role=role))
        await db.commit()
    print(f"\nAdded {name} <{email}> as {role}\n\n    {password}\n\nGive them that password in person, not by email.\n")
    return 0


async def main(argv: list[str]) -> int:
    await create_all()
    match argv:
        case ["staff"]:
            return await list_staff()
        case ["reset-password", email]:
            return await reset_password(email, None)
        case ["reset-password", email, password]:
            return await reset_password(email, password)
        case ["add-staff", name, email, role]:
            return await add_staff(name, email, role)
        case _:
            print(__doc__)
            return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main(sys.argv[1:])))
