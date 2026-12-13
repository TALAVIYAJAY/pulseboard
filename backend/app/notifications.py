"""
Notification delivery layer with Provider Adapter pattern, retries,
automatic channel fallback, strict validation, and DB-backed outbox deduplication.

Nothing fails silently:
- Invalid phone numbers / emails are flagged immediately in Needs Attention.
- Channel failures are retried, then fall back to the next channel in priority order.
- Every attempt is logged in NotificationOutbox.
- Unique dedupe_key prevents duplicate sends on restarts or concurrent ticks.
"""

import re
from abc import ABC, abstractmethod
from datetime import datetime
from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from .models import (
    AttentionItem,
    AttentionType,
    EventLog,
    NotificationChannel,
    NotificationOutbox,
    NotificationStatus,
    Student,
    SystemConfig,
)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?\d{10,13}$")


class ChannelProvider(ABC):
    channel: str

    @abstractmethod
    def send(
        self,
        recipient: str,
        body: str,
        subject: Optional[str],
        config: SystemConfig,
    ) -> tuple[bool, Optional[str], Optional[str]]:
        """
        Attempt sending a message.
        Returns (success, error_reason, attention_type).
        """


class MockWhatsAppProvider(ChannelProvider):
    channel = NotificationChannel.WHATSAPP.value

    def send(self, recipient: str, body: str, subject: Optional[str], config: SystemConfig):
        cleaned = re.sub(r"[\s\-]", "", recipient or "")
        if not PHONE_RE.match(cleaned):
            return False, f"Invalid WhatsApp number: '{recipient}'", AttentionType.INVALID_NUMBER.value
        if config.simulate_whatsapp_fail:
            return False, "Simulated WhatsApp API timeout (503)", AttentionType.FAILED_SEND.value
        return True, None, None


class MockSMSProvider(ChannelProvider):
    channel = NotificationChannel.SMS.value

    def send(self, recipient: str, body: str, subject: Optional[str], config: SystemConfig):
        cleaned = re.sub(r"[\s\-]", "", recipient or "")
        if not PHONE_RE.match(cleaned):
            return False, f"Invalid SMS phone number: '{recipient}'", AttentionType.INVALID_NUMBER.value
        if config.simulate_sms_fail:
            return False, "Simulated SMS gateway rejection", AttentionType.FAILED_SEND.value
        return True, None, None


class MockEmailProvider(ChannelProvider):
    channel = NotificationChannel.EMAIL.value

    def send(self, recipient: str, body: str, subject: Optional[str], config: SystemConfig):
        if not EMAIL_RE.match((recipient or "").strip()):
            return False, f"Invalid email address: '{recipient}'", AttentionType.BOUNCED_EMAIL.value
        if config.simulate_email_bounce or "bounce" in recipient.lower():
            return False, f"Hard bounce from recipient server for '{recipient}'", AttentionType.BOUNCED_EMAIL.value
        return True, None, None


class MockInternalCROProvider(ChannelProvider):
    channel = NotificationChannel.INTERNAL_CRO.value

    def send(self, recipient: str, body: str, subject: Optional[str], config: SystemConfig):
        return True, None, None


PROVIDERS: dict[str, ChannelProvider] = {
    NotificationChannel.WHATSAPP.value: MockWhatsAppProvider(),
    NotificationChannel.SMS.value: MockSMSProvider(),
    NotificationChannel.EMAIL.value: MockEmailProvider(),
    NotificationChannel.INTERNAL_CRO.value: MockInternalCROProvider(),
}


def _contact_for_channel(channel: str, phone: Optional[str], email: Optional[str]) -> str:
    if channel in (NotificationChannel.WHATSAPP.value, NotificationChannel.SMS.value):
        return phone or ""
    return email or ""


def _create_attention_item(
    session: Session,
    student_id: str,
    attention_type: str,
    title: str,
    details: str,
    now: datetime,
    ai_brief: Optional[str] = None,
) -> None:
    existing = session.exec(
        select(AttentionItem).where(
            AttentionItem.student_id == student_id,
            AttentionItem.attention_type == attention_type,
            AttentionItem.title == title,
            AttentionItem.resolved == False,  # noqa: E712
        )
    ).first()
    if existing:
        existing.details = details
        if ai_brief:
            existing.ai_brief = ai_brief
        session.add(existing)
        return

    session.add(
        AttentionItem(
            student_id=student_id,
            attention_type=attention_type,
            title=title,
            details=details,
            ai_brief=ai_brief,
            created_at=now,
        )
    )


def dispatch_with_fallback(
    session: Session,
    student: Student,
    config: SystemConfig,
    step: str,
    recipient_role: str,
    body: str,
    now: datetime,
    phone: Optional[str] = None,
    email: Optional[str] = None,
    subject: Optional[str] = None,
    dedupe_key: Optional[str] = None,
    preferred_channels: Optional[list[str]] = None,
    scheduled_for: Optional[datetime] = None,
) -> NotificationOutbox | None:
    """
    Send a notification with:
    1. Deduplication check via dedupe_key (no duplicate sends on restart/retry).
    2. Up to 2 attempts on the primary channel before falling back.
    3. Automatic fallback across preferred_channels (or config.channel_priority).
    4. Full visibility in NotificationOutbox and AttentionItem on any failure.
    """
    if dedupe_key:
        existing = session.exec(
            select(NotificationOutbox).where(NotificationOutbox.dedupe_key == dedupe_key)
        ).first()
        if existing:
            return existing

    channels = preferred_channels or list(config.channel_priority or ["whatsapp", "sms", "email"])
    # Drop email if none provided
    channels = [c for c in channels if c == NotificationChannel.INTERNAL_CRO.value or _contact_for_channel(c, phone, email)]
    if not channels:
        channels = ["whatsapp"]

    primary_channel = channels[0]
    failed_channels: list[str] = []
    last_error: Optional[str] = None
    last_attention_type = AttentionType.FAILED_SEND.value

    for idx, ch in enumerate(channels):
        provider = PROVIDERS.get(ch)
        if not provider:
            continue
        contact = _contact_for_channel(ch, phone, email) if ch != NotificationChannel.INTERNAL_CRO.value else (email or student.cro_contact)

        # Retry transient failures once on the same channel (unless invalid format / hard bounce)
        max_attempts = 2 if ch != NotificationChannel.INTERNAL_CRO.value else 1
        success = False
        error_reason: Optional[str] = None
        att_type: Optional[str] = None
        attempts_done = 0

        for attempt in range(1, max_attempts + 1):
            attempts_done = attempt
            success, error_reason, att_type = provider.send(contact, body, subject, config)
            if success:
                break
            if att_type in (AttentionType.INVALID_NUMBER.value, AttentionType.BOUNCED_EMAIL.value):
                # Non-transient format/bounce error — don't waste retries, fall back immediately
                break

        if success:
            status = (
                NotificationStatus.FALLBACK_SENT.value
                if idx > 0
                else (NotificationStatus.RETRIED_SENT.value if attempts_done > 1 else NotificationStatus.SENT.value)
            )
            record = NotificationOutbox(
                student_id=student.id,
                step=step,
                recipient_role=recipient_role,
                recipient_contact=contact,
                channel=ch,
                fallback_from=primary_channel if idx > 0 else None,
                subject=subject,
                body=body,
                status=status,
                attempts=attempts_done,
                error_reason=f"Primary channel '{primary_channel}' failed: {last_error}" if idx > 0 else None,
                dedupe_key=dedupe_key,
                scheduled_for=scheduled_for or now,
                created_at=now,
            )
            session.add(record)
            try:
                session.flush()
            except IntegrityError:
                session.rollback()
                return session.exec(
                    select(NotificationOutbox).where(NotificationOutbox.dedupe_key == dedupe_key)
                ).first()

            if idx > 0:
                _create_attention_item(
                    session,
                    student.id,
                    last_attention_type,
                    f"Channel fallback used ({primary_channel} → {ch})",
                    f"Step '{step}' failed on {', '.join(failed_channels)} ({last_error}) and succeeded via fallback '{ch}'.",
                    now,
                )
                session.add(
                    EventLog(
                        student_id=student.id,
                        event_type="NOTIFICATION_FALLBACK",
                        message=f"'{step}' fell back from {primary_channel} to {ch} after error: {last_error}",
                        meta={"step": step, "failed_channels": failed_channels, "sent_via": ch},
                        created_at=now,
                    )
                )
            else:
                session.add(
                    EventLog(
                        student_id=student.id,
                        event_type="NOTIFICATION_SENT",
                        message=f"Sent '{step}' to {recipient_role} via {ch} ({contact})",
                        meta={"step": step, "channel": ch, "status": status},
                        created_at=now,
                    )
                )
            return record

        failed_channels.append(ch)
        last_error = error_reason
        last_attention_type = att_type or AttentionType.FAILED_SEND.value

    # All channels exhausted — never fail silently!
    failed_record = NotificationOutbox(
        student_id=student.id,
        step=step,
        recipient_role=recipient_role,
        recipient_contact=_contact_for_channel(primary_channel, phone, email),
        channel=primary_channel,
        subject=subject,
        body=body,
        status=NotificationStatus.FAILED.value,
        attempts=len(failed_channels),
        error_reason=f"All channels failed ({', '.join(failed_channels)}): {last_error}",
        dedupe_key=dedupe_key,
        scheduled_for=scheduled_for or now,
        created_at=now,
    )
    session.add(failed_record)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        return session.exec(
            select(NotificationOutbox).where(NotificationOutbox.dedupe_key == dedupe_key)
        ).first()

    _create_attention_item(
        session,
        student.id,
        last_attention_type,
        f"All delivery channels failed for '{step}'",
        f"Tried {', '.join(failed_channels)} for {recipient_role}. Last error: {last_error}",
        now,
    )
    session.add(
        EventLog(
            student_id=student.id,
            event_type="NOTIFICATION_FAILED",
            message=f"FAILED to deliver '{step}' to {recipient_role} across {', '.join(failed_channels)}: {last_error}",
            meta={"step": step, "failed_channels": failed_channels, "error": last_error},
            created_at=now,
        )
    )
    return failed_record
