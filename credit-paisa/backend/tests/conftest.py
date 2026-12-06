import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="cp-test-")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_tmp}/test.db"
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["OTP_DEV_MODE"] = "true"
os.environ["ANTHROPIC_API_KEY"] = ""

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.db import SessionLocal, create_all  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_if_empty  # noqa: E402
from app.services import agent  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
async def database():
    await create_all()
    async with SessionLocal() as db:
        await seed_if_empty(db)
    agent.set_claude_client(None)  # rules engine unless a test injects a fake Claude client
    yield


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def guest(client, device="dev-" + "x" * 8, lang="en"):
    r = await client.post("/api/v1/auth/guest", json={"device_id": device, "language": lang})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def staff(client, email="admin@creditpaisa.example"):
    r = await client.post("/api/admin/auth/login", json={"email": email, "password": "Demo@12345"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


FULL_PROFILE = {
    "loan_purpose": "business", "loan_amount": 150000, "full_name": "Sunita Devi", "age": 38, "pincode": "302001",
    "employment_type": "business_owner", "business_type": "kirana_retail", "work_years": 6, "monthly_income": 45000,
    "existing_emi": 0, "credit_score_range": "700_749", "gender": "female",
}
