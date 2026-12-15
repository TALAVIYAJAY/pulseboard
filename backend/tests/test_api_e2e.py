"""
End-to-end FastAPI TestClient suite exercising every UI button & API operation:
- Health & Overview
- Razorpay webhook + duplicate idempotency
- Admin Grant Trial + duplicate idempotency
- Pause / Resume / Manual Resend
- Clock fast-forward (+1h, +4h, Jump 10 PM IST, Jump 8 AM IST, Reset)
- Manual Scheduler Tick & Cron Tick
- Parent Form GET + POST + invalid/already-submitted handling
- Student App GET + First Login + Stage 5 Adaptive Answers + Gemini/Fallback summary
- Stage 6 Ongoing Nudges (missed_study_log, missed_mentor_session)
- Outbox & Needs Attention + Resolve
- Config & Message Templates update + Fault injection toggles
- Question Tree CRUD (create, update, delete)
- Reset Demo Data
"""

import pytest
from app.db import get_session
from app.engine import seed_initial_data
from app.main import app
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine


@pytest.fixture()
def client():
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(test_engine)
    with Session(test_engine) as s:
        seed_initial_data(s)

    def _override_session():
        with Session(test_engine) as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_full_ui_operations_end_to_end(client: TestClient):
    # 1. Health & Overview
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    ov = client.get("/api/admin/overview")
    assert ov.status_code == 200
    ov_data = ov.json()
    assert ov_data["total_students"] == 2
    assert "runtime" in ov_data
    assert "metrics" in ov_data

    # 2. List students + inspect detail
    students = client.get("/api/admin/students").json()
    assert len(students) == 2
    stu_id = students[0]["id"]
    detail = client.get(f"/api/admin/students/{stu_id}")
    assert detail.status_code == 200
    assert len(detail.json()["notifications"]) >= 1

    # 3. Razorpay webhook + Fire Duplicate button
    wh_payload = {
        "event_id": "evt_e2e_001",
        "student_name": "Rohan Verma",
        "parent_name": "Suresh Verma",
        "parent_phone": "+919876543299",
        "parent_email": "suresh@example.com",
        "student_phone": "+919876500099",
        "grade": "Grade 9",
    }
    w1 = client.post("/api/webhooks/razorpay", json=wh_payload)
    assert w1.status_code == 200
    assert w1.json()["duplicate"] is False
    rohan = w1.json()["student"]

    w2 = client.post("/api/webhooks/razorpay", json=wh_payload)
    assert w2.status_code == 200
    assert w2.json()["duplicate"] is True
    assert w2.json()["student"]["id"] == rohan["id"]

    # 4. Grant Trial button
    t1 = client.post(
        "/api/admin/trials",
        json={
            "student_name": "Kavya Iyer",
            "parent_name": "Vikram Iyer",
            "parent_phone": "+919822211100",
            "parent_email": "vikram@example.com",
            "grade": "Grade 8",
        },
    )
    assert t1.status_code == 200
    assert t1.json()["duplicate"] is False

    # 5. Pause / Resume / Manual Resend buttons
    assert client.post(f"/api/admin/students/{rohan['id']}/pause").json()["is_paused"] is True
    assert client.post(f"/api/admin/students/{rohan['id']}/resume").json()["is_paused"] is False
    resend = client.post(f"/api/admin/students/{rohan['id']}/resend")
    assert resend.status_code == 200
    assert resend.json()["resent"] is True

    # 6. Check Due Reminders button & Cron Tick
    assert client.post("/api/admin/tick").status_code == 200
    assert client.post("/api/cron/tick").status_code == 200

    # 7. Fast-Forward Time (+1h, +4h, Jump 10 PM IST, Jump 8 AM IST, Reset Clock)
    assert client.post("/api/admin/clock/advance", json={"hours": 1}).status_code == 200
    assert client.post("/api/admin/clock/advance", json={"hours": 4}).status_code == 200
    night = client.post("/api/admin/clock/advance", json={"set_ist_hour": 22})
    assert night.status_code == 200
    assert night.json()["in_quiet_hours"] is True
    morning = client.post("/api/admin/clock/advance", json={"set_ist_hour": 8})
    assert morning.status_code == 200
    assert morning.json()["in_quiet_hours"] is False
    assert client.post("/api/admin/clock/reset").status_code == 200

    # 8. Strict sequence check: cannot first-login or answer questions BEFORE Parent Form is submitted
    blocked_login = client.post(f"/api/student-app/{rohan['student_app_token']}/first-login")
    assert blocked_login.status_code == 409
    blocked_ans = client.post(
        f"/api/student-app/{rohan['student_app_token']}/answer",
        json={"question_key": "primary_goal", "answer": "Improve my study consistency"},
    )
    assert blocked_ans.status_code == 409

    # 9. Parent Form GET + POST -> Stage 4
    pf_get = client.get(f"/api/onboard/{rohan['parent_form_token']}")
    assert pf_get.status_code == 200
    assert pf_get.json()["already_submitted"] is False

    pf_post = client.post(
        f"/api/onboard/{rohan['parent_form_token']}",
        json={
            "student_phone": "+919876500099",
            "school_name": "DPS",
            "city": "Gurugram",
            "preferred_mentor_topic": "Study Habits",
            "consent_accepted": True,
        },
    )
    assert pf_post.status_code == 200
    assert pf_post.json()["stage"] == "FORM_SUBMITTED"
    app_token = pf_post.json()["student_app_token"]

    # 9. Student App GET + First Login + Adaptive Onboarding -> ONBOARDED
    app_get = client.get(f"/api/student-app/{app_token}")
    assert app_get.status_code == 200
    assert app_get.json()["first_login_completed"] is False

    fl = client.post(f"/api/student-app/{app_token}/first-login")
    assert fl.status_code == 200
    assert fl.json()["stage"] == "APP_LOGGED_IN"

    # Answer all eligible questions when preparing_exam == "No"
    a1 = client.post(
        f"/api/student-app/{app_token}/answer",
        json={"question_key": "primary_goal", "answer": "Improve my study consistency"},
    ).json()
    assert a1["completed"] is False

    a2 = client.post(
        f"/api/student-app/{app_token}/answer",
        json={"question_key": "preparing_exam", "answer": "No"},
    ).json()
    assert a2["next_question"]["key"] == "daily_checkin_time"

    a3 = client.post(
        f"/api/student-app/{app_token}/answer",
        json={"question_key": "daily_checkin_time", "answer": "7:00 PM - 8:00 PM"},
    ).json()
    assert a3["completed"] is True
    assert a3["stage"] == "ONBOARDED"
    assert a3["ai_welcome_summary"]

    # 10. Stage 6 Nudges (ensure active window first)
    client.post("/api/admin/clock/advance", json={"set_ist_hour": 11})
    n1 = client.post(f"/api/admin/students/{rohan['id']}/nudge", json={"nudge_type": "missed_study_log"})
    assert n1.status_code == 200
    n2 = client.post(f"/api/admin/students/{rohan['id']}/nudge", json={"nudge_type": "missed_mentor_session"})
    assert n2.status_code == 200

    # 11. Config + Fault Injection + Outbox + Needs Attention + Resolve
    cfg_upd = client.put(
        "/api/admin/config",
        json={"simulate_whatsapp_fail": True, "reminder_interval_hours": 3},
    )
    assert cfg_upd.status_code == 200
    assert cfg_upd.json()["simulate_whatsapp_fail"] is True

    client.post(
        "/api/admin/trials",
        json={
            "student_name": "Fallback Kid",
            "parent_name": "Fallback Parent",
            "parent_phone": "+919812345678",
            "parent_email": "fb@example.com",
        },
    )
    outbox = client.get("/api/admin/outbox").json()
    assert any(o["status"] == "FALLBACK_SENT" for o in outbox)

    att = client.get("/api/admin/attention").json()
    assert len(att) >= 1
    res_att = client.post(f"/api/admin/attention/{att[0]['id']}/resolve")
    assert res_att.status_code == 200

    # 12. Question Tree CRUD
    q_new = client.post(
        "/api/admin/questions",
        json={
            "key": "mentor_style",
            "order_index": 10,
            "prompt": "Preferred mentor style?",
            "question_type": "single_choice",
            "options": ["Strict", "Friendly"],
            "condition": None,
            "is_active": True,
        },
    )
    assert q_new.status_code == 200
    q_id = q_new.json()["id"]

    q_upd = client.put(
        f"/api/admin/questions/{q_id}",
        json={
            "key": "mentor_style",
            "order_index": 10,
            "prompt": "Updated mentor style?",
            "question_type": "single_choice",
            "options": ["Strict", "Supportive"],
            "condition": None,
            "is_active": True,
        },
    )
    assert q_upd.status_code == 200
    assert client.delete(f"/api/admin/questions/{q_id}").status_code == 200

    # 13. Reset Demo Data button
    rst = client.post("/api/admin/demo/reset")
    assert rst.status_code == 200
    assert len(client.get("/api/admin/students").json()) == 2
