from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utc_now():
    return datetime.now(timezone.utc)


class StudentProjectAllocation(Base):
    __tablename__ = "student_project_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    student_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    active_student_user_id: Mapped[int | None] = mapped_column(
        Integer,
        Computed("CASE WHEN is_active = 1 THEN student_user_id ELSE NULL END", persisted=False),
        nullable=True,
    )
    source_type: Mapped[str] = mapped_column(String(30), nullable=False)
    fyp_title_id: Mapped[int | None] = mapped_column(
        ForeignKey("fyp_titles.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    own_proposal_id: Mapped[int | None] = mapped_column(
        ForeignKey("student_own_proposals.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    supervisor_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    project_title: Mapped[str] = mapped_column(String(255), nullable=False)
    project_area: Mapped[str | None] = mapped_column(String(255), nullable=True)
    selected_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_reference: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    allocated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
    )

    __table_args__ = (
        Index("ix_project_allocation_student_history", "student_user_id"),
        Index("uq_project_allocation_active_student", "active_student_user_id", unique=True),
        CheckConstraint(
            "(source_type = 'ranked_title' AND fyp_title_id IS NOT NULL AND own_proposal_id IS NULL) "
            "OR (source_type = 'own_proposal' AND own_proposal_id IS NOT NULL AND fyp_title_id IS NULL)",
            name="ck_project_allocation_source",
        ),
        CheckConstraint(
            "selected_rank IS NULL OR (selected_rank BETWEEN 1 AND 5)",
            name="ck_project_allocation_rank",
        ),
    )


class PanelLecturerSetting(Base):
    __tablename__ = "panel_lecturer_settings"

    lecturer_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    max_panel_load: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
    )

    __table_args__ = (
        CheckConstraint("max_panel_load >= 0", name="ck_panel_lecturer_nonnegative_load"),
    )


class PanelAllocationRun(Base):
    __tablename__ = "panel_allocation_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    random_seed: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="draft")
    total_projects: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_assigned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    objective_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    validated_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    published_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PanelAssignment(Base):
    __tablename__ = "panel_assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_allocation_id: Mapped[int] = mapped_column(
        ForeignKey("student_project_allocations.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    allocation_run_id: Mapped[int | None] = mapped_column(
        ForeignKey("panel_allocation_runs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    panel_one_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    panel_two_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="draft")
    allocation_method: Mapped[str] = mapped_column(String(30), nullable=False, default="automatic")
    assignment_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
    )

    __table_args__ = (
        CheckConstraint(
            "panel_one_user_id <> panel_two_user_id",
            name="ck_panel_assignment_distinct_members",
        ),
        Index("ix_panel_assignments_status", "status"),
    )


class PanelAssignmentRevision(Base):
    """Pending coordinator changes; the published assignment remains live."""

    __tablename__ = "panel_assignment_revisions"

    assignment_id: Mapped[int] = mapped_column(
        ForeignKey("panel_assignments.id", ondelete="CASCADE"), primary_key=True,
    )
    panel_one_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False,
    )
    panel_two_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False,
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="needs_review")
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now,
    )

    __table_args__ = (
        CheckConstraint("panel_one_user_id <> panel_two_user_id", name="ck_panel_revision_distinct_members"),
        CheckConstraint("status IN ('needs_review', 'ready')", name="ck_panel_revision_status"),
    )


class PanelConflict(Base):
    __tablename__ = "panel_conflicts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_allocation_id: Mapped[int] = mapped_column(
        ForeignKey("student_project_allocations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    lecturer_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    __table_args__ = (
        UniqueConstraint(
            "project_allocation_id",
            "lecturer_user_id",
            name="uq_panel_conflict_project_lecturer",
        ),
    )
