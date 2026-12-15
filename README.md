# Pulseboard — Zero-Touch Student Onboarding & Engagement Engine

> **Live Demo:** https://pulseboard-nine-eosin.vercel.app

Automated student onboarding pipeline built with **FastAPI**, **SQLModel (SQLite local / Neon PostgreSQL prod)**, and **Next.js 15 (TypeScript + Tailwind CSS v4)**, deployed as a single **Vercel Services** app.

## Quickstart (Local)
```bash
# 1. Backend (http://localhost:8000)
cd backend
python -m venv venv
venv\Scripts\activate        # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 2. Frontend (http://localhost:3000) — in a second terminal, proxies /api/* to :8000
cd frontend
npm install && npm run dev

# 3. Tests (from repo root, with backend venv active)
pytest backend/tests -v
```

## Environment Variables
Only 4 keys are needed (`backend/.env.example` / Vercel Settings):
- `DATABASE_URL` — Neon Postgres on Vercel; SQLite default locally
- `GEMINI_API_KEY` — optional Gemini key for welcome notes & CRO briefs (safe deterministic fallback)
- `SECRET_KEY` — secret for token/webhook signing
- `CRON_SECRET` — protects `POST /api/cron/tick`

## Architecture & Key Assumptions
- **Idempotency & Restart Safety:** `IdempotencyRecord` (unique key) deduplicates Razorpay webhooks and double-clicked trial grants; `NotificationOutbox.dedupe_key` prevents duplicate sends across restarts. All reminder schedules persist in SQL (`Student.next_reminder_at`).
- **IST Quiet Hours:** All scheduling explicitly converts to `Asia/Kolkata` regardless of host timezone. Reminders due outside `08:00–20:00 IST` are deferred to `08:00 IST` the next morning (never skipped, never sent at night).
- **Nothing Fails Silently:** Provider adapter (`MockWhatsApp` → `MockSMS` → `MockEmail`) retries transient errors once, falls back across channels, logs every attempt in the Outbox, and flags failures/invalid contacts/escalations in **Needs Attention**.
- **Rule-Based vs. AI:** Stage transitions, idempotency, quiet hours, and Stage 5 question branching are **100% deterministic** (editable from the Admin Panel with zero redeploy) so students never see contradictory questions. Gemini is used only for personalized welcome copy and CRO escalation briefs.
- **Stage 4 First-Login Detection:** Simulated via `/student-app/[token]` calling `POST /api/student-app/{token}/first-login` (in production, triggered on first authenticated API call from the APK with an install/deep-link token).
- **Time Fast-Forward:** Use the header buttons (`+4h`, `10 PM IST`, `8 AM IST`, `Reset`) to test reminders and quiet hours immediately.
- **Escalation Default:** 3 reminders at 4-hour intervals before auto-escalating to the assigned CRO with an AI summary brief.
- **Serverless Scheduler:** `process_due_jobs()` is stateless—triggered by a local background loop in dev, immediately on time fast-forward, and via `POST /api/cron/tick` in production.
