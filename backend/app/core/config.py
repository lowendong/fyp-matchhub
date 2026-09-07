from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "FYP Allocation Backend"
    environment: str = "development"
    secret_key: str = "change-this-secret-key-before-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    database_url: str = "sqlite:///./fyp_auth.db"
    frontend_origin: str = "http://127.0.0.1:5173"

    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    tesseract_cmd: str = "C:/Program Files/Tesseract-OCR/tesseract.exe"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


@lru_cache
def get_settings() -> Settings:
    return Settings()
