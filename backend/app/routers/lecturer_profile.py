from fastapi import APIRouter, Depends, File, UploadFile
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.auth import UserOut
from app.schemas.lecturer_profile import LecturerProfileOut, LecturerProfileUpdate
from app.services.staff_profile import (
    delete_staff_profile_picture,
    get_or_create_staff_profile,
    require_profile_role,
    update_staff_profile,
    upload_staff_profile_picture,
)

router = APIRouter(prefix="/lecturer/me/profile", tags=["Lecturer Profile"])


@router.get("", response_model=LecturerProfileOut)
def get_my_lecturer_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_profile_role(current_user, "lecturer")
    return get_or_create_staff_profile(db, current_user)


@router.put("", response_model=LecturerProfileOut)
def update_my_lecturer_profile(
    payload: LecturerProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_profile_role(current_user, "lecturer")
    return update_staff_profile(payload, db, current_user)


@router.post("/picture", response_model=UserOut)
async def upload_my_lecturer_profile_picture(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_profile_role(current_user, "lecturer")
    return await upload_staff_profile_picture(file, db, current_user)


@router.delete("/picture", response_model=UserOut)
def delete_my_lecturer_profile_picture(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_profile_role(current_user, "lecturer")
    return delete_staff_profile_picture(db, current_user)
