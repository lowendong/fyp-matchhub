import hmac
import logging
import secrets
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.db import get_db
from app.models.lecturer_profile import LecturerProfile
from app.models.collaborator_profile import CollaboratorProfile
from app.models.student_profile import StudentProfile
from app.models.user import User
from app.models.user import UserRole
from app.seed import DEMO_PASSWORDS
from app.services.auth_limits import charge_auth_limit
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
from app.services.security import (
    DUMMY_PASSWORD_HASH, auth_digest, create_access_token, decode_access_token, hash_password, verify_password,
)
from app.services.email import email_delivery_configured, send_password_reset_code
from app.services.upload_storage import upload_response

router = APIRouter(prefix="/auth", tags=["Authentication"])
security = HTTPBearer(auto_error=False)
logger = logging.getLogger(__name__)
RESET_REQUEST_MESSAGE = "If this email is registered, a verification code will be sent."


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


def account_token_digest(user: User) -> str:
    return auth_digest("access-token", str(user.id), user.password_hash)


def issue_access_token(user: User) -> str:
    return create_access_token(user.email, {
        "role": user.role.value,
        "user_id": user.id,
        "account": account_token_digest(user),
    })


def send_reset_email(email: str, code: str) -> None:
    try:
        send_password_reset_code(email, code)
    except Exception:
        logger.warning("Failed to deliver a password reset email.")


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
    account_digest = payload.get("account")
    if not isinstance(account_digest, str) or not hmac.compare_digest(account_digest, account_token_digest(user)):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in again.")
    return user


@router.get("/users/{user_id}/profile-picture", include_in_schema=False, dependencies=[Depends(get_current_user)])
def get_user_profile_picture(user_id: int, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not user or not user.profile_picture_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile picture not found.")

    media_type = "image/png" if Path(user.profile_picture_path).suffix.lower() == ".png" else "image/jpeg"
    return upload_response(
        user.profile_picture_path, "profile_pictures",
        media_type=media_type,
        headers={"Cache-Control": "private, no-store"},
        missing_detail="Profile picture not found.",
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, request: Request, db: Session = Depends(get_db)):
    charge_auth_limit(db, request, "register", payload.email)
    if payload.role not in {UserRole.student, UserRole.lecturer, UserRole.coordinator, UserRole.collaborator}:
        raise HTTPException(status_code=403, detail="This role is unavailable for public registration.")
    if get_settings().environment == "production" and payload.email.lower() in DEMO_PASSWORDS:
        raise HTTPException(status_code=403, detail="This email is unavailable for registration.")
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
    try:
        db.add(user)
        db.flush()
        if user.role == UserRole.collaborator:
            link_approved_projects(db, user)
        db.commit()
    except IntegrityError:
        db.rollback()
        if get_user_by_email(db, payload.email):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")
        raise
    db.refresh(user)

    return TokenResponse(access_token=issue_access_token(user), user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, request: Request, db: Session = Depends(get_db)):
    charge_auth_limit(db, request, "login", payload.email)
    user = get_user_by_email(db, payload.email)
    password_hash = user.password_hash if user else DUMMY_PASSWORD_HASH
    matches = verify_password(payload.password, password_hash)
    if not user or not matches:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if get_settings().environment == "production" and DEMO_PASSWORDS.get(user.email.lower()) == payload.password:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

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

    return TokenResponse(access_token=issue_access_token(user), user=UserOut.model_validate(user))


@router.post("/collaborator-registration-code")
def collaborator_registration_code(payload: PasswordResetRequest, request: Request, db: Session = Depends(get_db)):
    charge_auth_limit(db, request, "collaborator-code", payload.email)
    return issue_code(db, payload.email)


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if sync_user_name_from_saved_profile(db, current_user):
        db.commit()
        db.refresh(current_user)

    return UserOut.model_validate(current_user)


@router.post("/request-password-reset", response_model=MessageResponse)
def request_password_reset(
    payload: PasswordResetRequest, request: Request, background: BackgroundTasks, db: Session = Depends(get_db)
):
    charge_auth_limit(db, request, "reset-request", payload.email)
    settings = get_settings()
    response = MessageResponse(message=RESET_REQUEST_MESSAGE)
    if settings.environment != "development" and not email_delivery_configured(settings):
        return response
    user = get_user_by_email(db, payload.email)
    if user is None or not user.is_active:
        return response
    demo_password = DEMO_PASSWORDS.get(user.email.lower())
    if settings.environment == "production" and demo_password and verify_password(demo_password, user.password_hash):
        return response

    code = f"{secrets.randbelow(1_000_000):06d}"
    user.reset_code_hash = auth_digest("password-reset", str(user.id), code)
    user.reset_code_expires_at = datetime.utcnow() + timedelta(minutes=10)
    db.commit()
    background.add_task(send_reset_email, user.email, code)
    return response


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(payload: PasswordResetConfirm, request: Request, db: Session = Depends(get_db)):
    charge_auth_limit(db, request, "reset-confirm", payload.email)
    if payload.new_password != payload.confirm_new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password and confirm password do not match."
        )

    user = get_user_by_email(db, payload.email)
    invalid_code = "Invalid or expired verification code. Please request a new code."
    if (
        user is None
        or not user.is_active
        or not user.reset_code_hash
        or not user.reset_code_expires_at
        or user.reset_code_expires_at <= datetime.utcnow()
        or not hmac.compare_digest(user.reset_code_hash, auth_digest("password-reset", str(user.id), payload.code))
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=invalid_code)

    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password cannot be the same as your old password."
        )
    if get_settings().environment == "production" and DEMO_PASSWORDS.get(user.email.lower()) == payload.new_password:
        raise HTTPException(status_code=400, detail="Choose a different new password.")

    new_password_hash = hash_password(payload.new_password)
    result = db.execute(update(User).where(
        User.id == user.id,
        User.is_active.is_(True),
        User.password_hash == user.password_hash,
        User.reset_code_hash == user.reset_code_hash,
        User.reset_code_expires_at > datetime.utcnow(),
    ).values(password_hash=new_password_hash, reset_code_hash=None, reset_code_expires_at=None))
    if result.rowcount != 1:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=invalid_code)
    db.commit()
    return MessageResponse(message="Password has been reset successfully. You can now log in with your new password.")


@router.post("/logout", response_model=MessageResponse)
def logout():
    # JWT logout is handled in frontend by deleting the token.
    # Later, you can add a token blocklist table if needed.
    return MessageResponse(message="Logged out successfully")
