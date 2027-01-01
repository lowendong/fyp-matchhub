from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator, model_validator

from app.models.academic_submission import ACADEMIC_SUBMISSION_TYPES
from app.models.application import RANKING_ROUNDS


class DeadlineEventCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=255)
    deadline_date: date | None = None
    activity_id: Literal["student_profile", "lecturer_title_submission", "student_own_title_submission", "student_ranking", "lecturer_ranking_review", "monitoring", "viva", "final_report", "general"] = "general"
    application_round: int = Field(default=1, strict=True, ge=1, le=RANKING_ROUNDS[-1])
    project_phase: Literal[1, 2] | None = None
    academic_period_id: int | None = Field(default=None, gt=0)
    opens_at: datetime | None = None
    closes_at: datetime | None = None

    @field_validator("opens_at", "closes_at")
    @classmethod
    def timezone_required(cls, value):
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Include a timezone offset, e.g. +08:00 for Malaysia time.")
            return value.astimezone(timezone.utc)
        return value

    @model_validator(mode="after")
    def validate_window(self):
        if self.project_phase is not None and self.activity_id not in ACADEMIC_SUBMISSION_TYPES:
            raise ValueError("Academic Project phases apply only to monitoring, viva, and final report submissions.")
        if self.application_round != 1 and self.activity_id not in {
            "student_ranking", "lecturer_ranking_review"
        }:
            raise ValueError("Only Pathway 1 ranking and lecturer decisions support multiple rounds. Pathway 2 has one window.")
        if self.activity_id != "general" and not all((self.opens_at, self.closes_at)):
            raise ValueError("Linked activities require opening and closing times.")
        if self.opens_at and self.closes_at and self.opens_at >= self.closes_at:
            raise ValueError("Opening time must be before closing time.")
        return self


class DeadlineEventUpdate(DeadlineEventCreate):
    pass


class DeadlineEventOut(BaseModel):
    id: int
    title: str
    deadline_date: date | None
    created_by_user_id: int | None
    created_at: datetime
    updated_at: datetime
    activity_id: str
    application_round: int = 1
    project_phase: int | None = None
    academic_period_id: int | None
    opens_at: datetime | None
    closes_at: datetime | None
    status: str
    can_submit: bool
    reason: str
    allocation_locked: bool = False
    superseded: bool = False
    submission_status: str | None = None
    expired_applications_count: int = 0
    reopenable_applications_count: int = 0
    can_reopen_expired_applications: bool = False
    reopen_reason: str = ""
    timezone: str = "Asia/Kuala_Lumpur (UTC+08:00)"

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("created_at", "updated_at", "opens_at", "closes_at")
    def serialize_datetime(self, value):
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()


class ReopenExpiredApplicationsOut(BaseModel):
    reopened_count: int
    skipped_count: int
    message: str


class AcademicPeriodCreate(BaseModel):
    semester: str = Field(min_length=1, max_length=100)
    cohort: str = Field(min_length=1, max_length=100)

    @field_validator("semester", "cohort")
    @classmethod
    def clean_label(cls, value):
        if not value.strip():
            raise ValueError("Enter a semester and cohort.")
        return value.strip()


class PeriodMembershipUpdate(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=1000)
    academic_period_id: int | None = Field(default=None, gt=0)
