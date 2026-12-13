import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Optional

from sqlalchemy import JSON, Column, Text, UniqueConstraint
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    """Naive UTC timestamp for consistent cross-DB (SQLite + PostgreSQL) storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class OnboardingStage(str, Enum):
    LINK_SENT = "LINK_SENT"                      # Stage 2/3: waiting for parent form
    FORM_SUBMITTED = "FORM_SUBMITTED"            # Stage 4: parent submitted, APK sent, waiting for first login
    APP_LOGGED_IN = "APP_LOGGED_IN"              # Stage 5: student logged in, answering adaptive questions
    ONBOARDED = "ONBOARDED"                      # Complete: adaptive onboarding finished
    ESCALATED = "ESCALATED"                      # Max reminders reached without completion


class TriggerSource(str, Enum):
    PAYMENT_WEBHOOK = "PAYMENT_WEBHOOK"
    ADMIN_TRIAL = "ADMIN_TRIAL"


class NotificationChannel(str, Enum):
    WHATSAPP = "whatsapp"
    SMS = "sms"
    EMAIL = "email"
    INTERNAL_CRO = "internal_cro"


class NotificationStatus(str, Enum):
    SENT = "SENT"
    FAILED = "FAILED"
    RETRIED_SENT = "RETRIED_SENT"
    FALLBACK_SENT = "FALLBACK_SENT"


class AttentionType(str, Enum):
    FAILED_SEND = "FAILED_SEND"
    STUCK_STUDENT = "STUCK_STUDENT"
    BOUNCED_EMAIL = "BOUNCED_EMAIL"
    INVALID_NUMBER = "INVALID_NUMBER"


class SystemConfig(SQLModel, table=True):
    __tablename__ = "system_config"

    id: int = Field(default=1, primary_key=True)
    reminder_interval_hours: float = Field(default=4.0)
    quiet_hours_start_hour: int = Field(default=8)   # 08:00 IST (allowed window start)
    quiet_hours_end_hour: int = Field(default=20)    # 20:00 IST (allowed window end)
    max_reminders: int = Field(default=3)
    link_expiry_hours: int = Field(default=72)
    stuck_threshold_hours: float = Field(default=8.0)
    apk_download_url: str = Field(default="https://app.pulseboard.in/download/student-latest.apk")
    default_cro_name: str = Field(default="Ananya Sharma")
    default_cro_contact: str = Field(default="ananya.cro@pulseboard.in")
    channel_priority: list[str] = Field(
        default_factory=lambda: ["whatsapp", "sms", "email"],
        sa_column=Column(JSON),
    )
    message_templates: dict[str, str] = Field(
        default_factory=lambda: {
            "parent_onboarding_link": (
                "Hi {parent_name}, welcome to Pulseboard! Complete {student_name}'s onboarding here "
                "(expires in {expiry_hours}h): {link}"
            ),
            "parent_form_reminder": (
                "Reminder #{reminder_no}: Hi {parent_name}, please finish {student_name}'s onboarding form "
                "to unlock app access: {link}"
            ),
            "apk_download_parent": (
                "Thank you {parent_name}! {student_name}'s form is received. Download the app here: {apk_url} "
                "| First-login demo link: {student_app_link}"
            ),
            "apk_download_student": (
                "Hey {student_name}! Welcome aboard. Install the app: {apk_url} "
                "and complete your first login here: {student_app_link}"
            ),
            "install_reminder": (
                "Reminder #{reminder_no}: {student_name} hasn't logged in yet. Install the app: {apk_url} "
                "or open {student_app_link}"
            ),
            "cro_new_student": (
                "New student entered onboarding ({trigger_source}): {student_name} (Parent: {parent_name}, "
                "{parent_phone}). Assigned to {cro_name}."
            ),
            "cro_escalation": (
                "ESCALATION: {student_name} is stuck at {stage} after {reminder_no} reminders. "
                "AI Brief: {ai_brief}"
            ),
        },
        sa_column=Column(JSON),
    )
    # Fault-injection toggles for demoing retries, channel fallback & Needs Attention
    simulate_whatsapp_fail: bool = Field(default=False)
    simulate_sms_fail: bool = Field(default=False)
    simulate_email_bounce: bool = Field(default=False)
    # Simulated clock offset in seconds (allows instant fast-forward without changing OS clock)
    clock_offset_seconds: float = Field(default=0.0)
    # Persisted scheduler heartbeat (survives cold starts & Vercel redeploys)
    last_tick_at: Optional[datetime] = Field(default=None)
    last_tick_source: Optional[str] = Field(default=None)
    last_tick_summary: Optional[str] = Field(default=None, sa_column=Column(Text))
    updated_at: datetime = Field(default_factory=utcnow)


class IdempotencyRecord(SQLModel, table=True):
    __tablename__ = "idempotency_records"
    __table_args__ = (UniqueConstraint("idempotency_key", name="uq_idempotency_key"),)

    id: str = Field(default_factory=lambda: f"idem_{uuid.uuid4().hex[:10]}", primary_key=True)
    idempotency_key: str = Field(index=True)
    source: str
    student_id: str = Field(index=True)
    created_at: datetime = Field(default_factory=utcnow)


class Student(SQLModel, table=True):
    __tablename__ = "students"

    id: str = Field(default_factory=lambda: f"stu_{uuid.uuid4().hex[:8]}", primary_key=True)
    external_id: Optional[str] = Field(default=None, index=True)
    student_name: str
    student_phone: Optional[str] = Field(default=None)
    parent_name: str
    parent_phone: str
    parent_email: str
    grade: Optional[str] = Field(default=None)
    cro_name: str = Field(default="Ananya Sharma")
    cro_contact: str = Field(default="ananya.cro@pulseboard.in")

    trigger_source: str = Field(default=TriggerSource.PAYMENT_WEBHOOK.value)
    stage: str = Field(default=OnboardingStage.LINK_SENT.value, index=True)
    previous_stage: Optional[str] = Field(default=None)
    stage_entered_at: datetime = Field(default_factory=utcnow)

    is_paused: bool = Field(default=False)
    reminder_count: int = Field(default=0)
    next_reminder_at: Optional[datetime] = Field(default=None, index=True)
    last_reminder_at: Optional[datetime] = Field(default=None)
    last_reminder_note: Optional[str] = Field(default=None, sa_column=Column(Text))

    # Secure expiring tokens (SHA-256 hash stored, or signed token)
    parent_form_token: str = Field(index=True, unique=True)
    parent_form_expires_at: datetime
    parent_form_data: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    parent_form_submitted_at: Optional[datetime] = Field(default=None)

    student_app_token: str = Field(index=True, unique=True)
    apk_link_sent_at: Optional[datetime] = Field(default=None)
    first_login_at: Optional[datetime] = Field(default=None)
    onboarded_at: Optional[datetime] = Field(default=None)

    # Stage 5 adaptive onboarding answers + AI welcome plan
    onboarding_answers: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    ai_welcome_summary: Optional[str] = Field(default=None, sa_column=Column(Text))
    ai_escalation_brief: Optional[str] = Field(default=None, sa_column=Column(Text))

    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class NotificationOutbox(SQLModel, table=True):
    __tablename__ = "notification_outbox"

    id: str = Field(default_factory=lambda: f"ntf_{uuid.uuid4().hex[:10]}", primary_key=True)
    student_id: str = Field(foreign_key="students.id", index=True)
    step: str = Field(index=True)  # e.g. parent_onboarding_link, parent_form_reminder, apk_download_parent, ...
    recipient_role: str            # parent | student | cro
    recipient_contact: str
    channel: str                   # whatsapp | sms | email | internal_cro
    fallback_from: Optional[str] = Field(default=None)
    subject: Optional[str] = Field(default=None)
    body: str = Field(sa_column=Column(Text))
    status: str = Field(default=NotificationStatus.SENT.value, index=True)
    attempts: int = Field(default=1)
    error_reason: Optional[str] = Field(default=None, sa_column=Column(Text))
    dedupe_key: Optional[str] = Field(default=None, index=True, unique=True)
    scheduled_for: Optional[datetime] = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow, index=True)


class AttentionItem(SQLModel, table=True):
    __tablename__ = "attention_items"

    id: str = Field(default_factory=lambda: f"att_{uuid.uuid4().hex[:10]}", primary_key=True)
    student_id: str = Field(foreign_key="students.id", index=True)
    attention_type: str = Field(index=True)
    title: str
    details: str = Field(sa_column=Column(Text))
    ai_brief: Optional[str] = Field(default=None, sa_column=Column(Text))
    resolved: bool = Field(default=False, index=True)
    created_at: datetime = Field(default_factory=utcnow, index=True)
    resolved_at: Optional[datetime] = Field(default=None)


class EventLog(SQLModel, table=True):
    __tablename__ = "event_logs"

    id: str = Field(default_factory=lambda: f"evt_{uuid.uuid4().hex[:10]}", primary_key=True)
    student_id: str = Field(foreign_key="students.id", index=True)
    event_type: str = Field(index=True)
    message: str = Field(sa_column=Column(Text))
    meta: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=utcnow, index=True)


class QuestionNode(SQLModel, table=True):
    """Rule-based adaptive question tree editable from the Admin Panel (no redeploy)."""

    __tablename__ = "question_nodes"

    id: str = Field(default_factory=lambda: f"q_{uuid.uuid4().hex[:8]}", primary_key=True)
    key: str = Field(index=True, unique=True)
    order_index: int = Field(default=0, index=True)
    prompt: str = Field(sa_column=Column(Text))
    question_type: str = Field(default="single_choice")  # single_choice | multi_choice | text
    options: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    # Rule-based visibility condition: e.g. {"question_key": "preparing_exam", "equals": "Yes"}
    # Null/empty means always show. Guarantees zero contradictory questions!
    condition: Optional[dict[str, Any]] = Field(default=None, sa_column=Column(JSON))
    is_active: bool = Field(default=True)
    updated_at: datetime = Field(default_factory=utcnow)
