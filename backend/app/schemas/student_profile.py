from datetime import datetime
from pydantic import BaseModel, Field, computed_field

from app.services.profile_completion import missing_submission_profile_fields


class StudentProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=160)
    matric_number: str | None = Field(default=None, max_length=50)
    programme: str | None = Field(default=None, max_length=160)
    cgpa: float | None = None

    tools_proficiency: str | None = None
    technical_skills: str | None = None
    completed_courses: str | None = None
    project_experience: str | None = None


class StudentProfileOut(BaseModel):
    id: int
    user_id: int

    full_name: str | None
    matric_number: str | None
    programme: str | None
    cgpa: float | None
    email: str | None

    tools_proficiency: str | None
    technical_skills: str | None
    completed_courses: str | None
    project_experience: str | None = None

    ai_summary: str | None
    extracted_text_preview: str | None

    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def submission_missing_fields(self) -> list[str]:
        return missing_submission_profile_fields(self)

    @computed_field
    @property
    def submission_completion_percent(self) -> int:
        total_fields = len(missing_submission_profile_fields(None))
        completed_fields = total_fields - len(self.submission_missing_fields)
        return round(100 * completed_fields / total_fields)


class StudentDocumentOut(BaseModel):
    id: int
    student_user_id: int
    document_type: str
    original_filename: str
    stored_filename: str
    content_type: str | None
    size_bytes: int
    status: str
    uploaded_at: datetime

    model_config = {"from_attributes": True}


class DocumentExtractResponse(BaseModel):
    message: str
    document: StudentDocumentOut
    profile: StudentProfileOut
    extracted_fields: dict
