from datetime import datetime
from typing import List

from pydantic import BaseModel, Field


class RankingSubmitRequest(BaseModel):
    ranked_title_ids: List[int] = Field(..., min_length=1, max_length=5)


class RankingItemResponse(BaseModel):
    id: int
    rank_position: int
    fyp_title_id: int
    project_title: str
    supervisor_name: str | None = None
    submitted_at: datetime

    class Config:
        from_attributes = True


class RankingSubmitResponse(BaseModel):
    message: str
    rankings: list[RankingItemResponse]

class OwnProposalCreateRequest(BaseModel):
    lecturer_user_id: int
    title: str = Field(..., min_length=1, max_length=255)
    area: str | None = None
    collaborator: str | None = None
    tools: str | None = None
    description: str | None = None
    outcome: str | None = None


class OwnProposalReviewRequest(BaseModel):
    status: str = Field(..., min_length=1, max_length=50)
    lecturer_response: str | None = Field(default=None, max_length=4000)
    content_hash: str | None = None
    review_token: str | None = None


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
    student_id: int
    student_name: str
    title: str
    submitted_at: datetime
    status: str


class ProposalLecturerResponse(BaseModel):
    id: int
    name: str
    initials: str
    department: str
    field: str
    email: str
    proposal_quota: int
    accepted_scope: str
    expected_level: str
    submissions: list[ProposalLecturerSubmissionResponse]
    own_submission: OwnProposalResponse | None = None
