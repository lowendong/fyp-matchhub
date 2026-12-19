import enum
from datetime import datetime, timezone
from sqlalchemy import BigInteger, Boolean, DateTime, Enum, Integer, String
from sqlalchemy.orm import Mapped, mapped_column
from app.db import Base


class UserRole(str, enum.Enum):
    student = "student"
    lecturer = "lecturer"
    coordinator = "coordinator"
    collaborator = "collaborator"
    admin = "admin"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    first_name: Mapped[str] = mapped_column(String(80), nullable=False)
    last_name: Mapped[str] = mapped_column(String(80), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    reset_code_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reset_code_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    role: Mapped[UserRole] = mapped_column(Enum(UserRole), nullable=False, default=UserRole.student)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    profile_picture_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    profile_picture_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    @property
    def profile_picture_url(self) -> str | None:
        if not self.profile_picture_path:
            return None

        version = ""
        if self.profile_picture_updated_at:
            version = f"?v={int(self.profile_picture_updated_at.timestamp() * 1_000_000)}"
        return f"/auth/users/{self.id}/profile-picture{version}"


class AuthRateLimit(Base):
    __tablename__ = "auth_rate_limits"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False)
