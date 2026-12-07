"""Database tables.

Naming: "customer" is the borrower using the mobile app, "staff" is a Credit Paisa
employee using the admin dashboard.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, JSONType, UTCDateTime, utcnow


def new_id() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


# ---------------------------------------------------------------- customers
class Customer(TimestampMixin, Base):
    __tablename__ = "customers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    phone: Mapped[str | None] = mapped_column(String(15), unique=True, index=True)
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    name: Mapped[str | None] = mapped_column(String(120))
    is_guest: Mapped[bool] = mapped_column(Boolean, default=True)
    language: Mapped[str] = mapped_column(String(8), default="hi")
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | blocked | deleted
    device_id: Mapped[str | None] = mapped_column(String(64), index=True)
    push_token: Mapped[str | None] = mapped_column(String(255))
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    pincode: Mapped[str | None] = mapped_column(String(6))
    # {"processing": {"granted": true, "at": "...", "version": "2026-12"}, "marketing": {...}, ...}
    consents: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    acquisition: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)  # utm_* of install
    # What the verification services came back with. One key per check (pan, aadhaar, bureau,
    # bank), each {"status", "verified_at", "provider", ...}. The PAN itself is stored encrypted
    # inside its entry and only its last four digits in clear; the Aadhaar number is never
    # stored at all, only its last four. See services/kyc.py.
    kyc: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    last_seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    deletion_requested_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    applications: Mapped[list["Application"]] = relationship(back_populates="customer")


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    channel: Mapped[str] = mapped_column(String(12))  # sms | whatsapp | email
    destination: Mapped[str] = mapped_column(String(255), index=True)
    purpose: Mapped[str] = mapped_column(String(20), default="login")
    code_hash: Mapped[str] = mapped_column(String(128))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    consumed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class AppInstall(Base):
    """One row per device: powers the 'downloads / installs' analytics."""

    __tablename__ = "app_installs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    device_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    platform: Mapped[str] = mapped_column(String(12), default="android")
    app_version: Mapped[str | None] = mapped_column(String(20))
    os_version: Mapped[str | None] = mapped_column(String(40))
    device_model: Mapped[str | None] = mapped_column(String(80))
    language: Mapped[str | None] = mapped_column(String(8))
    utm_source: Mapped[str | None] = mapped_column(String(80))
    utm_medium: Mapped[str | None] = mapped_column(String(80))
    utm_campaign: Mapped[str | None] = mapped_column(String(120))
    customer_id: Mapped[str | None] = mapped_column(ForeignKey("customers.id"), index=True)
    first_open_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    last_open_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    open_count: Mapped[int] = mapped_column(Integer, default=1)


class AnalyticsEvent(Base):
    __tablename__ = "analytics_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    device_id: Mapped[str | None] = mapped_column(String(64), index=True)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    name: Mapped[str] = mapped_column(String(60), index=True)
    props: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


# ---------------------------------------------------------------- lending
class Lender(TimestampMixin, Base):
    __tablename__ = "lenders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    lender_type: Mapped[str] = mapped_column(String(30), default="NBFC")  # Bank | NBFC | SFB | MFI
    rbi_reg_no: Mapped[str | None] = mapped_column(String(60))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    brand_color: Mapped[str] = mapped_column(String(9), default="#0A4A9E")
    products: Mapped[list[str]] = mapped_column(JSONType, default=list)  # personal, business, agri ...
    min_amount: Mapped[int] = mapped_column(Integer, default=10000)
    max_amount: Mapped[int] = mapped_column(Integer, default=500000)
    min_tenure_months: Mapped[int] = mapped_column(Integer, default=3)
    max_tenure_months: Mapped[int] = mapped_column(Integer, default=36)
    interest_min: Mapped[float] = mapped_column(Float, default=12.0)  # % per annum
    interest_max: Mapped[float] = mapped_column(Float, default=24.0)
    processing_fee_pct: Mapped[float] = mapped_column(Float, default=2.0)
    processing_fee_min: Mapped[int] = mapped_column(Integer, default=0)
    penal_charges: Mapped[str | None] = mapped_column(String(255))
    disbursal_time: Mapped[str] = mapped_column(String(60), default="24-48 hours")
    # The lender's tracking link supplied by the partnership team. {click_id} and
    # {application_ref} placeholders are filled in; otherwise cp_click_id is appended.
    utm_url: Mapped[str] = mapped_column(String(1000))
    kfs_url: Mapped[str | None] = mapped_column(String(1000))
    grievance_name: Mapped[str | None] = mapped_column(String(120))
    grievance_email: Mapped[str | None] = mapped_column(String(255))
    grievance_phone: Mapped[str | None] = mapped_column(String(30))
    documents: Mapped[list[str]] = mapped_column(JSONType, default=list)
    # Eligibility rules, see services/eligibility.py for the supported keys.
    criteria: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    daily_lead_cap: Mapped[int | None] = mapped_column(Integer)
    payout_per_lead: Mapped[float] = mapped_column(Float, default=0)  # commercial, never used for ranking
    notes: Mapped[str | None] = mapped_column(Text)


class Application(TimestampMixin, Base):
    __tablename__ = "applications"
    __table_args__ = (Index("ix_app_status_activity", "status", "last_activity_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    ref_no: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    # draft -> in_progress -> offers_ready -> redirected -> applied -> approved -> disbursed
    #                                     \-> no_offers            \-> rejected
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    current_step: Mapped[str] = mapped_column(String(20), default="loan", index=True)
    progress_pct: Mapped[int] = mapped_column(Integer, default=0)
    channel: Mapped[str] = mapped_column(String(10), default="voice")  # voice | form | chat (last used)
    channels_used: Mapped[list[str]] = mapped_column(JSONType, default=list)
    language: Mapped[str] = mapped_column(String(8), default="hi")
    data: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    # Denormalised for filters and analytics
    loan_purpose: Mapped[str | None] = mapped_column(String(40), index=True)
    loan_amount: Mapped[int | None] = mapped_column(Integer)
    employment_type: Mapped[str | None] = mapped_column(String(30), index=True)
    monthly_income: Mapped[int | None] = mapped_column(Integer)
    city: Mapped[str | None] = mapped_column(String(80), index=True)
    state: Mapped[str | None] = mapped_column(String(80), index=True)
    city_tier: Mapped[int | None] = mapped_column(Integer)
    eligible_count: Mapped[int] = mapped_column(Integer, default=0)
    best_offer_amount: Mapped[int | None] = mapped_column(Integer)
    consent_share: Mapped[bool] = mapped_column(Boolean, default=False)
    consent_bureau: Mapped[bool] = mapped_column(Boolean, default=False)
    last_activity_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    submitted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    resume_token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    nudge_count: Mapped[int] = mapped_column(Integer, default=0)
    last_nudge_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    nudges_paused: Mapped[bool] = mapped_column(Boolean, default=False)
    resumed_count: Mapped[int] = mapped_column(Integer, default=0)
    staff_notes: Mapped[str | None] = mapped_column(Text)

    customer: Mapped[Customer] = relationship(back_populates="applications")


class ApplicationEvent(Base):
    """Journey timeline. The admin funnel and drop-off views are built from these."""

    __tablename__ = "application_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    application_id: Mapped[str] = mapped_column(ForeignKey("applications.id"), index=True)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    type: Mapped[str] = mapped_column(String(40), index=True)
    step: Mapped[str | None] = mapped_column(String(20))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class Offer(Base):
    __tablename__ = "offers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    application_id: Mapped[str] = mapped_column(ForeignKey("applications.id"), index=True)
    lender_id: Mapped[str] = mapped_column(ForeignKey("lenders.id"), index=True)
    eligible: Mapped[bool] = mapped_column(Boolean, default=False)
    reasons: Mapped[list[str]] = mapped_column(JSONType, default=list)  # why not eligible
    matched: Mapped[list[str]] = mapped_column(JSONType, default=list)  # why eligible
    amount: Mapped[int | None] = mapped_column(Integer)
    max_amount: Mapped[int | None] = mapped_column(Integer)
    tenure_months: Mapped[int | None] = mapped_column(Integer)
    interest_rate: Mapped[float | None] = mapped_column(Float)  # estimated, % p.a.
    interest_min: Mapped[float | None] = mapped_column(Float)
    interest_max: Mapped[float | None] = mapped_column(Float)
    apr: Mapped[float | None] = mapped_column(Float)
    emi: Mapped[int | None] = mapped_column(Integer)
    processing_fee: Mapped[int | None] = mapped_column(Integer)
    total_interest: Mapped[int | None] = mapped_column(Integer)
    total_payable: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    lender: Mapped[Lender] = relationship()


class LenderClick(Base):
    """A customer leaving for a lender's journey through the UTM link."""

    __tablename__ = "lender_clicks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)  # = click_id
    application_id: Mapped[str] = mapped_column(ForeignKey("applications.id"), index=True)
    customer_id: Mapped[str] = mapped_column(String(36), index=True)
    lender_id: Mapped[str] = mapped_column(ForeignKey("lenders.id"), index=True)
    offer_id: Mapped[str | None] = mapped_column(String(36))
    amount: Mapped[int | None] = mapped_column(Integer)
    redirect_url: Mapped[str] = mapped_column(String(1200))
    # clicked -> applied -> approved -> disbursed | rejected
    status: Mapped[str] = mapped_column(String(20), default="clicked", index=True)
    status_source: Mapped[str] = mapped_column(String(20), default="click")  # click | customer | postback | staff
    disbursed_amount: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    status_updated_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    lender: Mapped[Lender] = relationship()


class LenderTask(Base):
    """One step the lender asks the customer to finish after it approves — KYC, video KYC,
    e-NACH, the loan agreement, a physical visit.

    Most lenders in this segment have no partner API for these: they email the links to the
    ops team or show them in a partner portal. So the normal path is that ops pastes the link
    into the lead in Admin, and the customer sees it in the app and gets a message. A lender
    that does have an API pushes the same rows through /api/v1/postback — identical rows,
    different source. Nothing downstream cares which it was.
    """

    __tablename__ = "lender_tasks"
    __table_args__ = (Index("ix_lender_task_customer_status", "customer_id", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    click_id: Mapped[str] = mapped_column(ForeignKey("lender_clicks.id"), index=True)
    application_id: Mapped[str] = mapped_column(String(36), index=True)
    customer_id: Mapped[str] = mapped_column(String(36), index=True)
    lender_id: Mapped[str] = mapped_column(String(36), index=True)
    # See services/lender_tasks.py KINDS for the list and the customer-facing wording.
    kind: Mapped[str] = mapped_column(String(28), index=True)
    label: Mapped[str | None] = mapped_column(String(120))  # overrides the standard name
    url: Mapped[str | None] = mapped_column(String(1200))
    instructions: Mapped[str | None] = mapped_column(String(600))
    # pending -> opened -> done | not_needed | expired
    status: Mapped[str] = mapped_column(String(12), default="pending", index=True)
    source: Mapped[str] = mapped_column(String(10), default="staff")  # staff | postback
    due_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_by: Mapped[str | None] = mapped_column(String(120))
    opened_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    notified_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    reminders: Mapped[int] = mapped_column(Integer, default=0)
    last_reminder_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


# ---------------------------------------------------------------- AI conversations
class Conversation(TimestampMixin, Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    application_id: Mapped[str | None] = mapped_column(String(36), index=True)
    channel: Mapped[str] = mapped_column(String(10), default="voice")  # voice | chat
    language: Mapped[str] = mapped_column(String(8), default="hi")
    status: Mapped[str] = mapped_column(String(12), default="bot", index=True)  # bot | escalated | human | closed
    escalation_reason: Mapped[str | None] = mapped_column(String(255))
    assigned_staff_id: Mapped[str | None] = mapped_column(String(36))
    engine: Mapped[str] = mapped_column(String(12), default="rules")  # claude | rules
    message_count: Mapped[int] = mapped_column(Integer, default=0)
    last_message_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    # Dialogue state for the rule-based agent (pending question, confirmations)
    state: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id"), index=True)
    role: Mapped[str] = mapped_column(String(12))  # user | assistant | staff | tool | system
    text: Mapped[str] = mapped_column(Text, default="")
    # Exact Claude API content blocks (assistant turns and tool results) so the
    # history can be replayed unchanged, thinking blocks included.
    api_content: Mapped[list[Any] | None] = mapped_column(JSONType)
    tool_calls: Mapped[list[Any]] = mapped_column(JSONType, default=list)  # for the admin audit view
    input_mode: Mapped[str | None] = mapped_column(String(8))  # voice | text
    language: Mapped[str | None] = mapped_column(String(8))
    staff_id: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


# ---------------------------------------------------------------- support
class Ticket(TimestampMixin, Base):
    __tablename__ = "tickets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    ref_no: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    application_id: Mapped[str | None] = mapped_column(String(36), index=True)
    conversation_id: Mapped[str | None] = mapped_column(String(36))
    # query | complaint | grievance | lender_issue | technical | data_privacy
    category: Mapped[str] = mapped_column(String(20), default="query", index=True)
    subject: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(10), default="medium", index=True)
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    channel: Mapped[str] = mapped_column(String(12), default="app")  # app | chat | voice | phone | email
    assigned_staff_id: Mapped[str | None] = mapped_column(String(36), index=True)
    sla_due_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    csat: Mapped[int | None] = mapped_column(Integer)


class TicketMessage(Base):
    __tablename__ = "ticket_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    ticket_id: Mapped[str] = mapped_column(ForeignKey("tickets.id"), index=True)
    author_type: Mapped[str] = mapped_column(String(10))  # customer | staff | system
    author_id: Mapped[str | None] = mapped_column(String(36))
    author_name: Mapped[str | None] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text)
    internal: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class Notification(Base):
    """Outbox: every SMS / WhatsApp / email / push, with delivery status."""

    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    application_id: Mapped[str | None] = mapped_column(String(36), index=True)
    channel: Mapped[str] = mapped_column(String(10), index=True)  # push | sms | whatsapp | email
    template: Mapped[str] = mapped_column(String(40), index=True)
    language: Mapped[str] = mapped_column(String(8), default="hi")
    to: Mapped[str] = mapped_column(String(255))
    subject: Mapped[str | None] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(10), default="queued", index=True)  # queued | sent | failed | skipped
    provider: Mapped[str | None] = mapped_column(String(20))
    provider_ref: Mapped[str | None] = mapped_column(String(120))
    error: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    clicked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


# ---------------------------------------------------------------- tele-sales leads
class Lead(Base):
    """A customer who stopped part-way and is worth a phone call.

    Created automatically when someone who signed in with OTP abandons the journey at one of
    the progress bands, and assigned to a tele-calling executive by availability, language and
    how much work they are already holding. See services/leads.py.
    """

    __tablename__ = "leads"
    __table_args__ = (
        Index("ix_lead_queue", "status", "priority", "created_at"),
        Index("ix_lead_owner", "assigned_staff_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    application_id: Mapped[str] = mapped_column(ForeignKey("applications.id"), index=True)
    customer_id: Mapped[str] = mapped_column(String(36), index=True)
    # dropoff | offers_idle | no_offers | lender_stuck | manual
    source: Mapped[str] = mapped_column(String(16), default="dropoff", index=True)
    band: Mapped[int] = mapped_column(Integer, default=0)  # the progress band that raised it
    # new -> assigned -> contacted -> callback -> converted | lost | closed
    status: Mapped[str] = mapped_column(String(12), default="new", index=True)
    priority: Mapped[str] = mapped_column(String(8), default="warm", index=True)  # hot | warm | cold
    assigned_staff_id: Mapped[str | None] = mapped_column(String(36), index=True)
    assigned_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    first_contact_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_contact_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    disposition: Mapped[str | None] = mapped_column(String(24), index=True)
    callback_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    # Denormalised so the queue list and the routing rules need one query, not four.
    language: Mapped[str] = mapped_column(String(8), default="hi", index=True)
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    loan_amount: Mapped[int | None] = mapped_column(Integer)
    progress_pct: Mapped[int] = mapped_column(Integer, default=0)
    notes: Mapped[str | None] = mapped_column(Text)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class LeadActivity(Base):
    """Every call, note and status change on a lead. The only record of what was said."""

    __tablename__ = "lead_activities"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.id"), index=True)
    staff_id: Mapped[str | None] = mapped_column(String(36), index=True)
    staff_name: Mapped[str | None] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(16), default="call")  # call | note | assigned | status | message
    disposition: Mapped[str | None] = mapped_column(String(24))
    notes: Mapped[str | None] = mapped_column(Text)
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


# ---------------------------------------------------------------- staff & governance
class StaffUser(TimestampMixin, Base):
    __tablename__ = "staff_users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    # super_admin | admin | ops_manager | lender_manager | support_agent | analyst | telecaller
    role: Mapped[str] = mapped_column(String(20), default="support_agent")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # --- tele-calling. The assignment engine reads these; see services/leads.py.
    availability: Mapped[str] = mapped_column(String(12), default="offline", index=True)
    availability_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Languages this person can actually hold a call in. Empty means "any".
    languages: Mapped[list[str]] = mapped_column(JSONType, default=list)
    daily_lead_cap: Mapped[int] = mapped_column(Integer, default=100)
    # Stop feeding someone who is already sitting on this many leads they have not called.
    max_uncontacted: Mapped[int] = mapped_column(Integer, default=10)
    last_assigned_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    actor_type: Mapped[str] = mapped_column(String(10))  # staff | system | customer
    actor_id: Mapped[str | None] = mapped_column(String(36), index=True)
    actor_name: Mapped[str | None] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(60), index=True)
    entity_type: Mapped[str | None] = mapped_column(String(30), index=True)
    entity_id: Mapped[str | None] = mapped_column(String(36))
    details: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    ip: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[Any] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    updated_by: Mapped[str | None] = mapped_column(String(120))


class Counter(Base):
    """Monotonic counters for human-friendly reference numbers (CP-..., TKT-...)."""

    __tablename__ = "counters"

    name: Mapped[str] = mapped_column(String(30), primary_key=True)
    value: Mapped[int] = mapped_column(Integer, default=0)


# ---------------------------------------------------------------- integrations
class Integration(TimestampMixin, Base):
    """One external service category (SMS, PAN verification, ...) and the provider wired to it.

    Staff turn a service on or off from the console without a deploy. When a service is off
    — manually, or because the circuit breaker tripped after repeated failures — the caller
    degrades instead of failing: another channel is used, or a verification step is simply
    skipped and the customer carries on.
    """

    __tablename__ = "integrations"

    key: Mapped[str] = mapped_column(String(30), primary_key=True)  # sms | whatsapp | email | push | pan | aadhaar | bureau | bank_account
    provider: Mapped[str] = mapped_column(String(40), default="console")
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)  # the manual on/off switch
    config: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)  # non-secret settings
    secret_enc: Mapped[str | None] = mapped_column(Text)  # encrypted at rest, never returned to the UI
    sandbox: Mapped[bool] = mapped_column(Boolean, default=False)  # provider's test endpoint

    # health, maintained by the call guard
    auto_disabled: Mapped[bool] = mapped_column(Boolean, default=False)  # breaker tripped
    auto_disabled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0)
    calls_ok: Mapped[int] = mapped_column(Integer, default=0)
    calls_failed: Mapped[int] = mapped_column(Integer, default=0)
    last_ok_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_error_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_error: Mapped[str | None] = mapped_column(String(500))
    last_test_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_test_ok: Mapped[bool | None] = mapped_column(Boolean)
    updated_by: Mapped[str | None] = mapped_column(String(120))


class IntegrationCall(Base):
    """One outbound call to a provider. Bodies are never stored, only metadata."""

    __tablename__ = "integration_calls"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    key: Mapped[str] = mapped_column(String(30), index=True)
    provider: Mapped[str] = mapped_column(String(40))
    operation: Mapped[str] = mapped_column(String(40))
    ok: Mapped[bool] = mapped_column(Boolean, default=False)
    status_code: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(String(500))
    meta: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    customer_id: Mapped[str | None] = mapped_column(String(36), index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
