"""
Deterministic, rule-based adaptive onboarding question engine (Stage 5).

Why rule-based instead of an LLM?
- Hard guarantee: a student is NEVER shown a question that contradicts
  something they already answered (e.g. if preparing_exam == "No",
  exam_target is mathematically unreachable).
- Editable from the Admin Panel at runtime with zero code deploy.
"""

from typing import Any

from sqlmodel import Session, select

from .models import QuestionNode

DEFAULT_QUESTION_TREE: list[dict[str, Any]] = [
    {
        "key": "primary_goal",
        "order_index": 1,
        "prompt": "What excites you most about joining Pulseboard?",
        "question_type": "single_choice",
        "options": [
            "Improve my study consistency",
            "Build a real business or project",
            "Meet mentors & explore careers",
            "Build stronger health & daily habits",
        ],
        "condition": None,
    },
    {
        "key": "preparing_exam",
        "order_index": 2,
        "prompt": "Are you currently preparing for a competitive exam (e.g. JEE, NEET, Olympiads)?",
        "question_type": "single_choice",
        "options": ["Yes", "No"],
        "condition": None,
    },
    {
        "key": "exam_target",
        "order_index": 3,
        "prompt": "Which competitive exam are you focusing on right now?",
        "question_type": "single_choice",
        "options": ["JEE", "NEET", "Olympiads", "CLAT / IPMAT", "Other"],
        "condition": {"question_key": "preparing_exam", "equals": "Yes"},
    },
    {
        "key": "exam_hours_per_day",
        "order_index": 4,
        "prompt": "How many hours per day can you dedicate to exam prep alongside school?",
        "question_type": "single_choice",
        "options": ["1-2 hours", "2-4 hours", "4+ hours"],
        "condition": {"question_key": "preparing_exam", "equals": "Yes"},
    },
    {
        "key": "business_idea_stage",
        "order_index": 5,
        "prompt": "Do you already have a project or business idea in mind?",
        "question_type": "single_choice",
        "options": ["Yes, I have an idea", "I want to brainstorm with a mentor", "Just exploring for now"],
        "condition": {"question_key": "primary_goal", "equals": "Build a real business or project"},
    },
    {
        "key": "daily_checkin_time",
        "order_index": 6,
        "prompt": "When would you prefer your daily study/progress check-in reminder?",
        "question_type": "single_choice",
        "options": ["7:00 AM - 8:00 AM", "5:00 PM - 6:00 PM", "7:00 PM - 8:00 PM"],
        "condition": None,
    },
]


def seed_default_questions(session: Session) -> None:
    existing = session.exec(select(QuestionNode)).first()
    if existing:
        return
    for item in DEFAULT_QUESTION_TREE:
        session.add(QuestionNode(**item))
    session.commit()


def matches_condition(condition: dict[str, Any] | None, answers: dict[str, Any]) -> bool:
    """Return True if the question should be shown given the answers so far."""
    if not condition:
        return True
    q_key = condition.get("question_key")
    if not q_key:
        return True
    actual = answers.get(q_key)
    if actual is None:
        return False
    if "equals" in condition:
        return str(actual).strip().lower() == str(condition["equals"]).strip().lower()
    if "not_equals" in condition:
        return str(actual).strip().lower() != str(condition["not_equals"]).strip().lower()
    if "in" in condition and isinstance(condition["in"], list):
        allowed = {str(x).strip().lower() for x in condition["in"]}
        return str(actual).strip().lower() in allowed
    return True


def get_eligible_questions(nodes: list[QuestionNode], answers: dict[str, Any]) -> list[QuestionNode]:
    """Return active questions sorted by order_index whose conditions match current answers."""
    ordered = sorted([n for n in nodes if n.is_active], key=lambda n: (n.order_index, n.key))
    return [n for n in ordered if matches_condition(n.condition, answers)]


def get_next_question(session: Session, answers: dict[str, Any]) -> tuple[QuestionNode | None, int, int]:
    """
    Return (next_unanswered_question, answered_count, total_eligible_count).
    Re-evaluates conditions every step so changing an earlier answer immediately
    prunes contradictory downstream questions.
    """
    nodes = list(session.exec(select(QuestionNode)).all())
    eligible = get_eligible_questions(nodes, answers)
    answered_keys = {k for k in answers.keys() if answers.get(k) not in (None, "")}
    eligible_answered = [n for n in eligible if n.key in answered_keys]
    remaining = [n for n in eligible if n.key not in answered_keys]
    return (remaining[0] if remaining else None), len(eligible_answered), len(eligible)


def prune_contradictory_answers(session: Session, answers: dict[str, Any]) -> dict[str, Any]:
    """Drop any saved answers whose visibility condition no longer holds."""
    nodes = list(session.exec(select(QuestionNode)).all())
    eligible_keys = {n.key for n in get_eligible_questions(nodes, answers)}
    return {k: v for k, v in answers.items() if k in eligible_keys}
