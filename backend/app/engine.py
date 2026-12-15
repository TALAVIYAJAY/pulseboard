"""
Core idempotent onboarding workflow engine (Stages 1 -> 5) & stateless scheduler.

Design highlights:
- Single unified entry point (`start_onboarding`) for BOTH Razorpay payment webhooks
  and Admin "Grant Trial" clicks — guaranteed identical behavior & idempotency via
  unique `IdempotencyRecord.idempotency_key`.
- All scheduled reminders live in Postgres/SQLite (`Student.next_reminder_at`).
  Restarting the server loses zero students and sends zero duplicates.
- `process_due_jobs(session, now)` is completely stateless so it runs identically:
  1) In a local background asyncio loop,
  2) Via Vercel Cron / external cron hitting POST /api/cron/tick,
  3) Immediately on Fast-Forward Time in the Admin Panel.
"""

import secrets
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from .adaptive import get_next_question, prune_contradictory_answers, seed_default_questions
from .ai import generate_escalation_brief, generate_welcome_summary
from .clock import (
    apply_quiet_hours,
    compute_next_reminder_time,
    format_ist,
    get_simulated_now,
    is_within_active_window,
)
from .config import settings
from .models import (
    AttentionItem,
    AttentionType,
    EventLog,
    IdempotencyRecord,
    NotificationChannel,
    NotificationOutbox,
    NotificationStatus,
    OnboardingStage,
    QuestionNode,
    Student,
    SystemConfig,
    TriggerSource,
)
from .notifications import dispatch_with_fallback


def get_or_create_config(session: Session) -> SystemConfig:
    cfg = session.exec(select(SystemConfig).where(SystemConfig.id == 1)).first()
    if not cfg:
        cfg = SystemConfig(id=1)
        session.add(cfg)
        session.commit()
        session.refresh(cfg)
    return cfg


def current_now(session: Session) -> datetime:
    cfg = get_or_create_config(session)
    return get_simulated_now(cfg.clock_offset_seconds)


def _render_template(template: str, **kwargs: Any) -> str:
    try:
        return template.format(**kwargs)
    except KeyError:
        return template


def _build_link(base_url: str, path: str) -> str:
    base = (base_url or settings.APP_BASE_URL or "http://localhost:3000").rstrip("/")
    return f"{base}{path}"


def _send_stage2_parent_link(
    session: Session,
    student: Student,
    cfg: SystemConfig,
    now: datetime,
    base_url: str = "",
    dedupe_suffix: str = "initial",
) -> None:
    link = _build_link(base_url, f"/onboard/{student.parent_form_token}")
    tpl = cfg.message_templates.get(
        "parent_onboarding_link",
        "Hi {parent_name}, complete {student_name}'s onboarding: {link}",
    )
    body = _render_template(
        tpl,
        parent_name=student.parent_name,
        student_name=student.student_name,
        expiry_hours=cfg.link_expiry_hours,
        link=link,
    )
    dispatch_with_fallback(
        session=session,
        student=student,
        config=cfg,
        step="parent_onboarding_link",
        recipient_role="parent",
        body=body,
        now=now,
        phone=student.parent_phone,
        email=student.parent_email,
        subject=f"Complete {student.student_name}'s Pulseboard Onboarding",
        dedupe_key=f"{student.id}:parent_onboarding_link:{dedupe_suffix}",
    )


def _send_stage2_cro_notice(
    session: Session,
    student: Student,
    cfg: SystemConfig,
    now: datetime,
    dedupe_suffix: str = "initial",
) -> None:
    tpl = cfg.message_templates.get(
        "cro_new_student",
        "New student entered onboarding ({trigger_source}): {student_name}",
    )
    body = _render_template(
        tpl,
        trigger_source=student.trigger_source,
        student_name=student.student_name,
        parent_name=student.parent_name,
        parent_phone=student.parent_phone,
        cro_name=student.cro_name,
    )
    dispatch_with_fallback(
        session=session,
        student=student,
        config=cfg,
        step="cro_new_student",
        recipient_role="cro",
        body=body,
        now=now,
        email=student.cro_contact,
        subject=f"New Onboarding: {student.student_name}",
        dedupe_key=f"{student.id}:cro_new_student:{dedupe_suffix}",
        preferred_channels=[NotificationChannel.INTERNAL_CRO.value],
    )


def _send_stage4_apk_links(
    session: Session,
    student: Student,
    cfg: SystemConfig,
    now: datetime,
    base_url: str = "",
    dedupe_suffix: str = "initial",
) -> None:
    student_app_link = _build_link(base_url, f"/student-app/{student.student_app_token}")
    parent_tpl = cfg.message_templates.get(
        "apk_download_parent",
        "Thank you {parent_name}! Download app: {apk_url} | First login: {student_app_link}",
    )
    parent_body = _render_template(
        parent_tpl,
        parent_name=student.parent_name,
        student_name=student.student_name,
        apk_url=cfg.apk_download_url,
        student_app_link=student_app_link,
    )
    dispatch_with_fallback(
        session=session,
        student=student,
        config=cfg,
        step="apk_download_parent",
        recipient_role="parent",
        body=parent_body,
        now=now,
        phone=student.parent_phone,
        email=student.parent_email,
        subject=f"Download Pulseboard App for {student.student_name}",
        dedupe_key=f"{student.id}:apk_download_parent:{dedupe_suffix}",
    )

    if student.student_phone:
        stu_tpl = cfg.message_templates.get(
            "apk_download_student",
            "Hey {student_name}! Download the app: {apk_url} | First login: {student_app_link}",
        )
        stu_body = _render_template(
            stu_tpl,
            student_name=student.student_name,
            apk_url=cfg.apk_download_url,
            student_app_link=student_app_link,
        )
        dispatch_with_fallback(
            session=session,
            student=student,
            config=cfg,
            step="apk_download_student",
            recipient_role="student",
            body=stu_body,
            now=now,
            phone=student.student_phone,
            email=None,
            subject="Your Pulseboard App Link",
            dedupe_key=f"{student.id}:apk_download_student:{dedupe_suffix}",
            preferred_channels=[NotificationChannel.WHATSAPP.value, NotificationChannel.SMS.value],
        )


def start_onboarding(
    session: Session,
    idempotency_key: str,
    trigger_source: TriggerSource,
    student_name: str,
    parent_name: str,
    parent_phone: str,
    parent_email: str,
    student_phone: str | None = None,
    grade: str | None = None,
    external_id: str | None = None,
    base_url: str = "",
) -> tuple[Student, bool]:
    """
    Stage 1 -> Stage 2 idempotent entry point.

    Returns (student, is_duplicate).
    If idempotency_key has already been processed, returns the existing student
    with is_duplicate=True and sends ZERO duplicate notifications.
    """
    existing_idem = session.exec(
        select(IdempotencyRecord).where(IdempotencyRecord.idempotency_key == idempotency_key)
    ).first()
    if existing_idem:
        existing_student = session.exec(
            select(Student).where(Student.id == existing_idem.student_id)
        ).first()
        if existing_student:
            return existing_student, True

    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)

    next_rem, was_shifted = compute_next_reminder_time(
        now,
        cfg.reminder_interval_hours,
        cfg.quiet_hours_start_hour,
        cfg.quiet_hours_end_hour,
    )

    student = Student(
        external_id=external_id or idempotency_key,
        student_name=student_name.strip(),
        student_phone=(student_phone or "").strip() or None,
        parent_name=parent_name.strip(),
        parent_phone=parent_phone.strip(),
        parent_email=parent_email.strip(),
        grade=grade,
        cro_name=cfg.default_cro_name,
        cro_contact=cfg.default_cro_contact,
        trigger_source=trigger_source.value,
        stage=OnboardingStage.LINK_SENT.value,
        stage_entered_at=now,
        next_reminder_at=next_rem,
        last_reminder_note=(
            f"Scheduled next reminder for {format_ist(next_rem)}"
            + (" (pushed to morning quiet-hours start)" if was_shifted else "")
        ),
        parent_form_token=secrets.token_urlsafe(24),
        parent_form_expires_at=now + timedelta(hours=cfg.link_expiry_hours),
        student_app_token=secrets.token_urlsafe(24),
        created_at=now,
        updated_at=now,
    )
    session.add(student)
    session.flush()

    idem = IdempotencyRecord(
        idempotency_key=idempotency_key,
        source=trigger_source.value,
        student_id=student.id,
        created_at=now,
    )
    session.add(idem)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        existing_idem = session.exec(
            select(IdempotencyRecord).where(IdempotencyRecord.idempotency_key == idempotency_key)
        ).first()
        if existing_idem:
            existing_student = session.exec(
                select(Student).where(Student.id == existing_idem.student_id)
            ).first()
            if existing_student:
                return existing_student, True
        raise

    session.add(
        EventLog(
            student_id=student.id,
            event_type="ONBOARDING_STARTED",
            message=(
                f"Entered pipeline via {trigger_source.value} (key: {idempotency_key}). "
                f"Next reminder at {format_ist(next_rem)}"
                + (" [shifted out of quiet hours]" if was_shifted else "")
            ),
            meta={
                "idempotency_key": idempotency_key,
                "trigger_source": trigger_source.value,
                "next_reminder_ist": format_ist(next_rem),
                "quiet_hours_shifted": was_shifted,
            },
            created_at=now,
        )
    )

    _send_stage2_parent_link(session, student, cfg, now, base_url=base_url, dedupe_suffix="initial")
    _send_stage2_cro_notice(session, student, cfg, now, dedupe_suffix="initial")

    session.commit()
    session.refresh(student)
    return student, False


def submit_parent_form(
    session: Session,
    token: str,
    form_data: dict[str, Any],
    base_url: str = "",
) -> tuple[Student, bool]:
    """
    Stage 4 trigger: Parent submits secure onboarding form.
    Immediately transitions student -> FORM_SUBMITTED, sends APK links,
    resets reminder counter, and schedules Stage 4 follow-ups.

    Returns (student, already_submitted).
    """
    student = session.exec(select(Student).where(Student.parent_form_token == token)).first()
    if not student:
        raise ValueError("Invalid onboarding link.")

    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)

    if student.parent_form_submitted_at is not None:
        return student, True

    if now > student.parent_form_expires_at:
        raise ValueError("This onboarding link has expired. Please contact your CRO for a new link.")

    # Optional student phone updated from parent form
    submitted_student_phone = (form_data.get("student_phone") or "").strip()
    if submitted_student_phone:
        student.student_phone = submitted_student_phone

    next_rem, was_shifted = compute_next_reminder_time(
        now,
        cfg.reminder_interval_hours,
        cfg.quiet_hours_start_hour,
        cfg.quiet_hours_end_hour,
    )

    student.previous_stage = student.stage
    student.stage = OnboardingStage.FORM_SUBMITTED.value
    student.stage_entered_at = now
    student.parent_form_data = form_data
    student.parent_form_submitted_at = now
    student.apk_link_sent_at = now
    student.reminder_count = 0
    student.next_reminder_at = next_rem
    student.last_reminder_note = (
        f"APK link sent. Next install reminder at {format_ist(next_rem)}"
        + (" (pushed to morning)" if was_shifted else "")
    )
    student.updated_at = now
    session.add(student)

    # Resolve any previous stuck/escalation alerts for Stage 2/3
    prev_alerts = session.exec(
        select(AttentionItem).where(
            AttentionItem.student_id == student.id,
            AttentionItem.attention_type == AttentionType.STUCK_STUDENT.value,
            AttentionItem.resolved == False,  # noqa: E712
        )
    ).all()
    for alert in prev_alerts:
        alert.resolved = True
        alert.resolved_at = now
        session.add(alert)

    session.add(
        EventLog(
            student_id=student.id,
            event_type="PARENT_FORM_SUBMITTED",
            message=(
                f"Parent submitted onboarding form. Transitioned to FORM_SUBMITTED and sent APK link. "
                f"Next install reminder at {format_ist(next_rem)}."
            ),
            meta={"next_reminder_ist": format_ist(next_rem), "quiet_hours_shifted": was_shifted},
            created_at=now,
        )
    )

    _send_stage4_apk_links(session, student, cfg, now, base_url=base_url, dedupe_suffix="initial")

    session.commit()
    session.refresh(student)
    return student, False


def record_first_login(session: Session, student_app_token: str) -> tuple[Student, bool]:
    """
    Detect student app install / first login.
    Stops Stage 4 reminders immediately and transitions to APP_LOGGED_IN.
    """
    student = session.exec(select(Student).where(Student.student_app_token == student_app_token)).first()
    if not student:
        raise ValueError("Invalid student app token.")

    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)

    if student.first_login_at is not None:
        return student, True

    if student.parent_form_submitted_at is None:
        raise ValueError("Parent onboarding form must be submitted before student first login.")

    student.first_login_at = now
    student.previous_stage = student.stage
    student.stage = OnboardingStage.APP_LOGGED_IN.value
    student.stage_entered_at = now
    student.next_reminder_at = None
    student.last_reminder_note = "Student logged in — install reminders stopped."
    student.updated_at = now
    session.add(student)

    session.add(
        EventLog(
            student_id=student.id,
            event_type="FIRST_LOGIN_DETECTED",
            message="First app login detected via authenticated app token. Install reminders stopped.",
            created_at=now,
        )
    )
    session.commit()
    session.refresh(student)
    return student, False


def submit_onboarding_answer(
    session: Session,
    student_app_token: str,
    question_key: str,
    answer: Any,
) -> dict[str, Any]:
    """
    Stage 5 adaptive onboarding step.
    Uses strictly deterministic rules to pick next question (never contradicts prior answers).
    Generates personalized Gemini welcome summary when complete.
    """
    student = session.exec(select(Student).where(Student.student_app_token == student_app_token)).first()
    if not student:
        raise ValueError("Invalid student app token.")

    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)

    if student.parent_form_submitted_at is None:
        raise ValueError("Parent onboarding form must be submitted before answering in-app questions.")

    if student.first_login_at is None:
        raise ValueError("Student must complete first login before answering onboarding questions.")

    answers = dict(student.onboarding_answers or {})
    answers[question_key] = answer
    # Prune any answers that became contradictory after this change
    answers = prune_contradictory_answers(session, answers)
    student.onboarding_answers = answers

    next_q, answered_count, total_eligible = get_next_question(session, answers)
    next_q_dict = next_q.model_dump() if next_q else None

    completed = next_q is None
    if completed:
        student.previous_stage = student.stage
        student.stage = OnboardingStage.ONBOARDED.value
        student.stage_entered_at = now
        student.onboarded_at = now
        student.next_reminder_at = None
        student.last_reminder_note = "Onboarding complete!"
        student.ai_welcome_summary = generate_welcome_summary(student.student_name, answers)
        session.add(
            EventLog(
                student_id=student.id,
                event_type="ONBOARDING_COMPLETED",
                message=f"{student.student_name} completed adaptive onboarding ({answered_count} questions).",
                meta={"answers": answers},
                created_at=now,
            )
        )
    else:
        session.add(
            EventLog(
                student_id=student.id,
                event_type="ADAPTIVE_ANSWER_SAVED",
                message=f"Answered '{question_key}' = '{answer}'. Next question: '{next_q.key}'.",
                meta={"question_key": question_key, "answer": answer, "next_question": next_q.key},
                created_at=now,
            )
        )

    student.updated_at = now
    session.add(student)
    session.commit()
    session.refresh(student)

    return {
        "completed": completed,
        "answered_count": answered_count,
        "total_eligible": total_eligible,
        "answers": student.onboarding_answers,
        "next_question": next_q_dict,
        "ai_welcome_summary": student.ai_welcome_summary,
        "stage": student.stage,
    }


def _escalate_student(session: Session, student: Student, cfg: SystemConfig, now: datetime) -> None:
    failed_notifs = session.exec(
        select(NotificationOutbox).where(
            NotificationOutbox.student_id == student.id,
            NotificationOutbox.status.in_(
                [NotificationStatus.FAILED.value, NotificationStatus.FALLBACK_SENT.value]
            ),
        )
    ).all()
    recent_errors = [n.error_reason for n in failed_notifs if n.error_reason]

    ai_brief = generate_escalation_brief(
        student_name=student.student_name,
        stage=student.stage,
        reminder_count=student.reminder_count,
        parent_name=student.parent_name,
        recent_errors=recent_errors,
        cro_name=student.cro_name,
    )

    prev_stage = student.stage
    student.previous_stage = prev_stage
    student.stage = OnboardingStage.ESCALATED.value
    student.stage_entered_at = now
    student.next_reminder_at = None
    student.ai_escalation_brief = ai_brief
    student.last_reminder_note = f"Escalated to {student.cro_name} after {student.reminder_count} reminders."
    student.updated_at = now
    session.add(student)

    tpl = cfg.message_templates.get(
        "cro_escalation",
        "ESCALATION: {student_name} stuck at {stage} after {reminder_no} reminders. {ai_brief}",
    )
    body = _render_template(
        tpl,
        student_name=student.student_name,
        stage=prev_stage,
        reminder_no=student.reminder_count,
        ai_brief=ai_brief,
    )
    dispatch_with_fallback(
        session=session,
        student=student,
        config=cfg,
        step="cro_escalation",
        recipient_role="cro",
        body=body,
        now=now,
        email=student.cro_contact,
        subject=f"ESCALATION: {student.student_name} ({prev_stage})",
        dedupe_key=f"{student.id}:cro_escalation:{prev_stage}",
        preferred_channels=[NotificationChannel.INTERNAL_CRO.value],
    )

    session.add(
        AttentionItem(
            student_id=student.id,
            attention_type=AttentionType.STUCK_STUDENT.value,
            title=f"Escalated after {student.reminder_count} reminders ({prev_stage})",
            details=f"{student.student_name} did not advance from {prev_stage}. Escalated to CRO {student.cro_name}.",
            ai_brief=ai_brief,
            created_at=now,
        )
    )
    session.add(
        EventLog(
            student_id=student.id,
            event_type="STUDENT_ESCALATED",
            message=f"Max reminders ({cfg.max_reminders}) reached at {prev_stage}. Escalated to CRO {student.cro_name}.",
            meta={"previous_stage": prev_stage, "ai_brief": ai_brief},
            created_at=now,
        )
    )


def process_due_jobs(
    session: Session,
    now: datetime | None = None,
    base_url: str = "",
    source: str = "manual",
) -> dict[str, Any]:
    """
    Stateless, idempotent, restart-safe scheduler tick.

    Checks all active (non-paused) students whose `next_reminder_at <= now`:
    - If `now` falls outside IST quiet hours, shifts `next_reminder_at` forward to 8:00 AM IST
      (never sends at night, never skips!).
    - Otherwise sends the reminder (deduped by stage + reminder number) and schedules the next one.
    - If `reminder_count >= max_reminders`, escalates to CRO with an AI brief.
    """
    cfg = get_or_create_config(session)
    tick_now = now or get_simulated_now(cfg.clock_offset_seconds)

    due_students = session.exec(
        select(Student).where(
            Student.stage.in_([OnboardingStage.LINK_SENT.value, OnboardingStage.FORM_SUBMITTED.value]),
            Student.is_paused == False,  # noqa: E712
            Student.next_reminder_at != None,  # noqa: E711
            Student.next_reminder_at <= tick_now,
        )
    ).all()

    reminders_sent = 0
    shifted_for_quiet_hours = 0
    escalated = 0

    for student in due_students:
        # Double-check IST quiet hours at actual send time (handles arbitrary fast-forwards)
        if not is_within_active_window(tick_now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour):
            adjusted, _ = apply_quiet_hours(tick_now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour)
            student.next_reminder_at = adjusted
            student.last_reminder_note = f"Held for quiet hours — shifted to {format_ist(adjusted)}"
            student.updated_at = tick_now
            session.add(student)
            session.add(
                EventLog(
                    student_id=student.id,
                    event_type="QUIET_HOURS_DEFERRED",
                    message=(
                        f"Reminder fell inside quiet hours ({format_ist(tick_now)}). "
                        f"Deferred to {format_ist(adjusted)}."
                    ),
                    meta={"deferred_to_ist": format_ist(adjusted)},
                    created_at=tick_now,
                )
            )
            shifted_for_quiet_hours += 1
            continue

        if student.reminder_count >= cfg.max_reminders:
            _escalate_student(session, student, cfg, tick_now)
            escalated += 1
            continue

        next_no = student.reminder_count + 1
        student.reminder_count = next_no
        student.last_reminder_at = tick_now

        if student.stage == OnboardingStage.LINK_SENT.value:
            link = _build_link(base_url, f"/onboard/{student.parent_form_token}")
            tpl = cfg.message_templates.get(
                "parent_form_reminder",
                "Reminder #{reminder_no}: finish {student_name}'s onboarding: {link}",
            )
            body = _render_template(
                tpl,
                reminder_no=next_no,
                parent_name=student.parent_name,
                student_name=student.student_name,
                link=link,
            )
            dispatch_with_fallback(
                session=session,
                student=student,
                config=cfg,
                step="parent_form_reminder",
                recipient_role="parent",
                body=body,
                now=tick_now,
                phone=student.parent_phone,
                email=student.parent_email,
                subject=f"Reminder #{next_no}: {student.student_name}'s onboarding",
                dedupe_key=f"{student.id}:LINK_SENT:rem_{next_no}",
                scheduled_for=student.next_reminder_at,
            )
            # Also notify CRO on parent form reminder (Stage 3 requirement)
            dispatch_with_fallback(
                session=session,
                student=student,
                config=cfg,
                step="cro_form_reminder",
                recipient_role="cro",
                body=f"Reminder #{next_no} sent to {student.parent_name} for {student.student_name} (stage: LINK_SENT).",
                now=tick_now,
                email=student.cro_contact,
                subject=f"CRO Copy — Reminder #{next_no} ({student.student_name})",
                dedupe_key=f"{student.id}:LINK_SENT:cro_rem_{next_no}",
                preferred_channels=[NotificationChannel.INTERNAL_CRO.value],
            )
        else:
            student_app_link = _build_link(base_url, f"/student-app/{student.student_app_token}")
            tpl = cfg.message_templates.get(
                "install_reminder",
                "Reminder #{reminder_no}: install app {apk_url} | {student_app_link}",
            )
            body = _render_template(
                tpl,
                reminder_no=next_no,
                student_name=student.student_name,
                apk_url=cfg.apk_download_url,
                student_app_link=student_app_link,
            )
            dispatch_with_fallback(
                session=session,
                student=student,
                config=cfg,
                step="install_reminder",
                recipient_role="parent",
                body=body,
                now=tick_now,
                phone=student.parent_phone,
                email=student.parent_email,
                subject=f"Reminder #{next_no}: Install app for {student.student_name}",
                dedupe_key=f"{student.id}:FORM_SUBMITTED:rem_{next_no}",
                scheduled_for=student.next_reminder_at,
            )
            if student.student_phone:
                dispatch_with_fallback(
                    session=session,
                    student=student,
                    config=cfg,
                    step="install_reminder_student",
                    recipient_role="student",
                    body=body,
                    now=tick_now,
                    phone=student.student_phone,
                    dedupe_key=f"{student.id}:FORM_SUBMITTED:stu_rem_{next_no}",
                    preferred_channels=[NotificationChannel.WHATSAPP.value, NotificationChannel.SMS.value],
                )

        if next_no >= cfg.max_reminders:
            # Schedule final escalation check after one more interval (quiet-hours aware)
            esc_at, shifted = compute_next_reminder_time(
                tick_now,
                cfg.reminder_interval_hours,
                cfg.quiet_hours_start_hour,
                cfg.quiet_hours_end_hour,
            )
            student.next_reminder_at = esc_at
            student.last_reminder_note = (
                f"Sent final reminder #{next_no}. Auto-escalation scheduled for {format_ist(esc_at)}"
                + (" (shifted out of quiet hours)" if shifted else "")
            )
        else:
            next_at, shifted = compute_next_reminder_time(
                tick_now,
                cfg.reminder_interval_hours,
                cfg.quiet_hours_start_hour,
                cfg.quiet_hours_end_hour,
            )
            student.next_reminder_at = next_at
            student.last_reminder_note = (
                f"Sent reminder #{next_no}. Next due at {format_ist(next_at)}"
                + (" (shifted out of quiet hours)" if shifted else "")
            )

        student.updated_at = tick_now
        session.add(student)
        reminders_sent += 1

    summary = (
        f"Checked {len(due_students)} due · Sent {reminders_sent} · "
        f"Deferred {shifted_for_quiet_hours} · Escalated {escalated}"
    )
    cfg.last_tick_at = tick_now
    cfg.last_tick_source = source
    cfg.last_tick_summary = summary
    cfg.updated_at = tick_now
    session.add(cfg)

    session.commit()
    return {
        "tick_time_utc": tick_now.isoformat(),
        "tick_time_ist": format_ist(tick_now),
        "source": source,
        "processed_due": len(due_students),
        "reminders_sent": reminders_sent,
        "deferred_quiet_hours": shifted_for_quiet_hours,
        "escalated": escalated,
        "summary": summary,
    }


def manual_resend_step(session: Session, student: Student, base_url: str = "") -> dict[str, Any]:
    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)
    suffix = f"manual_{int(now.timestamp())}"

    if student.stage in (OnboardingStage.LINK_SENT.value, OnboardingStage.ESCALATED.value) and not student.parent_form_submitted_at:
        _send_stage2_parent_link(session, student, cfg, now, base_url=base_url, dedupe_suffix=suffix)
        step = "parent_onboarding_link"
    elif student.stage in (OnboardingStage.FORM_SUBMITTED.value, OnboardingStage.ESCALATED.value) and not student.first_login_at:
        _send_stage4_apk_links(session, student, cfg, now, base_url=base_url, dedupe_suffix=suffix)
        step = "apk_download_parent"
    else:
        return {"resent": False, "message": "No pending link step for this student's current stage."}

    session.add(
        EventLog(
            student_id=student.id,
            event_type="MANUAL_RESEND",
            message=f"Admin manually resent '{step}'.",
            created_at=now,
        )
    )
    session.commit()
    return {"resent": True, "step": step}


def trigger_stage6_nudge(
    session: Session,
    student: Student,
    nudge_type: str,
) -> dict[str, Any]:
    """
    Working Stage 6 example: Ongoing engagement nudges for onboarded students.
    Respects IST quiet hours — if triggered during quiet hours, logs deferral
    instead of spamming at night.
    """
    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)
    suffix = f"{nudge_type}_{int(now.timestamp())}"

    if not is_within_active_window(now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour):
        release_at, _ = apply_quiet_hours(now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour)
        session.add(
            EventLog(
                student_id=student.id,
                event_type="STAGE6_QUIET_HOURS_HELD",
                message=(
                    f"Stage 6 nudge '{nudge_type}' held due to quiet hours ({format_ist(now)}). "
                    f"Would send at {format_ist(release_at)}."
                ),
                created_at=now,
            )
        )
        session.commit()
        return {
            "sent": False,
            "deferred": True,
            "deferred_until_ist": format_ist(release_at),
            "message": f"Quiet hours active — nudge held until {format_ist(release_at)}.",
        }

    if nudge_type == "missed_study_log":
        stu_body = (
            f"Hey {student.student_name}! Friendly check-in — your daily study log for today "
            f"isn't in yet. Drop a quick 2-minute update in the app!"
        )
        par_body = (
            f"Hi {student.parent_name}, {student.student_name} hasn't submitted today's study log yet. "
            f"A quick gentle nudge from you helps keep the streak alive!"
        )
        if student.student_phone:
            dispatch_with_fallback(
                session=session,
                student=student,
                config=cfg,
                step="stage6_study_log_student",
                recipient_role="student",
                body=stu_body,
                now=now,
                phone=student.student_phone,
                dedupe_key=f"{student.id}:stage6:{suffix}:student",
                preferred_channels=[NotificationChannel.WHATSAPP.value, NotificationChannel.SMS.value],
            )
        dispatch_with_fallback(
            session=session,
            student=student,
            config=cfg,
            step="stage6_study_log_parent",
            recipient_role="parent",
            body=par_body,
            now=now,
            phone=student.parent_phone,
            email=student.parent_email,
            subject=f"Daily study log nudge for {student.student_name}",
            dedupe_key=f"{student.id}:stage6:{suffix}:parent",
        )
        msg = "Sent missed study log nudge to student & parent."
    elif nudge_type == "missed_mentor_session":
        summary = (
            f"Missed 1:1 mentor session alert for {student.student_name}. "
            f"Please reschedule via the app or reply to {student.cro_name}."
        )
        if student.student_phone:
            dispatch_with_fallback(
                session=session,
                student=student,
                config=cfg,
                step="stage6_mentor_missed_student",
                recipient_role="student",
                body=summary,
                now=now,
                phone=student.student_phone,
                dedupe_key=f"{student.id}:stage6:{suffix}:student",
                preferred_channels=[NotificationChannel.WHATSAPP.value, NotificationChannel.SMS.value],
            )
        dispatch_with_fallback(
            session=session,
            student=student,
            config=cfg,
            step="stage6_mentor_missed_parent",
            recipient_role="parent",
            body=summary,
            now=now,
            phone=student.parent_phone,
            email=student.parent_email,
            subject=f"Missed mentor session: {student.student_name}",
            dedupe_key=f"{student.id}:stage6:{suffix}:parent",
        )
        dispatch_with_fallback(
            session=session,
            student=student,
            config=cfg,
            step="stage6_mentor_missed_cro",
            recipient_role="cro",
            body=f"CRO Alert: {student.student_name} missed a scheduled mentor session. Follow up with {student.parent_name}.",
            now=now,
            email=student.cro_contact,
            subject=f"CRO Alert — Missed mentor session ({student.student_name})",
            dedupe_key=f"{student.id}:stage6:{suffix}:cro",
            preferred_channels=[NotificationChannel.INTERNAL_CRO.value],
        )
        msg = "Sent missed mentor session alert to student, parent & CRO."
    else:
        raise ValueError(f"Unsupported nudge type: {nudge_type}")

    session.add(
        EventLog(
            student_id=student.id,
            event_type="STAGE6_NUDGE_SENT",
            message=msg,
            meta={"nudge_type": nudge_type},
            created_at=now,
        )
    )
    session.commit()
    return {"sent": True, "deferred": False, "nudge_type": nudge_type, "message": msg}


def reset_demo_data(session: Session) -> dict[str, Any]:
    """Reset students, outbox, logs, attention items, clock offset, and re-seed 2 clean demo students."""
    # Delete child tables first and flush before deleting parent Student rows (Postgres FK-safe)
    for model in (NotificationOutbox, AttentionItem, EventLog, IdempotencyRecord):
        for row in session.exec(select(model)).all():
            session.delete(row)
    session.flush()

    for model in (Student, QuestionNode):
        for row in session.exec(select(model)).all():
            session.delete(row)
    session.flush()

    cfg = get_or_create_config(session)
    cfg.clock_offset_seconds = 0.0
    cfg.simulate_whatsapp_fail = False
    cfg.simulate_sms_fail = False
    cfg.simulate_email_bounce = False
    cfg.last_tick_at = None
    cfg.last_tick_source = None
    cfg.last_tick_summary = None
    session.add(cfg)
    session.commit()
    seed_initial_data(session)
    return {"reset": True, "message": "Demo data reset cleanly with 2 fresh students."}


def seed_initial_data(session: Session) -> None:
    """Idempotent bootstrap: seeds config, default Stage 5 question tree, and 2 demo students if empty."""
    get_or_create_config(session)
    seed_default_questions(session)
    if session.exec(select(Student)).first():
        return

    start_onboarding(
        session=session,
        idempotency_key="seed_pay_aarav_001",
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name="Aarav Mehta",
        parent_name="Priya Mehta",
        parent_phone="+919876543210",
        parent_email="priya.mehta@example.com",
        student_phone="+919876500001",
        grade="Grade 9",
        external_id="pay_seed_aarav_001",
    )
    start_onboarding(
        session=session,
        idempotency_key="seed_trial_diya_002",
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name="Diya Nair",
        parent_name="Rajesh Nair",
        parent_phone="+919811122233",
        parent_email="rajesh.nair@example.com",
        student_phone="+919811100002",
        grade="Grade 10",
        external_id="trial_seed_diya_002",
    )
