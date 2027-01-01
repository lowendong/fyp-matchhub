from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import relationship

from app.db import Base

INACTIVE_OWN_PROPOSAL_STATUSES = ("Rejected", "Withdrawn")
PENDING_OWN_PROPOSAL_STATUSES = ("Submitted", "Pending", "Under Review", "Revision Requested")
RANKING_ROUNDS = (1, 2, 3)
DEFAULT_PROPOSAL_QUOTA = 2


class StudentFypRanking(Base):
    __tablename__ = "student_fyp_rankings"

    id = Column(Integer, primary_key=True, index=True)

    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    fyp_title_id = Column(Integer, ForeignKey("fyp_titles.id"), nullable=False)

    rank_position = Column(Integer, nullable=False)  # 1, 2, 3, 4, 5
    application_round = Column(Integer, nullable=False, default=1, server_default="1")
    submitted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    review_status = Column(String(20), nullable=False, default="Pending", server_default="Pending")
    reviewed_at = Column(DateTime, nullable=True)
    decision_reason = Column(Text, nullable=True)
    # A record for display only. Scoring never reads it, so an assigned student
    # does not affect the EWM comparison of the remaining applicants.
    approved_score = Column(Integer, nullable=True)

    student = relationship("User")
    fyp_title = relationship("FypTitle")

    __table_args__ = (
        UniqueConstraint("student_id", "application_round", "rank_position", name="uq_student_round_rank_position"),
        UniqueConstraint("student_id", "application_round", "fyp_title_id", name="uq_student_round_rank_title"),
    )


class StudentRankingDraft(Base):
    """An unsubmitted preference list. Only its student reads it; scoring never does."""
    __tablename__ = "student_ranking_drafts"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    application_round = Column(Integer, nullable=False)
    # One entry per choice: {"id", "title", "supervisor"}, or None for an empty choice.
    choices = Column(JSON, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("student_id", "application_round", name="uq_student_round_ranking_draft"),
    )


class StudentOwnProposal(Base):
    __tablename__ = "student_own_proposals"

    id = Column(Integer, primary_key=True, index=True)

    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    lecturer_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    application_round = Column(Integer, nullable=False, default=1, server_default="1")

    title = Column(String(255), nullable=False)
    area = Column(String(255), nullable=True)
    potential_collaborator = Column(String(255), nullable=True)
    tools = Column(Text, nullable=True)
    description = Column(Text, nullable=True)
    expected_outcome = Column(Text, nullable=True)

    status = Column(String(50), nullable=False, default="Submitted")
    lecturer_response = Column(Text, nullable=True)
    decision_reason = Column(Text, nullable=True)

    submitted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    reviewed_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    student = relationship("User", foreign_keys=[student_id])
    lecturer = relationship("User", foreign_keys=[lecturer_user_id])

    __table_args__ = (
        UniqueConstraint("student_id", "application_round", "lecturer_user_id", name="uq_student_round_own_proposal_lecturer"),
    )


class OwnProposalApprovalSetting(Base):
    __tablename__ = "own_proposal_approval_settings"

    lecturer_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    proposal_quota = Column(Integer, nullable=False)
