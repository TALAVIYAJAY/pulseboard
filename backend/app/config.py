from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str = f"sqlite:///{(BACKEND_DIR / 'pulseboard.db').as_posix()}"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    SECRET_KEY: str = "dev_local_secret_change_in_prod"
    CRON_SECRET: str = "dev_local_cron_secret"
    RAZORPAY_WEBHOOK_SECRET: str = "dev_webhook_secret_change_me"
    DEFAULT_TIMEZONE: str = "Asia/Kolkata"
    ENVIRONMENT: str = "development"
    APP_BASE_URL: str = ""
    SCHEDULER_POLL_INTERVAL_SECONDS: int = 10

    @property
    def normalized_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql://", 1)
        return url

    @property
    def is_sqlite(self) -> bool:
        return self.normalized_database_url.startswith("sqlite")


settings = Settings()
