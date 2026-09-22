from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utc_now():
    return datetime.now(timezone.utc)


class ProjectCollaboratorAssignment(Base):
    """The registered collaborator who may track one allocated FYP project."""

    __tablename__ = "project_collaborator_assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_allocation_id: Mapped[int] = mapped_column(
        ForeignKey("student_project_allocations.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    collaborator_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )
