from datetime import date, datetime, timezone

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utc_now():
    return datetime.now(timezone.utc)


class DeadlineEvent(Base):
    __tablename__ = "deadline_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    deadline_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    activity_id: Mapped[str] = mapped_column(String(50), default="general", server_default="general", nullable=False)
    application_round: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)
    project_phase: Mapped[int | None] = mapped_column(Integer, nullable=True)
    academic_period_id: Mapped[int | None] = mapped_column(ForeignKey("academic_periods.id"), nullable=True)
    policy_key: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True)
    opens_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Retired storage retained for upgrades only; absent from the API and policy rules.
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closes_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    late_policy: Mapped[str] = mapped_column(String(20), default="strict", server_default="strict", nullable=False)
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )


class AcademicPeriod(Base):
    __tablename__ = "academic_periods"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    semester: Mapped[str] = mapped_column(String(100), nullable=False)
    cohort: Mapped[str] = mapped_column(String(100), nullable=False)
    period_key: Mapped[str] = mapped_column(String(205), unique=True, nullable=False)


class AcademicPeriodMembership(Base):
    """Current FYP period in the existing single-project-per-student workflow."""
    __tablename__ = "academic_period_memberships"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    academic_period_id: Mapped[int] = mapped_column(ForeignKey("academic_periods.id"), nullable=False, index=True)


class DeadlineScopeState(Base):
    __tablename__ = "deadline_scope_states"
    # 0 is the default scope; other keys are academic period IDs.
    scope_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ranking_locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DeadlineApplicationReopening(Base):
    """Retain the expiry decision when a coordinator explicitly reopens it.

    Deadline and application identifiers are snapshots rather than foreign keys,
    so deleting an event or replacing an application cannot erase its history.
    """
    __tablename__ = "deadline_application_reopenings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    deadline_event_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    deadline_title: Mapped[str] = mapped_column(String(255), nullable=False)
    activity_id: Mapped[str] = mapped_column(String(50), nullable=False)
    application_id: Mapped[int] = mapped_column(Integer, nullable=False)
    application_round: Mapped[int] = mapped_column(Integer, nullable=False)
    student_user_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    reopened_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    reopened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    previous_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    previous_decision_reason: Mapped[str] = mapped_column(Text, nullable=False)
    previous_lecturer_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    new_closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
