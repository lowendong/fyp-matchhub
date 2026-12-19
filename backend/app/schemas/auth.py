from typing import Annotated

from pydantic import AfterValidator, BaseModel, EmailStr, Field, StringConstraints
from app.models.user import UserRole


def validate_bcrypt_length(password: str) -> str:
    if len(password.encode()) > 72:
        raise ValueError("Password must be at most 72 bytes.")
    return password


NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=72), AfterValidator(validate_bcrypt_length)]


class UserCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: NewPassword
    role: UserRole = UserRole.student
    verification_code: str | None = Field(default=None, max_length=6)


class UserLogin(BaseModel):
    email: EmailStr
    # Older accounts could sign up with up to 128 characters.
    password: str = Field(max_length=128)
    role: UserRole


class UserOut(BaseModel):
    id: int
    first_name: str
    last_name: str
    email: EmailStr
    role: UserRole
    is_active: bool
    profile_picture_url: str | None = None

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordResetConfirm(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: NewPassword
    confirm_new_password: NewPassword

class MessageResponse(BaseModel):
    message: str
