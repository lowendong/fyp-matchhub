from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship

from app.db import Base


class CollaboratorProfile(Base):
    __tablename__ = "collaborator_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True)
    full_name = Column(String(160), nullable=False)
    organization = Column(String(255), nullable=True)
    job_title = Column(String(160), nullable=True)
    phone_number = Column(String(50), nullable=True)
    organization_address = Column(String(500), nullable=True)
    availability = Column(String(500), nullable=True)
    expertise = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user = relationship("User")

    @property
    def email(self):
        return self.user.email
