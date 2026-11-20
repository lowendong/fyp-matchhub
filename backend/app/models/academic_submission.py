from datetime import datetime, timezone

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


ACADEMIC_SUBMISSION_TYPES = ("monitoring", "viva", "final_report")


def utc_now():
    return datetime.now(timezone.utc)


class AcademicProjectSubmission(Base):
    """One current link per allocation, Academic Project phase, and session."""

    __tablename__ = "academic_project_submissions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_allocation_id: Mapped[int] = mapped_column(
        ForeignKey("student_project_allocations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_phase: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    submission_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    link_url: Mapped[str] = mapped_column(String(2048), nullable=False)
    submitted_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
    )

    __table_args__ = (
        UniqueConstraint(
            "project_allocation_id",
            "project_phase",
            "submission_type",
            name="uq_academic_submission_phase_type",
        ),
        CheckConstraint("project_phase IN (1, 2)", name="ck_academic_submission_phase"),
        CheckConstraint(
            "submission_type IN ('monitoring', 'viva', 'final_report')",
            name="ck_academic_submission_type",
        ),
    )


class AcademicProjectEvaluation(Base):
    """A panel lecturer's draft or published result for one submission."""

    __tablename__ = "academic_project_evaluations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    submission_id: Mapped[int] = mapped_column(
        ForeignKey("academic_project_submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    evaluator_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    panel_slot: Mapped[int] = mapped_column(Integer, nullable=False)
    overall_result: Mapped[str | None] = mapped_column(String(50), nullable=True)
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    criteria: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
    )

    __table_args__ = (
        UniqueConstraint(
            "submission_id",
            "evaluator_user_id",
            name="uq_academic_evaluation_submission_evaluator",
        ),
        CheckConstraint("panel_slot IN (1, 2)", name="ck_academic_evaluation_panel_slot"),
        CheckConstraint("status IN ('draft', 'published')", name="ck_academic_evaluation_status"),
    )
