from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.user import User
from app.models.student_profile import StudentProfile
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.routers.auth import get_current_user
from app.services.project_eligibility import available_titles_in_field, department_to_field
from app.services.suitability_engine import calculate_suitability, calculate_suitability_batch

router = APIRouter(prefix="/suitability", tags=["Suitability"])


def require_student(user: User):
    role = user.role.value if hasattr(user.role, "value") else user.role

    if role != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access suitability.",
        )


@router.get("/student/projects")
def get_my_project_suitability(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    summary_limit: Annotated[int | None, Query(ge=1)] = None,
):
    require_student(current_user)

    profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == current_user.id)
        .first()
    )

    if not profile:
        raise HTTPException(
            status_code=404,
            detail="Student profile not found. Please complete your profile first.",
        )

    if summary_limit is None:
        # The Projects page lets students browse every approved title.
        projects = (
            db.query(FypTitle)
            .filter(FypTitle.status == FypTitleStatus.approved)
            .all()
        )
    elif not (profile.programme or "").strip():
        # Without a programme there is no department to recommend from.
        return []
    else:
        # A short list is a recommendation, so only include titles the student can apply for.
        available = available_titles_in_field(db, department_to_field(profile.programme))
        projects = [title for title, _ in available.values()]

    # The scorer only reads loaded columns. Release the connection before model work.
    db.close()
    results = calculate_suitability_batch(profile, projects)

    if summary_limit is not None:
        results.sort(key=lambda item: (-item["suitability_score"], item["project_id"]))
        return [
            {"project_id": item["project_id"], "suitability_score": item["suitability_score"]}
            for item in results[:summary_limit]
        ]
    results.sort(key=lambda item: item["suitability_score"], reverse=True)

    return results


@router.get("/student/projects/{project_id}")
def get_my_single_project_suitability(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == current_user.id)
        .first()
    )

    if not profile:
        raise HTTPException(
            status_code=404,
            detail="Student profile not found. Please complete your profile first.",
        )

    project = (
        db.query(FypTitle)
        .filter(
            FypTitle.id == project_id,
            FypTitle.status == FypTitleStatus.approved,
        )
        .first()
    )

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Approved FYP title not found.",
        )

    db.close()
    return calculate_suitability(profile, project)
