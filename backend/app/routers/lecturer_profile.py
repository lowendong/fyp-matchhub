from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.lecturer_profile import LecturerProfile
from app.models.user import User
from app.routers.auth import get_current_user, sync_user_name_from_saved_profile
from app.schemas.lecturer_profile import LecturerProfileOut, LecturerProfileUpdate

router = APIRouter(prefix="/lecturer/me/profile", tags=["Lecturer Profile"])


def require_lecturer(user: User):
    role = user.role.value if hasattr(user.role, "value") else user.role

    if role != "lecturer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only lecturer accounts can access this function.",
        )


def get_or_create_lecturer_profile(db: Session, user: User) -> LecturerProfile:
    profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == user.id)
        .first()
    )

    if profile:
        return profile

    full_name = f"{user.first_name} {user.last_name}".strip()

    profile = LecturerProfile(
        user_id=user.id,
        full_name=full_name,
        email=user.email,
        department="Department of Software Engineering",
        office_location="FSKTM Block A, Level 3",
        consultation_hours="Monday and Wednesday, 2:00 PM - 4:00 PM",
        expertise_research_area="Software Engineering, Academic Information Systems, Recommendation Systems",
        preferred_scope="Academic management systems, allocation workflow, decision support, and web-based information systems.",
        expected_fyp_level="Proposal must include a clear problem, user workflow, database design, system modules, evaluation plan, and realistic implementation scope.",
    )

    db.add(profile)
    db.commit()
    db.refresh(profile)

    return profile


@router.get("", response_model=LecturerProfileOut)
def get_my_lecturer_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    profile = get_or_create_lecturer_profile(db, current_user)

    return profile


@router.put("", response_model=LecturerProfileOut)
def update_my_lecturer_profile(
    payload: LecturerProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    profile = get_or_create_lecturer_profile(db, current_user)

    update_data = payload.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        setattr(profile, field, value)

    sync_user_name_from_saved_profile(db, current_user)

    db.commit()
    db.refresh(profile)

    return profile
