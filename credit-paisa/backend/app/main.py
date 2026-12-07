"""Credit Paisa API: customer app endpoints (/api/v1), admin endpoints (/api/admin),
resume-journey landing pages (/r/...) and the reminder scheduler."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .db import SessionLocal, create_all
from .routers import applications, assistant, auth, kyc, pages, public
from .routers.admin import core as admin_core
from .routers.admin import integrations as admin_integrations
from .routers.admin import leads as admin_leads
from .routers.admin import lenders as admin_lenders
from .routers.admin import ops as admin_ops
from .seed import seed_if_empty
from .services import agent
from .services.nudges import run_due_nudges

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("creditpaisa")


async def reminder_loop() -> None:
    """Sends due resume-journey reminders every `scheduler_interval_seconds`."""
    while True:
        await asyncio.sleep(settings.scheduler_interval_seconds)
        try:
            async with SessionLocal() as db:
                result = await run_due_nudges(db)
                await db.commit()
                if result["sent"] or result["expired"]:
                    log.info("Reminders: %s", result)
        except Exception:  # keep the scheduler alive whatever one run hits
            log.exception("Reminder run failed")


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.is_production and settings.jwt_secret.startswith("dev-only"):
        raise RuntimeError("Set JWT_SECRET before running in production")
    await create_all()
    async with SessionLocal() as db:
        await seed_if_empty(db)
    log.info("Saathi engine: %s", "Claude (%s)" % settings.anthropic_model if agent.claude_client() else "rules")
    task = asyncio.create_task(reminder_loop()) if settings.scheduler_enabled else None
    yield
    if task:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Credit Paisa API", version="1.0.0", lifespan=lifespan,
              description="Voice-first loan marketplace for Bharat: customer app + admin dashboard API.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    errors = []
    for err in exc.errors():
        loc = [str(x) for x in err.get("loc", []) if x not in ("body", "query", "path")]
        errors.append({"field": ".".join(loc), "message": err.get("msg", "Invalid value").removeprefix("Value error, ")})
    message = errors[0]["message"] if errors else "Invalid request"
    return JSONResponse({"detail": message, "errors": errors}, status_code=422)


# The logo, served to the pages behind reminder links and to e-mail clients.
app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")

for r in (public.router, auth.router, applications.router, assistant.router, kyc.router, pages.router,
          admin_core.router, admin_ops.router, admin_lenders.router, admin_integrations.router,
          admin_leads.router):
    app.include_router(r)


@app.get("/", include_in_schema=False)
async def root() -> dict:
    return {"service": "Credit Paisa API", "docs": "/docs", "health": "/health"}
