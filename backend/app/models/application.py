from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import relationship

from app.db import Base


class StudentFypRanking(Base):
    __tablename__ = "student_fyp_rankings"

    id = Column(Integer, primary_key=True, index=True)

    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    fyp_title_id = Column(Integer, ForeignKey("fyp_titles.id"), nullable=False)

    rank_position = Column(Integer, nullable=False)  # 1, 2, 3, 4, 5
    submitted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    review_status = Column(String(20), nullable=False, default="Pending", server_default="Pending")
    reviewed_at = Column(DateTime, nullable=True)

    student = relationship("User")
    fyp_title = relationship("FypTitle")

    __table_args__ = (
        UniqueConstraint("student_id", "rank_position", name="uq_student_rank_position"),
        UniqueConstraint("student_id", "fyp_title_id", name="uq_student_rank_title"),
    )

class StudentOwnProposal(Base):
    __tablename__ = "student_own_proposals"

    id = Column(Integer, primary_key=True, index=True)

    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    lecturer_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    title = Column(String(255), nullable=False)
    area = Column(String(255), nullable=True)
    potential_collaborator = Column(String(255), nullable=True)
    tools = Column(Text, nullable=True)
    description = Column(Text, nullable=True)
    expected_outcome = Column(Text, nullable=True)

    status = Column(String(50), nullable=False, default="Submitted")
    lecturer_response = Column(Text, nullable=True)

    submitted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    reviewed_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    student = relationship("User", foreign_keys=[student_id])
    lecturer = relationship("User", foreign_keys=[lecturer_user_id])

    __table_args__ = (
        UniqueConstraint("student_id", "lecturer_user_id", name="uq_student_own_proposal_lecturer"),
    )
