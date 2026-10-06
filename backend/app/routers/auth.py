from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from app.db import get_db
from app.models.lecturer_profile import LecturerProfile
from app.models.collaborator_profile import CollaboratorProfile
from app.models.student_profile import StudentProfile
from app.models.user import User
from app.models.user import UserRole
from app.services.collaborator_tracking import link_approved_projects, approved_requests
from app.services.collaborator_verification import issue_code, verify_registration
from app.schemas.auth import (
    MessageResponse,
    PasswordResetConfirm,
    PasswordResetRequest,
    TokenResponse,
    UserCreate,
    UserLogin,
    UserOut,
)
from app.services.security import create_access_token, decode_access_token, hash_password, verify_password

import random
from datetime import datetime, timedelta
from app.services.email import send_password_reset_code

router = APIRouter(prefix="/auth", tags=["Authentication"])
security = HTTPBearer(auto_error=False)


def split_profile_full_name(full_name: str | None) -> tuple[str | None, str | None]:
    parts = [part for part in str(full_name or "").strip().split() if part]

    if not parts:
        return None, None

    first_name = parts[0][:80]
    last_name = " ".join(parts[1:])[:80] if len(parts) > 1 else ""

    return first_name, last_name


def get_saved_profile_full_name(db: Session, user: User) -> str | None:
    role = user.role.value if hasattr(user.role, "value") else user.role

    if role == "student":
        profile = db.query(StudentProfile).filter(StudentProfile.user_id == user.id).first()
        return profile.full_name if profile else None

    if role in {"lecturer", "coordinator"}:
        profile = db.query(LecturerProfile).filter(LecturerProfile.user_id == user.id).first()
        return profile.full_name if profile else None

    if role == "collaborator":
        profile = db.query(CollaboratorProfile).filter_by(user_id=user.id).first()
        return profile.full_name if profile else None

    return None


def sync_user_name_from_saved_profile(db: Session, user: User) -> bool:
    profile_full_name = get_saved_profile_full_name(db, user)

    if not profile_full_name:
        return False

    first_name, last_name = split_profile_full_name(profile_full_name)

    if first_name is None:
        return False

    last_name = last_name or ""

    if user.first_name == first_name and user.last_name == last_name:
        return False

    user.first_name = first_name
    user.last_name = last_name
    return True


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.query(User).filter(User.email == email.lower()).first()


@router.get("/users/{user_id}/profile-picture", include_in_schema=False)
def get_user_profile_picture(user_id: int, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not user or not user.profile_picture_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile picture not found.")

    file_path = Path(user.profile_picture_path)
    if not file_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile picture not found.")

    media_type = "image/png" if file_path.suffix.lower() == ".png" else "image/jpeg"
    return FileResponse(
        path=file_path,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing authentication token")

    try:
        payload = decode_access_token(credentials.credentials)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    email = payload.get("sub")
    if not email:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")

    user = get_user_by_email(db, email)
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User is not active")
    return user


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, db: Session = Depends(get_db)):
    existing_user = get_user_by_email(db, payload.email)
    if existing_user:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")

    if payload.role == UserRole.collaborator:
        verify_registration(db, payload.email, payload.verification_code)
    elif approved_requests(db, payload.email).first():
        raise HTTPException(403, 'Use Collaborator registration and verify this approved email.')

    user = User(
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        email=payload.email.lower(),
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.flush()
    if user.role == UserRole.collaborator:
        link_approved_projects(db, user)
    db.commit()
    db.refresh(user)

    access_token = create_access_token(user.email, {"role": user.role.value, "user_id": user.id})
    return TokenResponse(access_token=access_token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    user = get_user_by_email(db, payload.email)
    if user is None:
        detail = "Invalid email or password" if not payload.password.strip() else "Invalid email"
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)

    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid password")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account has been deactivated")

    if payload.role != user.role:
        raise HTTPException(
          status_code=status.HTTP_403_FORBIDDEN,
          detail="Selected role does not match this account. Please choose the correct role.",
        )

    if sync_user_name_from_saved_profile(db, user):
        db.commit()
        db.refresh(user)

    access_token = create_access_token(user.email, {"role": user.role.value, "user_id": user.id})
    return TokenResponse(access_token=access_token, user=UserOut.model_validate(user))


@router.post("/collaborator-registration-code")
def collaborator_registration_code(payload: PasswordResetRequest, db: Session = Depends(get_db)):
    return issue_code(db, payload.email)


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if sync_user_name_from_saved_profile(db, current_user):
        db.commit()
        db.refresh(current_user)

    return UserOut.model_validate(current_user)


@router.post("/request-password-reset", response_model=MessageResponse)
def request_password_reset(payload: PasswordResetRequest, db: Session = Depends(get_db)):
    user = get_user_by_email(db, payload.email)

    # Do not tell outsiders whether the email exists.
    if user is None or not user.is_active:
        return MessageResponse(message="If this email is registered, a 6-digit verification code will be sent.")

    code = f"{random.randint(0, 999999):06d}"

    user.reset_code_hash = hash_password(code)
    user.reset_code_expires_at = datetime.utcnow() + timedelta(minutes=10)

    db.commit()

    send_password_reset_code(user.email, code)

    return MessageResponse(message="A 6-digit verification code has been sent to your email.")

@router.post("/reset-password", response_model=MessageResponse)
def reset_password(payload: PasswordResetConfirm, db: Session = Depends(get_db)):
    if payload.new_password != payload.confirm_new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password and confirm password do not match.",
        )

    user = get_user_by_email(db, payload.email)

    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid email or verification code.",
        )

    if not user.reset_code_hash or not user.reset_code_expires_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please request a new verification code.",
        )

    if user.reset_code_expires_at < datetime.utcnow():
        user.reset_code_hash = None
        user.reset_code_expires_at = None
        db.commit()

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code.",
        )

    if not verify_password(payload.code, user.reset_code_hash):
        raise HTTPException(
           status_code=status.HTTP_400_BAD_REQUEST,
           detail="Invalid verification code.",
        )

    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
           status_code=status.HTTP_400_BAD_REQUEST,
           detail="New password cannot be the same as your old password.",
        )

    user.password_hash = hash_password(payload.new_password)
    user.reset_code_hash = None
    user.reset_code_expires_at = None

    db.commit()

    return MessageResponse(message="Password has been reset successfully. You can now log in with your new password.")

@router.post("/logout", response_model=MessageResponse)
def logout():
    # JWT logout is handled in frontend by deleting the token.
    # Later, you can add a token blocklist table if needed.
    return MessageResponse(message="Logged out successfully")
