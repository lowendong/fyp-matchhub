from enum import Enum

from sqlalchemy import Column, DateTime, Enum as SqlEnum, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship

from app.db import Base


class FypTitleStatus(str, Enum):
    draft = "draft"
    pending = "pending"
    approved = "approved"
    rejected = "rejected"
    revision_requested = "revision_requested"


class FypTitle(Base):
    __tablename__ = "fyp_titles"

    id = Column(Integer, primary_key=True, index=True)

    lecturer_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    title = Column(String(255), nullable=False)
    required_skills = Column(Text, nullable=True)
    preferred_skills = Column(Text, nullable=True)
    potential_collaborator = Column(String(255), nullable=True)
    tools = Column(Text, nullable=True)
    prerequisite_courses = Column(Text, nullable=True)
    description = Column(Text, nullable=True)
    expected_outcome = Column(Text, nullable=True)

    quota = Column(Integer, nullable=False, default=1)
    allocated_count = Column(Integer, nullable=False, default=0)

    status = Column(SqlEnum(FypTitleStatus), nullable=False, default=FypTitleStatus.draft)

    similarity_score = Column(Integer, nullable=False, default=0)
    duplicate_risk = Column(String(50), nullable=False, default="Low")

    rejection_reason = Column(Text, nullable=True)

    submitted_at = Column(DateTime(timezone=True), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    lecturer = relationship("User")
