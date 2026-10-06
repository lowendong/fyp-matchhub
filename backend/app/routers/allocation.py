from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.user import User
from app.routers.auth import get_current_user
from app.services.allocation_engine import generate_allocation
from app.services.deadline_policy import finalize_expired_applications

router = APIRouter(prefix="/allocation", tags=["Allocation"])


@router.post("/lecturer/generate")
def generate_lecturer_suggested_allocation(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "lecturer":
        raise HTTPException(
            status_code=403,
            detail="Only lecturer can generate suggested allocation.",
        )

    finalize_expired_applications(db)
    db.commit()
    return generate_allocation(
        db=db,
        lecturer_user_id=current_user.id,
    )
