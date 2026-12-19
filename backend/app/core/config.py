from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field


FREE_TIER_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEVELOPMENT_SECRET_KEY = "change-this-secret-key-before-production"


class Settings(BaseSettings):
    app_name: str = "FYP Allocation Backend"
    environment: Literal["production", "development", "test"] = "production"
    secret_key: str = DEVELOPMENT_SECRET_KEY
    algorithm: str = "HS256"
    access_token_expire_minutes: int = Field(default=60, gt=0)
    database_url: str = "sqlite:///./fyp_auth.db"
    frontend_origin: str = "http://127.0.0.1:5173"
    topic_similarity_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    # Initial development threshold; validate against faculty-labelled pairs.
    topic_similarity_threshold: float = Field(default=0.50, ge=-1, le=1)
    topic_similarity_threshold_validated: bool = False

    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""

    gemini_api_key: str = ""
    gemini_model: str = FREE_TIER_GEMINI_MODEL
    # Applies to both AI features. A key alone cannot prove its project is free.
    chatbot_gemini_api_key: str = ""
    chatbot_free_tier_confirmed: bool = False
    chatbot_model: str = FREE_TIER_GEMINI_MODEL
    chatbot_timeout_seconds: int = Field(default=40, ge=5, le=60)
    tesseract_cmd: str = "C:/Program Files/Tesseract-OCR/tesseract.exe"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    def validate_deployment(self) -> None:
        if self.environment != "production":
            return
        key = self.secret_key.strip()
        if key == DEVELOPMENT_SECRET_KEY or len(key.encode()) < 32:
            raise RuntimeError("Production requires a new random SECRET_KEY of at least 32 bytes.")
        origin = urlsplit(self.frontend_origin)
        if (
            origin.scheme != "https"
            or not origin.hostname
            or origin.username is not None
            or origin.path
            or origin.query
            or origin.fragment
        ):
            raise RuntimeError("Set FRONTEND_ORIGIN to the hosted HTTPS origin without a trailing slash.")


def gemini_project_key(settings: Settings) -> str:
    return settings.chatbot_gemini_api_key.strip() or settings.gemini_api_key.strip()


@lru_cache
def get_settings() -> Settings:
    return Settings()
