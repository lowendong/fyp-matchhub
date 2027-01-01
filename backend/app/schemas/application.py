from datetime import datetime
from typing import List

from pydantic import BaseModel, Field, field_validator

from app.models.application import RANKING_ROUNDS


class RankingSubmitRequest(BaseModel):
    ranked_title_ids: List[int] = Field(..., min_length=1, max_length=5)
    application_round: int | None = Field(default=None, ge=1, le=RANKING_ROUNDS[-1])


class RankingItemResponse(BaseModel):
    id: int
    rank_position: int
    fyp_title_id: int
    project_title: str
    supervisor_name: str | None = None
    submitted_at: datetime
    application_round: int = 1
    review_status: str = "Pending"
    reviewed_at: datetime | None = None
    decision_reason: str | None = None
    review_policy: dict | None = None

    class Config:
        from_attributes = True


class RankingSubmitResponse(BaseModel):
    message: str
    rankings: list[RankingItemResponse]


class RankingDraftRequest(BaseModel):
    application_round: int = Field(ge=1, le=RANKING_ROUNDS[-1])
    title_ids: list[int | None] = Field(max_length=5)


class RankingDraftChoice(BaseModel):
    id: int
    title: str
    supervisor: str | None = None


class RankingDraftResponse(BaseModel):
    application_round: int
    choices: list[RankingDraftChoice | None] | None = None


class OwnProposalCreateRequest(BaseModel):
    lecturer_user_id: int
    application_round: int | None = Field(default=None, ge=1, le=2)
    title: str = Field(..., min_length=1, max_length=255)
    area: str | None = None
    collaborator: str = Field(..., min_length=1)
    tools: str = Field(..., min_length=1)
    description: str = Field(..., min_length=1)
    outcome: str = Field(..., min_length=1)

    @field_validator("title", "collaborator", "tools", "description", "outcome", mode="before")
    @classmethod
    def strip_required_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class OwnProposalReviewRequest(BaseModel):
    status: str = Field(..., min_length=1, max_length=50)
    lecturer_response: str | None = Field(default=None, max_length=4000)
    content_hash: str | None = None
    review_token: str | None = None


class OwnProposalQuota(BaseModel):
    proposal_quota: int = Field(strict=True, ge=0, le=2_147_483_647)


class OwnProposalStudentDocument(BaseModel):
    id: int
    name: str


class OwnProposalResponse(BaseModel):
    id: int
    student_id: int
    lecturer_user_id: int
    student_name: str | None = None
    student_email: str | None = None
    student_matric_number: str | None = None
    student_programme: str | None = None
    student_cgpa: float | None = None
    student_tools_proficiency: str | None = None
    student_technical_skills: str | None = None
    student_completed_courses: str | None = None
    student_project_experience: str | None = None
    student_uploaded_documents: list[OwnProposalStudentDocument] = Field(default_factory=list)
    student_ai_summary: str | None = None
    lecturer_name: str | None = None
    lecturer_email: str | None = None
    title: str
    area: str | None = None
    collaborator: str | None = None
    tools: str | None = None
    description: str | None = None
    outcome: str | None = None
    status: str
    lecturer_response: str | None = None
    submitted_at: datetime
    reviewed_at: datetime | None = None
    coordinator_response: str | None = None
    originality_status: str = "pending"
    similarity_review: dict | None = None
    application_round: int = 1
    decision_reason: str | None = None
    can_review: bool = False
    review_block_reason: str | None = None
    can_remove_approval: bool = False
    project_allocation_id: int | None = None


class ApprovedOwnProposalResponse(BaseModel):
    id: int
    student_name: str
    allocated_count: int = 0
    quota: int = 1
    lecturer_user_id: int
    lecturer_name: str
    department: str
    field: str
    title: str
    area: str | None = None
    collaborator: str | None = None
    tools: str | None = None
    description: str | None = None
    outcome: str | None = None


class ProposalLecturerSubmissionResponse(BaseModel):
    id: int
    student_matric_number: str | None = None
    submitted_at: datetime
    status: str
    application_round: int = 1


class ProposalLecturerResponse(BaseModel):
    id: int
    name: str
    initials: str
    profile_picture_url: str | None = None
    department: str
    field: str
    email: str
    proposal_quota: int
    accepted_scope: str
    expected_level: str
    submissions: list[ProposalLecturerSubmissionResponse]
    own_submission: OwnProposalResponse | None = None
