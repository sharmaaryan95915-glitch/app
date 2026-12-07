"""Runtime configuration.

Every value can be overridden with an environment variable of the same name
(upper-case) or a `.env` file next to the backend. See `.env.example`.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Credit Paisa"
    environment: str = "development"  # development | staging | production

    # Database: SQLite for zero-setup local runs, PostgreSQL in production, e.g.
    # postgresql+asyncpg://user:pass@host:5432/creditpaisa
    database_url: str = f"sqlite+aiosqlite:///{BASE_DIR / 'data' / 'creditpaisa.db'}"

    # Auth
    jwt_secret: str = "dev-only-secret-change-me-to-a-long-random-string"
    customer_token_days: int = 30
    staff_token_hours: int = 12

    # OTP. In dev mode no SMS is sent and the fixed code below always works.
    otp_dev_mode: bool = True
    otp_dev_code: str = "123456"
    otp_ttl_seconds: int = 600
    otp_resend_seconds: int = 30
    otp_max_attempts: int = 5
    otp_max_per_hour: int = 6

    # Links used inside SMS / WhatsApp / email
    public_base_url: str = "http://localhost:8000"
    app_scheme: str = "creditpaisa"
    play_store_url: str = "https://play.google.com/store/apps/details?id=in.creditpaisa.app"

    cors_origins: str = "*"
    seed_demo_data: bool = True

    # Saathi AI agent (Claude). Without credentials the rule-based agent answers.
    ai_enabled: bool = True
    anthropic_model: str = "claude-opus-5-5"
    anthropic_effort: str = "low"  # low keeps voice turns fast; raise for richer answers
    anthropic_fallbacks: bool = True  # server-side refusal fallback (beta)
    anthropic_timeout_seconds: float = 30.0

    # Server-side speech (optional). The app uses on-device speech recognition first.
    # Encrypts integration credentials at rest (Admin > Integrations). Generate with:
    #   python -c "import secrets; print(secrets.token_urlsafe(48))"
    # Must be set in production: without it a key derived from JWT_SECRET is used, so rotating
    # JWT_SECRET would make every stored API key unreadable.
    secrets_key: str | None = None

    sarvam_api_key: str | None = None
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_stt_model: str = "saarika:v2.5"
    sarvam_tts_model: str = "bulbul:v2"
    sarvam_tts_speaker: str = "anushka"

    # Notification providers: "console" writes to the outbox only (dev).
    sms_provider: str = "console"  # console | msg91
    msg91_auth_key: str | None = None
    msg91_otp_template_id: str | None = None
    msg91_resume_template_id: str | None = None
    whatsapp_provider: str = "console"  # console | meta
    meta_wa_token: str | None = None
    meta_wa_phone_number_id: str | None = None
    meta_wa_resume_template: str = "resume_application"
    meta_wa_otp_template: str = "login_otp"
    meta_graph_version: str = "v21.0"
    email_provider: str = "console"  # console | smtp
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "Credit Paisa <no-reply@creditpaisa.in>"
    push_provider: str = "console"  # console | expo

    # Resume-journey reminders
    scheduler_enabled: bool = True
    scheduler_interval_seconds: int = 60

    # Lender S2S postbacks (?secret=...)
    postback_secret: str = "dev-postback-secret"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
