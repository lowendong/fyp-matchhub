from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.db import Base


class CollaboratorRequest(Base):
    __tablename__ = 'collaborator_requests'
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_allocation_id: Mapped[int] = mapped_column(ForeignKey('student_project_allocations.id', ondelete='CASCADE'), unique=True, index=True)
    student_user_id: Mapped[int] = mapped_column(ForeignKey('users.id'), index=True)
    name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(255), index=True)
    organization: Mapped[str | None] = mapped_column(String(255), nullable=True)
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(20), default='pending')
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by_user_id: Mapped[int | None] = mapped_column(ForeignKey('users.id'), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    __table_args__ = (CheckConstraint("status IN ('pending','approved','rejected')", name='ck_collaborator_request_status'),)


class CollaboratorEmailVerification(Base):
    __tablename__ = 'collaborator_email_verifications'
    email: Mapped[str] = mapped_column(String(255), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(255))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
