from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator


class AcademicSubmissionUpsert(BaseModel):
    link_url: str = Field(min_length=1, max_length=2048)

    @field_validator("link_url")
    @classmethod
    def validate_link_url(cls, value: str) -> str:
        normalized = value.strip()
        parsed = urlparse(normalized)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Please enter a valid http or https link.")
        return normalized


class AcademicEvaluationUpsert(BaseModel):
    overall_result: str | None = Field(default=None, max_length=50)
    feedback: str | None = Field(default=None, max_length=5000)
    criteria: dict[str, str] = Field(default_factory=dict)

    @field_validator("overall_result", "feedback")
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        normalized = str(value or "").strip()
        return normalized or None
