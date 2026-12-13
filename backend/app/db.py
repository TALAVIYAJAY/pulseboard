from collections.abc import Generator

from sqlalchemy import inspect, text
from sqlmodel import Session, SQLModel, create_engine

from .config import settings

connect_args = {"check_same_thread": False} if settings.is_sqlite else {}
engine_kwargs: dict = {"echo": False, "connect_args": connect_args}
if not settings.is_sqlite:
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(settings.normalized_database_url, **engine_kwargs)


def ensure_schema_migrations() -> None:
    """
    Lightweight idempotent column migration helper.
    Ensures redeploys on existing Neon PostgreSQL / SQLite DBs never crash
    when new nullable columns are added to existing tables.
    """
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "system_config" not in table_names:
        return

    existing_cols = {c["name"] for c in inspector.get_columns("system_config")}
    needed_cols = {
        "last_tick_at": "TIMESTAMP" if not settings.is_sqlite else "DATETIME",
        "last_tick_source": "VARCHAR(64)",
        "last_tick_summary": "TEXT",
    }
    with engine.begin() as conn:
        for col_name, col_type in needed_cols.items():
            if col_name not in existing_cols:
                conn.execute(text(f"ALTER TABLE system_config ADD COLUMN {col_name} {col_type}"))


def create_db_and_tables() -> None:
    SQLModel.metadata.create_all(engine)
    ensure_schema_migrations()


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
