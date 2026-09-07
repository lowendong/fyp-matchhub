from datetime import datetime
from pydantic import BaseModel, Field


class FypTitleCreate(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    required_skills: str | None = None
    preferred_skills: str | None = None
    potential_collaborator: str | None = None
    tools: str | None = None
    prerequisite_courses: str | None = None
    description: str | None = None
    expected_outcome: str | None = None
    quota: int = Field(default=2, ge=1, le=10)
    submit: bool = False


class FypTitleUpdate(BaseModel):
    title: str | None = None
    required_skills: str | None = None
    preferred_skills: str | None = None
    potential_collaborator: str | None = None
    tools: str | None = None
    prerequisite_courses: str | None = None
    description: str | None = None
    expected_outcome: str | None = None
    quota: int | None = Field(default=None, ge=1, le=10)
    submit: bool = False


class RejectTitleRequest(BaseModel):
    rejection_reason: str | None = None


class FypTitleOut(BaseModel):
    id: int
    lecturer_user_id: int

    title: str
    required_skills: str | None
    preferred_skills: str | None
    potential_collaborator: str | None
    tools: str | None
    prerequisite_courses: str | None
    description: str | None
    expected_outcome: str | None
    department: str | None = None

    quota: int
    allocated_count: int

    status: str
    similarity_score: int
    duplicate_risk: str
    rejection_reason: str | None = None

    submitted_at: datetime | None
    reviewed_at: datetime | None = None
    created_at: datetime | None
    updated_at: datetime | None

    lecturer_name: str | None = None

    model_config = {
        "from_attributes": True
    }