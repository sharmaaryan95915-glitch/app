"""Saathi endpoints (voice + chat turns), single-field voice parsing for the
form, server speech, and customer support tickets."""

from __future__ import annotations

import base64
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db, utcnow
from ..models import Application, Conversation, Customer, Message, Ticket, TicketMessage
from ..schemas import AgentTurnIn, CsatIn, ParseIn, TicketCreate, TicketReplyIn, TtsIn
from ..security import current_customer
from ..serializers import (
    application_self,
    conversation_self,
    message_view,
    ticket_message_view,
    ticket_self,
)
from ..services import agent, nlu, voice
from ..services.agent import TICKET_SLA_HOURS
from ..services.common import log_event, new_ticket_ref
from ..services.journey import FIELDS, FieldError, normalize_field
from .applications import create_application, get_owned_app, latest_open_app

router = APIRouter(prefix="/api/v1", tags=["assistant"])
DB = Annotated[AsyncSession, Depends(get_db)]
Me = Annotated[Customer, Depends(current_customer)]


@router.post("/agent/turn")
async def agent_turn(body: AgentTurnIn, me: Me, db: DB) -> dict:
    lang = body.language or me.language or "hi"
    if body.language and body.language != me.language:
        me.language = body.language

    conversation: Conversation | None = None
    if body.conversation_id:
        conversation = await db.get(Conversation, body.conversation_id)
        if conversation is None or conversation.customer_id != me.id:
            raise HTTPException(404, "Conversation not found")
    if body.application_id:
        app = await get_owned_app(db, me, body.application_id)
    elif conversation and conversation.application_id:
        app = await get_owned_app(db, me, conversation.application_id)
    else:
        app = await latest_open_app(db, me) or await create_application(db, me, body.channel, lang)
    if conversation is None or conversation.application_id != app.id or conversation.status == "closed":
        conversation = (
            await db.execute(
                select(Conversation).where(Conversation.application_id == app.id, Conversation.channel == body.channel,
                                           Conversation.status != "closed")
                .order_by(Conversation.last_message_at.desc()).limit(1)
            )
        ).scalar_one_or_none()
    if conversation is None:
        conversation = Conversation(customer_id=me.id, application_id=app.id, channel=body.channel, language=lang,
                                    status="bot", state={})
        db.add(conversation)
        await db.flush()
        await log_event(db, app, "assistant_opened", payload={"channel": body.channel, "language": lang})

    reply = await agent.run_turn(db, customer=me, app=app, conversation=conversation, text=body.text,
                                 event=body.event, selected=body.selected, input_mode=body.input_mode, language=lang)
    await db.commit()
    return {
        "conversation": conversation_self(conversation),
        "application": application_self(app),
        "reply": {
            "text": reply.text,
            "speak": reply.speak,
            "quick_replies": reply.quick_replies,
            "ask_field": reply.ask_field,
            "card": reply.card,
            "engine": reply.engine,
            "human_active": reply.human_active,
        },
    }


@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str, me: Me, db: DB, after: str | None = None) -> dict:
    conv = await db.get(Conversation, conversation_id)
    if conv is None or conv.customer_id != me.id:
        raise HTTPException(404, "Conversation not found")
    q = select(Message).where(Message.conversation_id == conv.id, Message.role.in_(("user", "assistant", "staff")))
    if after:
        anchor = await db.get(Message, after)
        if anchor is not None:
            q = q.where(Message.created_at > anchor.created_at)
    rows = (await db.execute(q.order_by(Message.created_at))).scalars().all()
    return {"conversation": conversation_self(conv),
            "messages": [message_view(m) for m in rows if m.text and m.text != "-"]}


@router.post("/parse")
async def parse_spoken_field(body: ParseIn, me: Me) -> dict:
    """Form mode: the customer taps the mic on one field and speaks the answer."""
    if body.field not in FIELDS:
        raise HTTPException(422, "Unknown field")
    raw = nlu.parse_field(body.field, body.text)
    if raw is None:
        return {"ok": False, "value": None, "error": "not_understood"}
    try:
        value = normalize_field(body.field, raw)
    except FieldError as e:
        return {"ok": False, "value": None, "error": e.code, "message": e.message}
    if body.field == "pan" and value:
        value = f"XXXXX{value[5:]}"  # never echo a full PAN back
    return {"ok": True, "value": value}


# ---------------------------------------------------------------- server speech (optional)
@router.post("/voice/stt")
async def speech_to_text(me: Me, audio: UploadFile = File(...), language: str | None = Form(None)):
    data = await audio.read()
    try:
        result = await voice.transcribe(data, audio.filename or "speech.m4a", audio.content_type or "audio/mp4", language)
    except voice.VoiceError as e:
        return JSONResponse({"detail": e.message}, status_code=e.status)
    return {"text": result.text, "language": result.language}


@router.post("/voice/tts")
async def text_to_speech(body: TtsIn, me: Me):
    try:
        audio, mime = await voice.synthesize(body.text, body.language)
    except voice.VoiceError as e:
        return JSONResponse({"detail": e.message}, status_code=e.status)
    return {"audio_base64": base64.b64encode(audio).decode(), "mime": mime}


# ---------------------------------------------------------------- support tickets
@router.post("/tickets")
async def create_ticket(body: TicketCreate, me: Me, db: DB) -> dict:
    app_id = None
    if body.application_id:
        app = await get_owned_app(db, me, body.application_id)
        app_id = app.id
    now = utcnow()
    ticket = Ticket(
        ref_no=await new_ticket_ref(db), customer_id=me.id, application_id=app_id, category=body.category,
        subject=body.subject.strip(), description=body.description.strip(),
        priority="high" if body.category in ("complaint", "grievance") else "medium", channel=body.channel,
        sla_due_at=now + timedelta(hours=TICKET_SLA_HOURS.get(body.category, 24)),
    )
    db.add(ticket)
    await db.flush()
    if body.description.strip():
        db.add(TicketMessage(ticket_id=ticket.id, author_type="customer", author_id=me.id, author_name=me.name,
                             body=body.description.strip()))
    if app_id:
        app = await db.get(Application, app_id)
        await log_event(db, app, "ticket_created", payload={"ref": ticket.ref_no, "category": body.category})
    await db.commit()
    return {"ticket": ticket_self(ticket)}


@router.get("/tickets")
async def my_tickets(me: Me, db: DB) -> dict:
    rows = (await db.execute(select(Ticket).where(Ticket.customer_id == me.id).order_by(Ticket.created_at.desc()))).scalars().all()
    return {"tickets": [ticket_self(t) for t in rows]}


async def _own_ticket(db: AsyncSession, me: Customer, ticket_id: str) -> Ticket:
    ticket = await db.get(Ticket, ticket_id)
    if ticket is None or ticket.customer_id != me.id:
        raise HTTPException(404, "Ticket not found")
    return ticket


@router.get("/tickets/{ticket_id}")
async def get_ticket(ticket_id: str, me: Me, db: DB) -> dict:
    ticket = await _own_ticket(db, me, ticket_id)
    msgs = (await db.execute(select(TicketMessage).where(TicketMessage.ticket_id == ticket.id,
                                                         TicketMessage.internal.is_(False))
                             .order_by(TicketMessage.created_at))).scalars().all()
    return {"ticket": ticket_self(ticket), "messages": [ticket_message_view(m) for m in msgs]}


@router.post("/tickets/{ticket_id}/messages")
async def reply_ticket(ticket_id: str, body: TicketReplyIn, me: Me, db: DB) -> dict:
    ticket = await _own_ticket(db, me, ticket_id)
    msg = TicketMessage(ticket_id=ticket.id, author_type="customer", author_id=me.id, author_name=me.name,
                        body=body.body.strip())
    db.add(msg)
    if ticket.status in ("waiting_customer", "resolved"):
        ticket.status = "open"
        ticket.resolved_at = None
    ticket.updated_at = utcnow()
    await db.commit()
    return {"message": ticket_message_view(msg), "ticket": ticket_self(ticket)}


@router.post("/tickets/{ticket_id}/csat")
async def rate_ticket(ticket_id: str, body: CsatIn, me: Me, db: DB) -> dict:
    ticket = await _own_ticket(db, me, ticket_id)
    ticket.csat = body.score
    await db.commit()
    return {"ticket": ticket_self(ticket)}
