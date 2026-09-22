from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field


class Settings(BaseSettings):
    app_name: str = "FYP Allocation Backend"
    environment: str = "development"
    secret_key: str = "change-this-secret-key-before-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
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
    gemini_model: str = "gemini-3.5-flash"
    # Separate opt-in: an API key alone cannot prove its Google project is free.
    chatbot_gemini_api_key: str = ""
    chatbot_free_tier_confirmed: bool = False
    chatbot_model: str = "gemini-3.5-flash-lite"
    chatbot_timeout_seconds: int = Field(default=40, ge=5, le=60)
    tesseract_cmd: str = "C:/Program Files/Tesseract-OCR/tesseract.exe"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


@lru_cache
def get_settings() -> Settings:
    return Settings()
