from datetime import datetime, timezone
from difflib import SequenceMatcher
from app.models.lecturer_profile import LecturerProfile

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.fyp_title import (
    FypTitleCreate,
    FypTitleOut,
    FypTitleUpdate,
    RejectTitleRequest,
)

router = APIRouter(prefix="/fyp-titles", tags=["FYP Titles"])


def require_lecturer(user: User):
    if user.role.value != "lecturer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only lecturer accounts can access this function.",
        )


def require_coordinator(user: User):
    if user.role.value != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only coordinator accounts can access this function.",
        )


def require_student(user: User):
    if user.role.value != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access this function.",
        )


def lecturer_name(user: User | None) -> str | None:
    if not user:
        return None
    return f"{user.first_name} {user.last_name}".strip()


def to_title_out(title: FypTitle) -> FypTitleOut:
    data = FypTitleOut.model_validate(title)
    data.lecturer_name = lecturer_name(title.lecturer)
    data.status = title.status.value if hasattr(title.status, "value") else str(title.status)
    return data


def calculate_similarity(new_title: str, existing_titles: list[FypTitle]) -> tuple[int, str]:
    highest_score = 0

    for existing in existing_titles:
        score = int(
            SequenceMatcher(
                None,
                new_title.lower().strip(),
                existing.title.lower().strip(),
            ).ratio() * 100
        )

        if score > highest_score:
            highest_score = score

    if highest_score >= 70:
        risk = "High"
    elif highest_score >= 40:
        risk = "Medium"
    else:
        risk = "Low"

    return highest_score, risk

def build_fyp_title_response(title, db: Session):
    lecturer = db.query(User).filter(User.id == title.lecturer_user_id).first()

    lecturer_name = "Unknown Lecturer"
    if lecturer:
        lecturer_name = f"{lecturer.first_name} {lecturer.last_name}".strip()

    lecturer_profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == title.lecturer_user_id)
        .first()
    )

    department = "Software Engineering"
    if lecturer_profile and lecturer_profile.department:
        department = lecturer_profile.department

    return {
        "id": title.id,
        "title": title.title,
        "status": title.status.value if hasattr(title.status, "value") else title.status,
        "lecturer_user_id": title.lecturer_user_id,
        "lecturer_name": lecturer_name,
        "department": department,

        "required_skills": title.required_skills,
        "preferred_skills": title.preferred_skills,
        "potential_collaborator": title.potential_collaborator,
        "tools": title.tools,
        "prerequisite_courses": title.prerequisite_courses,
        "description": title.description,
        "expected_outcome": title.expected_outcome,

        "quota": title.quota,
        "allocated_count": getattr(title, "allocated_count", 0),

        "similarity_score": getattr(title, "similarity_score", 0),
        "duplicate_risk": getattr(title, "duplicate_risk", "Low"),

        "submitted_at": title.submitted_at,
        "created_at": title.created_at,
        "updated_at": title.updated_at,

        "rejection_reason": title.rejection_reason,
"reviewed_at": title.reviewed_at,
    }


@router.post("/lecturer", response_model=FypTitleOut)
def create_fyp_title(
    payload: FypTitleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    existing_titles = db.query(FypTitle).filter(FypTitle.id.isnot(None)).all()
    similarity_score, duplicate_risk = calculate_similarity(payload.title, existing_titles)

    status_value = FypTitleStatus.pending if payload.submit else FypTitleStatus.draft

    fyp_title = FypTitle(
        lecturer_user_id=current_user.id,
        title=payload.title,
        required_skills=payload.required_skills,
        preferred_skills=payload.preferred_skills,
        potential_collaborator=payload.potential_collaborator,
        tools=payload.tools,
        prerequisite_courses=payload.prerequisite_courses,
        description=payload.description,
        expected_outcome=payload.expected_outcome,
        quota=payload.quota,
        status=status_value,
        similarity_score=similarity_score,
        duplicate_risk=duplicate_risk,
        submitted_at=datetime.now(timezone.utc) if payload.submit else None,
    )

    db.add(fyp_title)
    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.get("/lecturer/mine", response_model=list[FypTitleOut])
def get_my_lecturer_titles(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    titles = (
        db.query(FypTitle)
        .filter(FypTitle.lecturer_user_id == current_user.id)
        .order_by(FypTitle.created_at.desc())
        .all()
    )

    return [build_fyp_title_response(title, db) for title in titles]


@router.put("/lecturer/{title_id}", response_model=FypTitleOut)
def update_my_lecturer_title(
    title_id: int,
    payload: FypTitleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    fyp_title = (
        db.query(FypTitle)
        .filter(
            FypTitle.id == title_id,
            FypTitle.lecturer_user_id == current_user.id,
        )
        .first()
    )

    if not fyp_title:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if fyp_title.status == FypTitleStatus.approved:
        raise HTTPException(
            status_code=400,
            detail="Approved title cannot be edited.",
        )

    update_data = payload.model_dump(exclude_unset=True)

    submit = update_data.pop("submit", False)

    for field, value in update_data.items():
        setattr(fyp_title, field, value)

    if submit:
        existing_titles = (
            db.query(FypTitle)
            .filter(FypTitle.id != fyp_title.id)
            .all()
        )

        similarity_score, duplicate_risk = calculate_similarity(fyp_title.title, existing_titles)

        fyp_title.status = FypTitleStatus.pending
        fyp_title.similarity_score = similarity_score
        fyp_title.duplicate_risk = duplicate_risk
        fyp_title.submitted_at = datetime.now(timezone.utc)
        fyp_title.rejection_reason = None

    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)

@router.delete("/lecturer/{title_id}")
def delete_my_lecturer_title(
    title_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)

    fyp_title = (
        db.query(FypTitle)
        .filter(
            FypTitle.id == title_id,
            FypTitle.lecturer_user_id == current_user.id,
        )
        .first()
    )

    if not fyp_title:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if fyp_title.status == FypTitleStatus.approved:
        raise HTTPException(
            status_code=400,
            detail="Approved title cannot be deleted.",
        )

    db.delete(fyp_title)
    db.commit()

    return {
        "message": "FYP title deleted successfully."
    }

@router.get("/coordinator/submitted", response_model=list[FypTitleOut])
def get_submitted_titles_for_review(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)

    titles = (
        db.query(FypTitle)
        .filter(FypTitle.status == FypTitleStatus.pending)
        .order_by(FypTitle.submitted_at.desc())
        .all()
    )

    return [build_fyp_title_response(title, db) for title in titles]


@router.post("/coordinator/{title_id}/approve", response_model=FypTitleOut)
def approve_fyp_title(
    title_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)

    fyp_title = db.query(FypTitle).filter(FypTitle.id == title_id).first()

    if not fyp_title:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if fyp_title.status != FypTitleStatus.pending:
        raise HTTPException(
            status_code=400,
            detail="Only pending titles can be approved.",
        )

    fyp_title.status = FypTitleStatus.approved
    fyp_title.reviewed_at = datetime.now(timezone.utc)
    fyp_title.rejection_reason = None

    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.post("/coordinator/{title_id}/reject", response_model=FypTitleOut)
def reject_fyp_title(
    title_id: int,
    payload: RejectTitleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)

    fyp_title = db.query(FypTitle).filter(FypTitle.id == title_id).first()

    if not fyp_title:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if fyp_title.status != FypTitleStatus.pending:
        raise HTTPException(
            status_code=400,
            detail="Only pending titles can be rejected.",
        )

    fyp_title.status = FypTitleStatus.rejected
    fyp_title.reviewed_at = datetime.now(timezone.utc)
    fyp_title.rejection_reason = payload.rejection_reason

    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.get("/student/approved", response_model=list[FypTitleOut])
def get_approved_titles_for_students(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    titles = (
        db.query(FypTitle)
        .filter(FypTitle.status == FypTitleStatus.approved)
        .order_by(FypTitle.reviewed_at.desc(), FypTitle.created_at.desc())
        .all()
    )

    return [build_fyp_title_response(title, db) for title in titles]