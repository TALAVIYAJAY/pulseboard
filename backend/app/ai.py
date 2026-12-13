"""
Lightweight Gemini AI helper (uses httpx REST API — zero heavy SDK).

Where we deliberately use AI:
- Personalized welcome summary after deterministic Stage 5 questions finish.
- Concise 2-3 sentence CRO escalation brief when a student hits max reminders.

Where we deliberately DO NOT use AI:
- State transitions, idempotency, retries, IST quiet hours, and question branching.

Always falls back cleanly to deterministic copy if GEMINI_API_KEY is unset or unreachable.
"""

from typing import Any

import httpx

from .config import settings


def _call_gemini(prompt: str, max_output_tokens: int = 220) -> str | None:
    api_key = (settings.GEMINI_API_KEY or "").strip()
    if not api_key:
        return None
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent?key={api_key}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": max_output_tokens},
    }
    try:
        with httpx.Client(timeout=8.0) as client:
            res = client.post(url, json=payload)
            if res.status_code != 200:
                return None
            data = res.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return None
            parts = candidates[0].get("content", {}).get("parts") or []
            text = "".join(p.get("text", "") for p in parts).strip()
            return text or None
    except Exception:
        return None


def generate_welcome_summary(student_name: str, answers: dict[str, Any]) -> str:
    goal = answers.get("primary_goal", "growing consistently")
    exam = answers.get("preparing_exam", "No")
    exam_target = answers.get("exam_target")
    checkin = answers.get("daily_checkin_time", "your preferred time")

    prompt = (
        f"Write a warm, motivating 2-3 sentence onboarding welcome note for a teenager named {student_name} "
        f"joining a mentorship & habit program. Their goal: {goal}. "
        f"Preparing for competitive exam: {exam}"
        f"{f' ({exam_target})' if exam == 'Yes' and exam_target else ''}. "
        f"Preferred daily check-in: {checkin}. "
        f"Keep it concise, teen-friendly, and do NOT mention competitive exams if they said No."
    )
    ai_text = _call_gemini(prompt)
    if ai_text:
        return ai_text

    # Deterministic fallback (strictly respects answers)
    if exam == "Yes" and exam_target:
        return (
            f"Welcome to Pulseboard, {student_name}! Your starter plan is tailored to "
            f"{goal.lower()} alongside {exam_target} prep. We'll nudge you gently around {checkin}."
        )
    return (
        f"Welcome to Pulseboard, {student_name}! Your starter plan is focused on "
        f"{goal.lower()} with zero exam-prep clutter. Your daily check-in window is set for {checkin}."
    )


def generate_escalation_brief(
    student_name: str,
    stage: str,
    reminder_count: int,
    parent_name: str,
    recent_errors: list[str],
    cro_name: str,
) -> str:
    err_summary = "; ".join(recent_errors[:3]) if recent_errors else "No delivery errors (messages delivered, awaiting response)"
    prompt = (
        f"Write a crisp 2-sentence ops escalation brief for CRO {cro_name}. "
        f"Student: {student_name} (Parent: {parent_name}). Stuck at stage: {stage} "
        f"after {reminder_count} automated reminders. Delivery issues: {err_summary}. "
        f"Give one concrete next action."
    )
    ai_text = _call_gemini(prompt, max_output_tokens=160)
    if ai_text:
        return ai_text

    if recent_errors:
        return (
            f"{student_name} is stuck at {stage} after {reminder_count} reminders with delivery issues "
            f"({err_summary}). Recommended: verify parent contact details and call {parent_name} directly."
        )
    return (
        f"{student_name} has not progressed past {stage} after {reminder_count} delivered reminders. "
        f"Recommended: place a quick personal check-in call to {parent_name}."
    )
