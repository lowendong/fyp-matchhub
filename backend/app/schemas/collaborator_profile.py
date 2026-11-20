from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class CollaboratorProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=160)
    organization: str | None = Field(default=None, max_length=255)
    job_title: str | None = Field(default=None, max_length=160)
    phone_number: str | None = Field(default=None, max_length=50)
    organization_address: str | None = Field(default=None, max_length=500)
    availability: str | None = Field(default=None, max_length=500)
    expertise: str | None = Field(default=None, max_length=5000)

    @field_validator("*", mode="before")
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("full_name")
    @classmethod
    def require_full_name(cls, value):
        if not value:
            raise ValueError("Full name is required.")
        return value

    @field_validator("organization")
    @classmethod
    def require_organization(cls, value):
        if not value:
            raise ValueError("Organization is required.")
        return value


class CollaboratorProfileOut(BaseModel):
    id: int
    user_id: int
    full_name: str
    email: str
    organization: str | None
    job_title: str | None
    phone_number: str | None
    organization_address: str | None
    availability: str | None
    expertise: str | None
    created_at: datetime | None
    updated_at: datetime | None

    model_config = {"from_attributes": True}
