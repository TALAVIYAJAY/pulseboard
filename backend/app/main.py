import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlmodel import Session

from .api import router as api_router
from .clock import format_ist
from .config import settings
from .db import create_db_and_tables, engine
from .engine import current_now, process_due_jobs, seed_initial_data

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("pulseboard")

_initialized = False


def ensure_initialized() -> None:
    """Serverless-safe idempotent bootstrap (runs once per container / cold start)."""
    global _initialized
    if _initialized:
        return
    create_db_and_tables()
    with Session(engine) as session:
        seed_initial_data(session)
    _initialized = True


async def _background_scheduler_loop() -> None:
    """Active during local/persistent server runs; serverless uses /api/cron/tick + fast-forward."""
    while True:
        try:
            with Session(engine) as session:
                process_due_jobs(session, source="local_loop")
        except Exception as exc:
            logger.warning(f"Scheduler tick error: {exc}")
        await asyncio.sleep(settings.SCHEDULER_POLL_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_initialized()
    bg_task = None
    if settings.ENVIRONMENT != "production":
        bg_task = asyncio.create_task(_background_scheduler_loop())
        logger.info("Pulseboard local background scheduler started.")
    try:
        yield
    finally:
        if bg_task:
            bg_task.cancel()


app = FastAPI(
    title="Pulseboard API",
    version="1.0.0",
    description="Zero-touch student onboarding & engagement engine",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def init_db_middleware(request, call_next):
    # Ensures cold-started Vercel serverless invocations always have tables & seed data
    ensure_initialized()
    return await call_next(request)


app.include_router(api_router, prefix="/api")


@app.get("/health")
@app.get("/api/health")
def health_check():
    ensure_initialized()
    with Session(engine) as session:
        now = current_now(session)
        return {
            "status": "ok",
            "service": "pulseboard",
            "database": "sqlite" if settings.is_sqlite else "postgresql",
            "gemini_enabled": bool((settings.GEMINI_API_KEY or "").strip()),
            "simulated_now_ist": format_ist(now),
        }
