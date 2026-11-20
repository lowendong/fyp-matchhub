from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.collaborator_profile import CollaboratorProfile
from app.models.user import User
from app.routers.auth import get_current_user, sync_user_name_from_saved_profile
from app.schemas.auth import UserOut
from app.schemas.collaborator_profile import CollaboratorProfileOut, CollaboratorProfileUpdate
from app.services.staff_profile import (
    delete_staff_profile_picture,
    require_profile_role,
    upload_staff_profile_picture,
)

router = APIRouter(prefix="/collaborator/me/profile", tags=["Collaborator Profile"])


def get_or_create_profile(db: Session, user: User):
    profile = db.query(CollaboratorProfile).filter_by(user_id=user.id).first()
    if not profile:
        profile = CollaboratorProfile(
            user_id=user.id, full_name=f"{user.first_name} {user.last_name}".strip(),
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


@router.get("", response_model=CollaboratorProfileOut)
def get_my_collaborator_profile(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    require_profile_role(current_user, "collaborator")
    return get_or_create_profile(db, current_user)


@router.put("", response_model=CollaboratorProfileOut)
def update_my_collaborator_profile(
    payload: CollaboratorProfileUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    require_profile_role(current_user, "collaborator")
    profile = get_or_create_profile(db, current_user)
    if payload.organization is None and not (profile.organization or "").strip():
        raise HTTPException(422, detail=[{
            "loc": ["body", "organization"], "msg": "Organization is required.", "type": "missing",
        }])
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(profile, field, value)
    sync_user_name_from_saved_profile(db, current_user)
    db.commit()
    db.refresh(profile)
    return profile


@router.post("/picture", response_model=UserOut)
async def upload_my_collaborator_profile_picture(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    require_profile_role(current_user, "collaborator")
    return await upload_staff_profile_picture(file, db, current_user)


@router.delete("/picture", response_model=UserOut)
def delete_my_collaborator_profile_picture(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    require_profile_role(current_user, "collaborator")
    return delete_staff_profile_picture(db, current_user)
