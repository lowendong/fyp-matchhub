from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.models.lecturer_profile import LecturerProfile
from app.models.user import User
from app.routers.auth import sync_user_name_from_saved_profile
from app.routers.student_profile import (
    ALLOWED_PROFILE_PICTURE_EXTENSIONS,
    MAX_PROFILE_PICTURE_SIZE,
    PROFILE_PICTURE_DIR,
    prepare_profile_picture,
    remove_stored_profile_picture,
)
from app.schemas.auth import UserOut
from app.schemas.lecturer_profile import StaffProfileUpdate


def require_profile_role(user: User, expected_role: str):
    role = user.role.value if hasattr(user.role, "value") else user.role

    if role != expected_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Only {expected_role} accounts can access this function.",
        )


def get_or_create_staff_profile(db: Session, user: User) -> LecturerProfile:
    # Both staff roles use the same fields, stored separately by their user ID.
    profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == user.id)
        .first()
    )

    if profile:
        return profile

    full_name = f"{user.first_name} {user.last_name}".strip()

    role = user.role.value if hasattr(user.role, "value") else user.role
    lecturer_defaults = dict(
        department="Department of Software Engineering",
        office_location="FSKTM Block A, Level 3",
        consultation_hours="Monday and Wednesday, 2:00 PM - 4:00 PM",
        expertise_research_area="Software Engineering, Academic Information Systems, Recommendation Systems",
        preferred_scope="Academic management systems, allocation workflow, decision support, and web-based information systems.",
        expected_fyp_level="Proposal must include a clear problem, user workflow, database design, system modules, evaluation plan, and realistic implementation scope.",
    ) if role == "lecturer" else {}
    profile = LecturerProfile(
        user_id=user.id,
        full_name=full_name,
        email=user.email,
        **lecturer_defaults,
    )

    db.add(profile)
    db.commit()
    db.refresh(profile)

    return profile


def update_staff_profile(payload: StaffProfileUpdate, db: Session, current_user: User):
    profile = get_or_create_staff_profile(db, current_user)

    update_data = payload.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        setattr(profile, field, value)

    sync_user_name_from_saved_profile(db, current_user)

    db.commit()
    db.refresh(profile)

    return profile


async def upload_staff_profile_picture(file: UploadFile, db: Session, current_user: User):
    original_filename = Path(file.filename or "").name
    extension = Path(original_filename).suffix.lower()
    if extension not in ALLOWED_PROFILE_PICTURE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a PNG, JPG, JPEG, or WEBP image.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please choose an image.")
    if len(file_bytes) > MAX_PROFILE_PICTURE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Profile picture size cannot exceed 5 MB.",
        )

    image, stored_extension, image_format = prepare_profile_picture(file_bytes)
    user_folder = PROFILE_PICTURE_DIR / f"user_{current_user.id}"
    user_folder.mkdir(parents=True, exist_ok=True)
    file_path = user_folder / f"{uuid4().hex}{stored_extension}"

    save_options = {"optimize": True}
    if image_format == "JPEG":
        save_options["quality"] = 88
    image.save(file_path, format=image_format, **save_options)

    previous_path = current_user.profile_picture_path
    current_user.profile_picture_path = str(file_path.resolve())
    current_user.profile_picture_updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(current_user)

    if previous_path != current_user.profile_picture_path:
        remove_stored_profile_picture(previous_path)

    return UserOut.model_validate(current_user)


def delete_staff_profile_picture(db: Session, current_user: User):
    previous_path = current_user.profile_picture_path
    current_user.profile_picture_path = None
    current_user.profile_picture_updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(current_user)
    remove_stored_profile_picture(previous_path)

    return UserOut.model_validate(current_user)
