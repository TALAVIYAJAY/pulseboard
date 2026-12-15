import hashlib
import hmac
import os
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .adaptive import get_next_question
from .clock import format_ist, get_simulated_now, is_within_active_window, ist_to_naive_utc, real_utcnow, to_ist
from .config import settings
from .db import get_session
from .engine import (
    current_now,
    get_or_create_config,
    manual_resend_step,
    process_due_jobs,
    record_first_login,
    reset_demo_data,
    start_onboarding,
    submit_onboarding_answer,
    submit_parent_form,
    trigger_stage6_nudge,
)
from .models import (
    AttentionItem,
    EventLog,
    NotificationOutbox,
    OnboardingStage,
    QuestionNode,
    Student,
    TriggerSource,
    utcnow,
)

router = APIRouter()


def _base_url(request: Request) -> str:
    if settings.APP_BASE_URL:
        return settings.APP_BASE_URL.rstrip("/")
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", "localhost:3000"))
    return f"{proto}://{host}".rstrip("/")


def _serialize_student(student: Student, now: datetime, session: Optional[Session] = None) -> dict[str, Any]:
    stuck_seconds = max(0.0, (now - student.stage_entered_at).total_seconds())
    answered_count = 0
    total_eligible = 0
    if session is not None:
        _, answered_count, total_eligible = get_next_question(session, student.onboarding_answers or {})
    return {
        "id": student.id,
        "external_id": student.external_id,
        "student_name": student.student_name,
        "student_phone": student.student_phone,
        "parent_name": student.parent_name,
        "parent_phone": student.parent_phone,
        "parent_email": student.parent_email,
        "grade": student.grade,
        "cro_name": student.cro_name,
        "cro_contact": student.cro_contact,
        "trigger_source": student.trigger_source,
        "stage": student.stage,
        "previous_stage": student.previous_stage,
        "is_paused": student.is_paused,
        "reminder_count": student.reminder_count,
        "next_reminder_at": student.next_reminder_at.isoformat() if student.next_reminder_at else None,
        "next_reminder_ist": format_ist(student.next_reminder_at),
        "last_reminder_at": student.last_reminder_at.isoformat() if student.last_reminder_at else None,
        "last_reminder_ist": format_ist(student.last_reminder_at),
        "last_reminder_note": student.last_reminder_note,
        "stage_entered_at": student.stage_entered_at.isoformat(),
        "stage_entered_ist": format_ist(student.stage_entered_at),
        "stuck_hours": round(stuck_seconds / 3600.0, 2),
        "parent_form_token": student.parent_form_token,
        "parent_form_expired": (
            student.parent_form_submitted_at is None and now > student.parent_form_expires_at
        ),
        "parent_form_expires_ist": format_ist(student.parent_form_expires_at),
        "parent_form_submitted_at": (
            student.parent_form_submitted_at.isoformat() if student.parent_form_submitted_at else None
        ),
        "parent_form_data": student.parent_form_data,
        "student_app_token": student.student_app_token,
        "first_login_at": student.first_login_at.isoformat() if student.first_login_at else None,
        "onboarded_at": student.onboarded_at.isoformat() if student.onboarded_at else None,
        "onboarding_answers": student.onboarding_answers,
        "answered_count": answered_count,
        "total_eligible": total_eligible,
        "ai_welcome_summary": student.ai_welcome_summary,
        "ai_escalation_brief": student.ai_escalation_brief,
        "created_at": student.created_at.isoformat(),
        "created_ist": format_ist(student.created_at),
    }


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------
class RazorpayWebhookPayload(BaseModel):
    event_id: str = Field(..., min_length=1)
    payment_id: Optional[str] = None
    event: str = "payment.captured"
    student_name: str
    parent_name: str
    parent_phone: str
    parent_email: str
    student_phone: Optional[str] = None
    grade: Optional[str] = None
    amount_inr: Optional[int] = 15000


class AdminTrialPayload(BaseModel):
    idempotency_key: Optional[str] = None
    student_name: str
    parent_name: str
    parent_phone: str
    parent_email: str
    student_phone: Optional[str] = None
    grade: Optional[str] = None


class ParentFormSubmitPayload(BaseModel):
    student_phone: Optional[str] = None
    school_name: Optional[str] = None
    city: Optional[str] = None
    preferred_mentor_topic: Optional[str] = None
    consent_accepted: bool = True


class AnswerPayload(BaseModel):
    question_key: str
    answer: Any


class ConfigUpdatePayload(BaseModel):
    reminder_interval_hours: Optional[float] = Field(default=None, gt=0, le=72)
    quiet_hours_start_hour: Optional[int] = Field(default=None, ge=0, le=23)
    quiet_hours_end_hour: Optional[int] = Field(default=None, ge=1, le=24)
    max_reminders: Optional[int] = Field(default=None, ge=1, le=20)
    link_expiry_hours: Optional[int] = Field(default=None, ge=1, le=720)
    stuck_threshold_hours: Optional[float] = Field(default=None, gt=0, le=168)
    apk_download_url: Optional[str] = None
    default_cro_name: Optional[str] = None
    default_cro_contact: Optional[str] = None
    channel_priority: Optional[list[str]] = None
    message_templates: Optional[dict[str, str]] = None
    simulate_whatsapp_fail: Optional[bool] = None
    simulate_sms_fail: Optional[bool] = None
    simulate_email_bounce: Optional[bool] = None


class QuestionPayload(BaseModel):
    key: str
    order_index: int = 0
    prompt: str
    question_type: str = "single_choice"
    options: list[str] = Field(default_factory=list)
    condition: Optional[dict[str, Any]] = None
    is_active: bool = True


class ClockAdvancePayload(BaseModel):
    hours: float = 0.0
    minutes: float = 0.0
    set_ist_hour: Optional[int] = Field(default=None, ge=0, le=23)
    set_ist_minute: int = Field(default=0, ge=0, le=59)


class Stage6NudgePayload(BaseModel):
    nudge_type: str = Field(..., pattern="^(missed_study_log|missed_mentor_session)$")


# ---------------------------------------------------------------------------
# Stage 1 Triggers (Unified, Idempotent)
# ---------------------------------------------------------------------------
@router.post("/webhooks/razorpay")
async def razorpay_webhook(
    request: Request,
    payload: RazorpayWebhookPayload,
    x_razorpay_signature: Optional[str] = Header(default=None),
    session: Session = Depends(get_session),
):
    # Optional HMAC verification (enforced whenever caller sends the header)
    if x_razorpay_signature:
        raw_body = await request.body()
        expected = hmac.new(
            settings.RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, x_razorpay_signature):
            raise HTTPException(status_code=401, detail="Invalid Razorpay webhook signature.")

    idem_key = f"razorpay:{payload.event_id}"
    student, is_duplicate = start_onboarding(
        session=session,
        idempotency_key=idem_key,
        trigger_source=TriggerSource.PAYMENT_WEBHOOK,
        student_name=payload.student_name,
        parent_name=payload.parent_name,
        parent_phone=payload.parent_phone,
        parent_email=payload.parent_email,
        student_phone=payload.student_phone,
        grade=payload.grade,
        external_id=payload.payment_id or payload.event_id,
        base_url=_base_url(request),
    )
    now = current_now(session)
    return {
        "duplicate": is_duplicate,
        "idempotency_key": idem_key,
        "message": (
            "Duplicate webhook ignored — existing onboarding returned with zero duplicate messages."
            if is_duplicate
            else "Payment webhook processed — onboarding started."
        ),
        "student": _serialize_student(student, now),
    }


@router.post("/admin/trials")
def grant_trial(
    request: Request,
    payload: AdminTrialPayload,
    session: Session = Depends(get_session),
):
    idem_key = payload.idempotency_key or (
        f"trial:{payload.parent_email.strip().lower()}:{payload.student_name.strip().lower()}"
    )
    student, is_duplicate = start_onboarding(
        session=session,
        idempotency_key=idem_key,
        trigger_source=TriggerSource.ADMIN_TRIAL,
        student_name=payload.student_name,
        parent_name=payload.parent_name,
        parent_phone=payload.parent_phone,
        parent_email=payload.parent_email,
        student_phone=payload.student_phone,
        grade=payload.grade,
        external_id=idem_key,
        base_url=_base_url(request),
    )
    now = current_now(session)
    return {
        "duplicate": is_duplicate,
        "idempotency_key": idem_key,
        "message": (
            "Duplicate trial request ignored — existing onboarding returned."
            if is_duplicate
            else "Trial granted — onboarding started."
        ),
        "student": _serialize_student(student, now),
    }


# ---------------------------------------------------------------------------
# Public Secure Parent Form (Stage 2 -> 4)
# ---------------------------------------------------------------------------
@router.get("/onboard/{token}")
def get_parent_form(token: str, session: Session = Depends(get_session)):
    student = session.exec(select(Student).where(Student.parent_form_token == token)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Onboarding link not found or invalid.")
    now = current_now(session)
    expired = student.parent_form_submitted_at is None and now > student.parent_form_expires_at
    # Strictly scoped to this student only — never exposes other students' records
    return {
        "student_name": student.student_name,
        "parent_name": student.parent_name,
        "grade": student.grade,
        "student_phone": student.student_phone,
        "cro_name": student.cro_name,
        "already_submitted": student.parent_form_submitted_at is not None,
        "expired": expired,
        "expires_ist": format_ist(student.parent_form_expires_at),
        "submitted_data": student.parent_form_data if student.parent_form_submitted_at else None,
        "student_app_token": student.student_app_token if student.parent_form_submitted_at else None,
        "apk_download_url": get_or_create_config(session).apk_download_url,
    }


@router.post("/onboard/{token}")
def post_parent_form(
    request: Request,
    token: str,
    payload: ParentFormSubmitPayload,
    session: Session = Depends(get_session),
):
    try:
        student, already = submit_parent_form(
            session=session,
            token=token,
            form_data=payload.model_dump(),
            base_url=_base_url(request),
        )
    except ValueError as exc:
        msg = str(exc)
        code = 410 if "expired" in msg.lower() else 404
        raise HTTPException(status_code=code, detail=msg)
    cfg = get_or_create_config(session)
    return {
        "already_submitted": already,
        "stage": student.stage,
        "apk_download_url": cfg.apk_download_url,
        "student_app_token": student.student_app_token,
        "message": (
            "Form was already submitted."
            if already
            else "Thank you! App download link has been sent to parent and student."
        ),
    }


# ---------------------------------------------------------------------------
# Simulated Student App & Stage 5 Adaptive Onboarding
# ---------------------------------------------------------------------------
@router.get("/student-app/{token}")
def get_student_app_state(token: str, session: Session = Depends(get_session)):
    student = session.exec(select(Student).where(Student.student_app_token == token)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Invalid student app link.")
    next_q, answered_count, total_eligible = get_next_question(session, student.onboarding_answers or {})
    return {
        "student_name": student.student_name,
        "stage": student.stage,
        "parent_form_submitted": student.parent_form_submitted_at is not None,
        "parent_form_token": student.parent_form_token,
        "first_login_completed": student.first_login_at is not None,
        "onboarded": student.stage == OnboardingStage.ONBOARDED.value,
        "answered_count": answered_count,
        "total_eligible": total_eligible,
        "answers": student.onboarding_answers,
        "next_question": next_q.model_dump() if next_q else None,
        "ai_welcome_summary": student.ai_welcome_summary,
    }


@router.post("/student-app/{token}/first-login")
def post_first_login(token: str, session: Session = Depends(get_session)):
    try:
        student, already = record_first_login(session, token)
    except ValueError as exc:
        msg = str(exc)
        code = 409 if "must be" in msg.lower() else 404
        raise HTTPException(status_code=code, detail=msg)
    next_q, answered_count, total_eligible = get_next_question(session, student.onboarding_answers or {})
    return {
        "already_logged_in": already,
        "stage": student.stage,
        "answered_count": answered_count,
        "total_eligible": total_eligible,
        "next_question": next_q.model_dump() if next_q else None,
    }


@router.post("/student-app/{token}/answer")
def post_onboarding_answer(token: str, payload: AnswerPayload, session: Session = Depends(get_session)):
    try:
        return submit_onboarding_answer(session, token, payload.question_key, payload.answer)
    except ValueError as exc:
        msg = str(exc)
        code = 409 if "must be" in msg.lower() else 404
        raise HTTPException(status_code=code, detail=msg)


# ---------------------------------------------------------------------------
# Admin Operations Console
# ---------------------------------------------------------------------------
@router.get("/admin/overview")
def admin_overview(session: Session = Depends(get_session)):
    cfg = get_or_create_config(session)
    now = get_simulated_now(cfg.clock_offset_seconds)
    students = session.exec(select(Student)).all()
    open_attention = session.exec(
        select(AttentionItem).where(AttentionItem.resolved == False)  # noqa: E712
    ).all()
    outbox = session.exec(select(NotificationOutbox)).all()

    by_stage: dict[str, int] = {}
    for s in OnboardingStage:
        by_stage[s.value] = 0
    for stu in students:
        by_stage[stu.stage] = by_stage.get(stu.stage, 0) + 1

    total = len(students)
    forms_done = sum(1 for s in students if s.parent_form_submitted_at is not None)
    logged_in = sum(1 for s in students if s.first_login_at is not None)
    escalated_count = by_stage.get(OnboardingStage.ESCALATED.value, 0)
    onboarded_count = by_stage.get(OnboardingStage.ONBOARDED.value, 0)
    total_ntf = len(outbox)
    delivered_ok = sum(1 for n in outbox if n.status in ("SENT", "RETRIED_SENT", "FALLBACK_SENT"))
    fallback_count = sum(1 for n in outbox if n.status == "FALLBACK_SENT")
    failed_or_fallback = sum(1 for n in outbox if n.status in ("FAILED", "FALLBACK_SENT"))

    commit_sha = (os.getenv("VERCEL_GIT_COMMIT_SHA") or "local")[:7]
    real_now = real_utcnow()

    return {
        "simulated_now_utc": now.isoformat(),
        "simulated_now_ist": format_ist(now),
        "real_now_ist": format_ist(real_now),
        "is_clock_simulated": abs(cfg.clock_offset_seconds) >= 60,
        "in_quiet_hours": not is_within_active_window(now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour),
        "quiet_hours_window": f"{cfg.quiet_hours_start_hour:02d}:00 - {cfg.quiet_hours_end_hour:02d}:00 IST",
        "clock_offset_seconds": cfg.clock_offset_seconds,
        "gemini_enabled": bool((settings.GEMINI_API_KEY or "").strip()),
        "total_students": total,
        "by_stage": by_stage,
        "paused_count": sum(1 for s in students if s.is_paused),
        "open_attention_count": len(open_attention),
        "total_notifications": total_ntf,
        "failed_or_fallback_count": failed_or_fallback,
        "runtime": {
            "mode": "vercel_serverless" if settings.ENVIRONMENT == "production" else "local_auto_loop",
            "poll_interval_seconds": settings.SCHEDULER_POLL_INTERVAL_SECONDS,
            "database": "sqlite" if settings.is_sqlite else "postgresql",
            "commit_sha": commit_sha,
            "last_tick_ist": format_ist(cfg.last_tick_at),
            "last_tick_source": cfg.last_tick_source,
            "last_tick_summary": cfg.last_tick_summary,
        },
        "metrics": {
            "form_completion_pct": round((forms_done / total) * 100) if total else 0,
            "install_completion_pct": round((logged_in / forms_done) * 100) if forms_done else 0,
            "onboarded_pct": round((onboarded_count / total) * 100) if total else 0,
            "escalation_pct": round((escalated_count / total) * 100) if total else 0,
            "delivery_success_pct": round((delivered_ok / total_ntf) * 100) if total_ntf else 100,
            "fallback_pct": round((fallback_count / total_ntf) * 100) if total_ntf else 0,
        },
    }


@router.get("/admin/students")
def list_students(
    stage: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
):
    now = current_now(session)
    stmt = select(Student).order_by(Student.created_at.desc())
    if stage and stage != "ALL":
        stmt = stmt.where(Student.stage == stage)
    rows = session.exec(stmt).all()
    return [_serialize_student(s, now, session) for s in rows]


@router.get("/admin/students/{student_id}")
def get_student_detail(student_id: str, session: Session = Depends(get_session)):
    student = session.exec(select(Student).where(Student.id == student_id)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    now = current_now(session)
    notifs = session.exec(
        select(NotificationOutbox)
        .where(NotificationOutbox.student_id == student_id)
        .order_by(NotificationOutbox.created_at.desc())
    ).all()
    events = session.exec(
        select(EventLog)
        .where(EventLog.student_id == student_id)
        .order_by(EventLog.created_at.desc())
    ).all()
    attention = session.exec(
        select(AttentionItem)
        .where(AttentionItem.student_id == student_id)
        .order_by(AttentionItem.created_at.desc())
    ).all()
    return {
        "student": _serialize_student(student, now),
        "notifications": [
            {**n.model_dump(), "created_ist": format_ist(n.created_at)} for n in notifs
        ],
        "events": [
            {**e.model_dump(), "created_ist": format_ist(e.created_at)} for e in events
        ],
        "attention_items": [
            {**a.model_dump(), "created_ist": format_ist(a.created_at)} for a in attention
        ],
    }


@router.post("/admin/students/{student_id}/pause")
def pause_student(student_id: str, session: Session = Depends(get_session)):
    student = session.exec(select(Student).where(Student.id == student_id)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    now = current_now(session)
    student.is_paused = True
    student.updated_at = now
    session.add(student)
    session.add(
        EventLog(
            student_id=student.id,
            event_type="AUTOMATION_PAUSED",
            message="Admin paused automated reminders for this student.",
            created_at=now,
        )
    )
    session.commit()
    return _serialize_student(student, now)


@router.post("/admin/students/{student_id}/resume")
def resume_student(student_id: str, session: Session = Depends(get_session)):
    student = session.exec(select(Student).where(Student.id == student_id)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    now = current_now(session)
    student.is_paused = False
    student.updated_at = now
    session.add(student)
    session.add(
        EventLog(
            student_id=student.id,
            event_type="AUTOMATION_RESUMED",
            message="Admin resumed automated reminders for this student.",
            created_at=now,
        )
    )
    session.commit()
    return _serialize_student(student, now)


@router.post("/admin/students/{student_id}/resend")
def resend_student_step(
    request: Request,
    student_id: str,
    session: Session = Depends(get_session),
):
    student = session.exec(select(Student).where(Student.id == student_id)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    return manual_resend_step(session, student, base_url=_base_url(request))


@router.post("/admin/students/{student_id}/nudge")
def send_stage6_nudge(
    student_id: str,
    payload: Stage6NudgePayload,
    session: Session = Depends(get_session),
):
    student = session.exec(select(Student).where(Student.id == student_id)).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    return trigger_stage6_nudge(session, student, payload.nudge_type)


@router.post("/admin/tick")
def manual_scheduler_tick(request: Request, session: Session = Depends(get_session)):
    return process_due_jobs(session, base_url=_base_url(request), source="manual")


@router.post("/admin/demo/reset")
def reset_demo(session: Session = Depends(get_session)):
    return reset_demo_data(session)


@router.get("/admin/outbox")
def list_outbox(
    limit: int = Query(default=100, ge=1, le=500),
    session: Session = Depends(get_session),
):
    rows = session.exec(
        select(NotificationOutbox).order_by(NotificationOutbox.created_at.desc()).limit(limit)
    ).all()
    student_map = {s.id: s.student_name for s in session.exec(select(Student)).all()}
    return [
        {
            **r.model_dump(),
            "student_name": student_map.get(r.student_id, r.student_id),
            "created_ist": format_ist(r.created_at),
            "scheduled_ist": format_ist(r.scheduled_for),
        }
        for r in rows
    ]


@router.get("/admin/attention")
def list_attention(
    include_resolved: bool = Query(default=False),
    session: Session = Depends(get_session),
):
    stmt = select(AttentionItem).order_by(AttentionItem.created_at.desc())
    if not include_resolved:
        stmt = stmt.where(AttentionItem.resolved == False)  # noqa: E712
    items = session.exec(stmt).all()
    student_map = {s.id: s.student_name for s in session.exec(select(Student)).all()}
    return [
        {
            **a.model_dump(),
            "student_name": student_map.get(a.student_id, a.student_id),
            "created_ist": format_ist(a.created_at),
        }
        for a in items
    ]


@router.post("/admin/attention/{item_id}/resolve")
def resolve_attention(item_id: str, session: Session = Depends(get_session)):
    item = session.exec(select(AttentionItem).where(AttentionItem.id == item_id)).first()
    if not item:
        raise HTTPException(status_code=404, detail="Attention item not found.")
    item.resolved = True
    item.resolved_at = current_now(session)
    session.add(item)
    session.commit()
    return {"resolved": True, "id": item_id}


# ---------------------------------------------------------------------------
# Config & Adaptive Question Tree Editor (no redeploy!)
# ---------------------------------------------------------------------------
@router.get("/admin/config")
def get_config(session: Session = Depends(get_session)):
    return get_or_create_config(session).model_dump()


@router.put("/admin/config")
def update_config(payload: ConfigUpdatePayload, session: Session = Depends(get_session)):
    cfg = get_or_create_config(session)
    updates = payload.model_dump(exclude_none=True)
    new_start = updates.get("quiet_hours_start_hour", cfg.quiet_hours_start_hour)
    new_end = updates.get("quiet_hours_end_hour", cfg.quiet_hours_end_hour)
    if new_start >= new_end:
        raise HTTPException(status_code=400, detail="Quiet hours start must be earlier than end hour.")
    for k, v in updates.items():
        setattr(cfg, k, v)
    cfg.updated_at = utcnow()
    session.add(cfg)
    session.commit()
    session.refresh(cfg)
    return cfg.model_dump()


@router.get("/admin/questions")
def list_questions(session: Session = Depends(get_session)):
    rows = session.exec(select(QuestionNode).order_by(QuestionNode.order_index)).all()
    return [r.model_dump() for r in rows]


@router.post("/admin/questions")
def create_question(payload: QuestionPayload, session: Session = Depends(get_session)):
    existing = session.exec(select(QuestionNode).where(QuestionNode.key == payload.key)).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Question key '{payload.key}' already exists.")
    node = QuestionNode(**payload.model_dump())
    session.add(node)
    session.commit()
    session.refresh(node)
    return node.model_dump()


@router.put("/admin/questions/{question_id}")
def update_question(question_id: str, payload: QuestionPayload, session: Session = Depends(get_session)):
    node = session.exec(select(QuestionNode).where(QuestionNode.id == question_id)).first()
    if not node:
        raise HTTPException(status_code=404, detail="Question not found.")
    for k, v in payload.model_dump().items():
        setattr(node, k, v)
    node.updated_at = utcnow()
    session.add(node)
    session.commit()
    session.refresh(node)
    return node.model_dump()


@router.delete("/admin/questions/{question_id}")
def delete_question(question_id: str, session: Session = Depends(get_session)):
    node = session.exec(select(QuestionNode).where(QuestionNode.id == question_id)).first()
    if not node:
        raise HTTPException(status_code=404, detail="Question not found.")
    session.delete(node)
    session.commit()
    return {"deleted": True, "id": question_id}


# ---------------------------------------------------------------------------
# Simulated Clock (Fast-Forward Time) & Serverless Cron Tick
# ---------------------------------------------------------------------------
@router.post("/admin/clock/advance")
def advance_clock(
    request: Request,
    payload: ClockAdvancePayload,
    session: Session = Depends(get_session),
):
    cfg = get_or_create_config(session)
    if payload.set_ist_hour is not None:
        cur_utc = get_simulated_now(cfg.clock_offset_seconds)
        cur_ist = to_ist(cur_utc)
        target_ist = cur_ist.replace(hour=payload.set_ist_hour, minute=payload.set_ist_minute, second=0, microsecond=0)
        if target_ist <= cur_ist:
            target_ist += timedelta(days=1)
        target_utc = ist_to_naive_utc(target_ist)
        delta_seconds = (target_utc - cur_utc).total_seconds()
        cfg.clock_offset_seconds += delta_seconds
    else:
        cfg.clock_offset_seconds += payload.hours * 3600.0 + payload.minutes * 60.0

    cfg.updated_at = utcnow()
    session.add(cfg)
    session.commit()
    session.refresh(cfg)

    new_now = get_simulated_now(cfg.clock_offset_seconds)
    tick_result = process_due_jobs(session, now=new_now, base_url=_base_url(request), source="fast_forward")
    return {
        "simulated_now_utc": new_now.isoformat(),
        "simulated_now_ist": format_ist(new_now),
        "in_quiet_hours": not is_within_active_window(new_now, cfg.quiet_hours_start_hour, cfg.quiet_hours_end_hour),
        "tick_result": tick_result,
    }


@router.post("/admin/clock/reset")
def reset_clock(session: Session = Depends(get_session)):
    cfg = get_or_create_config(session)
    cfg.clock_offset_seconds = 0.0
    cfg.updated_at = utcnow()
    session.add(cfg)
    session.commit()
    now = get_simulated_now(0.0)
    return {
        "simulated_now_utc": now.isoformat(),
        "simulated_now_ist": format_ist(now),
    }


@router.post("/cron/tick")
def cron_tick(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_cron_secret: Optional[str] = Header(default=None),
    session: Session = Depends(get_session),
):
    if settings.ENVIRONMENT == "production" and settings.CRON_SECRET:
        bearer = authorization.replace("Bearer ", "").strip() if authorization else ""
        provided = x_cron_secret or bearer
        if not hmac.compare_digest(provided, settings.CRON_SECRET):
            raise HTTPException(status_code=401, detail="Unauthorized cron trigger.")
    return process_due_jobs(session, base_url=_base_url(request), source="cron")
