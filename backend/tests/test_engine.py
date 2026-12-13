from datetime import datetime, timedelta

import pytest
from app.adaptive import get_next_question, seed_default_questions
from app.clock import apply_quiet_hours, compute_next_reminder_time, ist_to_naive_utc, to_ist
from app.engine import (
    get_or_create_config,
    process_due_jobs,
    record_first_login,
    reset_demo_data,
    start_onboarding,
    submit_onboarding_answer,
    submit_parent_form,
    trigger_stage6_nudge,
)
from app.models import (
    AttentionItem,
    NotificationOutbox,
    OnboardingStage,
    Student,
    TriggerSource,
)
from sqlmodel import Session, SQLModel, create_engine, select


@pytest.fixture()
def session():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        get_or_create_config(s)
        seed_default_questions(s)
        yield s


# ---------------------------------------------------------------------------
# 1. IST Quiet Hours Math (regardless of host timezone)
# ---------------------------------------------------------------------------
def test_quiet_hours_10pm_ist_shifts_to_8am_next_day():
    # 22:00 IST on 14 Dec 2026 == 16:30 UTC on 14 Dec 2026
    utc_10pm_ist = datetime(2026, 12, 14, 16, 30, 0)
    adjusted, was_shifted = apply_quiet_hours(utc_10pm_ist, start_hour=8, end_hour=20)
    assert was_shifted is True
    local = to_ist(adjusted)
    assert (local.year, local.month, local.day, local.hour, local.minute) == (2026, 12, 15, 8, 0)


def test_quiet_hours_3am_ist_shifts_to_8am_same_day():
    # 03:30 IST on 15 Dec 2026 == 22:00 UTC on 14 Dec 2026
    utc_3am_ist = datetime(2026, 12, 14, 22, 0, 0)
    adjusted, was_shifted = apply_quiet_hours(utc_3am_ist, start_hour=8, end_hour=20)
    assert was_shifted is True
    local = to_ist(adjusted)
    assert (local.year, local.month, local.day, local.hour, local.minute) == (2026, 12, 15, 8, 0)


def test_quiet_hours_daytime_unchanged():
    # 14:30 IST == 09:00 UTC
    utc_230pm_ist = datetime(2026, 12, 14, 9, 0, 0)
    adjusted, was_shifted = apply_quiet_hours(utc_230pm_ist, start_hour=8, end_hour=20)
    assert was_shifted is False
    assert adjusted == utc_230pm_ist


def test_4h_reminder_from_6pm_ist_lands_at_8am_next_day():
    # 18:00 IST + 4h = 22:00 IST -> must shift to 08:00 IST next day
    utc_6pm_ist = datetime(2026, 12, 14, 12, 30, 0)
    next_utc, shifted = compute_next_reminder_time(utc_6pm_ist, 4.0, start_hour=8, end_hour=20)
    assert shifted is True
    local = to_ist(next_utc)
    assert (local.day, local.hour, local.minute) == (15, 8, 0)


# ---------------------------------------------------------------------------
# 2. Idempotency (Stage 1 duplicate webhooks / double clicks)
# ---------------------------------------------------------------------------
def test_duplicate_webhook_never_starts_twice(session: Session):
    stu1, dup1 = start_onboarding(
        session=session,
        idempotency_key="razorpay:evt_abc123",
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name="Rohan Verma",
        parent_name="Suresh Verma",
        parent_phone="+919999988888",
        parent_email="suresh@example.com",
    )
    stu2, dup2 = start_onboarding(
        session=session,
        idempotency_key="razorpay:evt_abc123",
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name="Rohan Verma",
        parent_name="Suresh Verma",
        parent_phone="+919999988888",
        parent_email="suresh@example.com",
    )
    assert dup1 is False
    assert dup2 is True
    assert stu1.id == stu2.id
    assert len(session.exec(select(Student)).all()) == 1
    # Only 2 initial notifications: parent link + CRO notice (zero duplicates)
    assert len(session.exec(select(NotificationOutbox)).all()) == 2


# ---------------------------------------------------------------------------
# 3. Retry, Channel Fallback & Nothing Fails Silently
# ---------------------------------------------------------------------------
def test_whatsapp_failure_falls_back_to_sms_and_flags_attention(session: Session):
    cfg = get_or_create_config(session)
    cfg.simulate_whatsapp_fail = True
    session.add(cfg)
    session.commit()

    student, _ = start_onboarding(
        session=session,
        idempotency_key="trial:fallback_test",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Kabir Rao",
        parent_name="Meera Rao",
        parent_phone="+919876512345",
        parent_email="meera@example.com",
    )
    parent_notif = session.exec(
        select(NotificationOutbox).where(
            NotificationOutbox.student_id == student.id,
            NotificationOutbox.recipient_role == "parent",
        )
    ).first()
    assert parent_notif is not None
    assert parent_notif.channel == "sms"
    assert parent_notif.fallback_from == "whatsapp"
    assert parent_notif.status == "FALLBACK_SENT"

    alerts = session.exec(select(AttentionItem).where(AttentionItem.student_id == student.id)).all()
    assert len(alerts) == 1
    assert "fallback" in alerts[0].title.lower()


def test_invalid_phone_and_bounced_email_flagged_in_needs_attention(session: Session):
    student, _ = start_onboarding(
        session=session,
        idempotency_key="trial:invalid_contacts",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Test Kid",
        parent_name="Test Parent",
        parent_phone="12345",
        parent_email="bounced-user@example.com",
    )
    parent_notif = session.exec(
        select(NotificationOutbox).where(
            NotificationOutbox.student_id == student.id,
            NotificationOutbox.recipient_role == "parent",
        )
    ).first()
    assert parent_notif.status == "FAILED"
    alerts = session.exec(select(AttentionItem).where(AttentionItem.student_id == student.id)).all()
    assert len(alerts) >= 1


# ---------------------------------------------------------------------------
# 4. Restart-Safety, Reminders & Escalation (Stage 3)
# ---------------------------------------------------------------------------
def test_scheduler_reminders_and_escalation_are_idempotent(session: Session):
    student, _ = start_onboarding(
        session=session,
        idempotency_key="razorpay:evt_esc_001",
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name="Anvi Joshi",
        parent_name="Neha Joshi",
        parent_phone="+919800011122",
        parent_email="neha@example.com",
    )
    # Place student reminder due at 10:00 AM IST on a fixed date
    due_10am_ist = ist_to_naive_utc(datetime(2026, 12, 20, 10, 0, 0))
    student.next_reminder_at = due_10am_ist
    session.add(student)
    session.commit()

    # Running tick twice at same timestamp must send reminder #1 only ONCE
    r1 = process_due_jobs(session, now=due_10am_ist)
    r2 = process_due_jobs(session, now=due_10am_ist)
    assert r1["reminders_sent"] == 1
    assert r2["reminders_sent"] == 0

    session.refresh(student)
    assert student.reminder_count == 1

    # Advance through reminder #2, #3, and escalation
    for _ in range(3):
        t = student.next_reminder_at
        # Force tick into active window (10:00 AM IST same/next day)
        tick_time = t if 8 <= to_ist(t).hour < 20 else t + timedelta(hours=10)
        process_due_jobs(session, now=tick_time)
        session.refresh(student)

    assert student.stage == OnboardingStage.ESCALATED.value
    assert student.ai_escalation_brief is not None


def test_quiet_hours_defers_due_reminder_at_night(session: Session):
    student, _ = start_onboarding(
        session=session,
        idempotency_key="trial:night_defer",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Dev Patel",
        parent_name="Kiran Patel",
        parent_phone="+919822233344",
        parent_email="kiran@example.com",
    )
    night_10pm_ist = ist_to_naive_utc(datetime(2026, 12, 20, 22, 0, 0))
    student.next_reminder_at = night_10pm_ist - timedelta(minutes=1)
    session.add(student)
    session.commit()

    res = process_due_jobs(session, now=night_10pm_ist)
    assert res["reminders_sent"] == 0
    assert res["deferred_quiet_hours"] == 1

    session.refresh(student)
    shifted_ist = to_ist(student.next_reminder_at)
    assert (shifted_ist.day, shifted_ist.hour, shifted_ist.minute) == (21, 8, 0)


# ---------------------------------------------------------------------------
# 5. Stage 4 & Stage 5 Adaptive Onboarding (No Contradictory Questions!)
# ---------------------------------------------------------------------------
def test_stage4_and_stage5_adaptive_no_contradictions(session: Session):
    student, _ = start_onboarding(
        session=session,
        idempotency_key="razorpay:full_flow",
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name="Mira Kulkarni",
        parent_name="Aditi Kulkarni",
        parent_phone="+919833344455",
        parent_email="aditi@example.com",
    )
    student, already = submit_parent_form(
        session,
        student.parent_form_token,
        {"student_phone": "+919833300099", "school_name": "DPS", "city": "Gurugram"},
    )
    assert already is False
    assert student.stage == OnboardingStage.FORM_SUBMITTED.value

    # First login stops reminders
    student, _ = record_first_login(session, student.student_app_token)
    assert student.stage == OnboardingStage.APP_LOGGED_IN.value
    assert student.next_reminder_at is None

    # Answer "No" to preparing_exam -> exam_target & exam_hours_per_day MUST NEVER appear
    submit_onboarding_answer(session, student.student_app_token, "primary_goal", "Meet mentors & explore careers")
    submit_onboarding_answer(session, student.student_app_token, "preparing_exam", "No")
    next_q, _, _ = get_next_question(session, student.onboarding_answers)
    assert next_q is not None
    assert next_q.key == "daily_checkin_time"

    result = submit_onboarding_answer(session, student.student_app_token, "daily_checkin_time", "5:00 PM - 6:00 PM")
    assert result["completed"] is True
    assert result["stage"] == OnboardingStage.ONBOARDED.value
    assert "exam_target" not in result["answers"]
    assert result["ai_welcome_summary"]


# ---------------------------------------------------------------------------
# 6. Heartbeat, Stage 6 Nudges & Reset Demo Data
# ---------------------------------------------------------------------------
def test_scheduler_persists_heartbeat(session: Session):
    t = ist_to_naive_utc(datetime(2026, 12, 20, 11, 0, 0))
    res = process_due_jobs(session, now=t, source="cron")
    cfg = get_or_create_config(session)
    assert cfg.last_tick_source == "cron"
    assert cfg.last_tick_at == t
    assert res["source"] == "cron"
    assert cfg.last_tick_summary is not None


def test_stage6_nudge_respects_quiet_hours_and_sends(session: Session):
    student, _ = start_onboarding(
        session=session,
        idempotency_key="trial:stage6",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Tara Singh",
        parent_name="Amit Singh",
        parent_phone="+919844455566",
        parent_email="amit@example.com",
        student_phone="+919844400011",
    )
    cfg = get_or_create_config(session)
    # Move simulated clock to 11 PM IST -> must HOLD nudge
    now_real = datetime.utcnow()
    target_11pm = ist_to_naive_utc(datetime(2026, 12, 20, 23, 0, 0))
    cfg.clock_offset_seconds = (target_11pm - now_real).total_seconds()
    session.add(cfg)
    session.commit()

    held = trigger_stage6_nudge(session, student, "missed_study_log")
    assert held["sent"] is False
    assert held["deferred"] is True

    # Move simulated clock to 11 AM IST -> must SEND to student, parent & CRO
    target_11am = ist_to_naive_utc(datetime(2026, 12, 21, 11, 0, 0))
    cfg.clock_offset_seconds = (target_11am - now_real).total_seconds()
    session.add(cfg)
    session.commit()

    sent = trigger_stage6_nudge(session, student, "missed_mentor_session")
    assert sent["sent"] is True
    assert sent["deferred"] is False


def test_reset_demo_data_restores_clean_state(session: Session):
    start_onboarding(
        session=session,
        idempotency_key="trial:extra_1",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Extra Kid",
        parent_name="Extra Parent",
        parent_phone="+919855566677",
        parent_email="extra@example.com",
    )
    res = reset_demo_data(session)
    assert res["reset"] is True
    students = session.exec(select(Student)).all()
    assert len(students) == 2
