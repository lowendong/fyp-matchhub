from datetime import datetime, timezone
from app.models.lecturer_profile import LecturerProfile

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.db import get_db
from app.models.application import StudentFypRanking
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.user import User
from app.models.student_profile import StudentProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.routers.auth import get_current_user
from app.schemas.fyp_title import (
    FypTitleCreate,
    FypTitleOut,
    FypTitleUpdate,
    RejectTitleRequest,
)
from app.services.topic_similarity import lock_topic_registry, record_proposal_version
from app.services.deadline_policy import enforce_activity, finalize_expired_applications, lock_policy_registry
from app.routers.topic_review import ProposalDecision, review_proposal

router = APIRouter(prefix="/fyp-titles", tags=["FYP Titles"])

EDITABLE_TITLE_STATUSES = {FypTitleStatus.draft, FypTitleStatus.rejected}

TITLE_SUBMISSION_FIELDS = {
    "title": "Project title",
    "potential_collaborator": "Potential collaborator",
    "required_skills": "Required skills",
    "preferred_skills": "Preferred skills",
    "prerequisite_courses": "Prerequisite courses",
    "tools": "Tools",
    "description": "Project description",
    "expected_outcome": "Expected outcome",
}


def validate_title_submission(values):
    errors = [
        {"loc": ["body", field], "msg": f"{label} is required.", "type": "value_error"}
        for field, label in TITLE_SUBMISSION_FIELDS.items()
        if not (values.get(field) or "").strip()
    ]
    quota = values.get("quota")
    if not isinstance(quota, int) or not 1 <= quota <= 6:
        errors.append({"loc": ["body", "quota"], "msg": "Please select a student quota from 1 to 6.", "type": "value_error"})
    if errors:
        raise HTTPException(status_code=422, detail=errors)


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


def get_owned_lecturer_title(db: Session, title_id: int, lecturer_id: int) -> FypTitle:
    title = db.query(FypTitle).filter_by(id=title_id, lecturer_user_id=lecturer_id).populate_existing().first()
    if title is None:
        raise HTTPException(status_code=404, detail="FYP title not found.")
    return title


def build_fyp_title_response(title, db: Session, *, lecturer_profiles=None):
    lecturer = title.lecturer

    lecturer_name = "Unknown Lecturer"
    if lecturer:
        lecturer_name = f"{lecturer.first_name} {lecturer.last_name}".strip()

    if lecturer_profiles is None:
        lecturer_profile = db.query(LecturerProfile).filter_by(user_id=title.lecturer_user_id).first()
    else:
        lecturer_profile = lecturer_profiles.get(title.lecturer_user_id)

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

        "quota": getattr(title, "quota", 1) or 1,
        "allocated_count": getattr(title, "allocated_count", 0),

        "similarity_score": getattr(title, "similarity_score", 0),
        "duplicate_risk": getattr(title, "duplicate_risk", "Low"),

        "submitted_at": title.submitted_at,
        "created_at": title.created_at,
        "updated_at": title.updated_at,

        "rejection_reason": title.rejection_reason,
"reviewed_at": title.reviewed_at,
    }


def get_ranked_title_directory_metadata(titles: list[FypTitle], db: Session):
    """Return live applicant totals and active assignee names for each title."""
    title_ids = [title.id for title in titles]
    if not title_ids:
        return {}, {}

    applicant_counts = dict(
        db.query(
            StudentFypRanking.fyp_title_id,
            func.count(StudentFypRanking.id),
        )
        .filter(StudentFypRanking.fyp_title_id.in_(title_ids))
        .group_by(StudentFypRanking.fyp_title_id)
        .all()
    )

    student_names = {}
    allocations = (
        db.query(StudentProjectAllocation.fyp_title_id, User, StudentProfile)
        .join(User, User.id == StudentProjectAllocation.student_user_id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .filter(
            StudentProjectAllocation.fyp_title_id.in_(title_ids),
            StudentProjectAllocation.is_active.is_(True),
        )
        .order_by(StudentProjectAllocation.id)
        .all()
    )
    for title_id, student, profile in allocations:
        name = (profile.full_name if profile else None) or (
            f"{student.first_name or ''} {student.last_name or ''}".strip()
        )
        student_names.setdefault(title_id, []).append(name or "Student")

    return applicant_counts, student_names


@router.post("/lecturer", response_model=FypTitleOut)
def create_fyp_title(
    payload: FypTitleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)
    if payload.submit:
        validate_title_submission(payload.model_dump())
        enforce_activity(db, "lecturer_title_submission", current_user.id)
    lock_topic_registry(db)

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
        similarity_score=0,
        duplicate_risk="Not screened",
        submitted_at=datetime.now(timezone.utc) if payload.submit else None,
    )

    db.add(fyp_title)
    if payload.submit:
        record_proposal_version(db, "lecturer", fyp_title)
    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.get("/lecturer/mine", response_model=list[FypTitleOut])
def get_my_lecturer_titles(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)
    finalize_expired_applications(db)
    db.commit()

    titles = (
        db.query(FypTitle)
        .filter(FypTitle.lecturer_user_id == current_user.id)
        .order_by(FypTitle.created_at.desc())
        .all()
    )

    applicant_counts, student_names = get_ranked_title_directory_metadata(titles, db)
    pending_counts = dict(db.query(StudentFypRanking.fyp_title_id, func.count(StudentFypRanking.id)).filter(
        StudentFypRanking.fyp_title_id.in_([title.id for title in titles]),
        StudentFypRanking.review_status == "Pending",
        ~StudentFypRanking.student_id.in_(db.query(StudentProjectAllocation.student_user_id).filter_by(is_active=True)),
    ).group_by(StudentFypRanking.fyp_title_id).all())

    responses = []
    for title in titles:
        response = build_fyp_title_response(title, db)
        assigned_names = student_names.get(title.id, [])
        response["applicant_count"] = applicant_counts.get(title.id, 0)
        response["pending_applicant_count"] = pending_counts.get(title.id, 0)
        response["student_names"] = assigned_names
        response["allocated_count"] = len(assigned_names)
        responses.append(response)
    return responses


@router.put("/lecturer/{title_id}", response_model=FypTitleOut)
def update_my_lecturer_title(
    title_id: int,
    payload: FypTitleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)
    if payload.submit:
        enforce_activity(db, "lecturer_title_submission", current_user.id)
    lock_topic_registry(db)

    fyp_title = get_owned_lecturer_title(db, title_id, current_user.id)

    if fyp_title.status not in EDITABLE_TITLE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail="A submitted title cannot be edited.",
        )

    update_data = payload.model_dump(exclude_unset=True)

    submit = update_data.pop("submit", False)

    if submit:
        # A partial update must also validate the fields already saved in the draft.
        values = {field: getattr(fyp_title, field) for field in (*TITLE_SUBMISSION_FIELDS, "quota")}
        validate_title_submission({**values, **update_data})

    for field, value in update_data.items():
        setattr(fyp_title, field, value)

    if submit:
        fyp_title.status = FypTitleStatus.pending
        fyp_title.similarity_score = 0
        fyp_title.duplicate_risk = "Not screened"
        fyp_title.submitted_at = datetime.now(timezone.utc)
        fyp_title.reviewed_at = None
        fyp_title.rejection_reason = None
        record_proposal_version(db, "lecturer", fyp_title)

    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.patch("/lecturer/{title_id}/return-to-draft", response_model=FypTitleOut)
def return_my_lecturer_title_to_draft(
    title_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_lecturer(current_user)
    lock_policy_registry(db)
    lock_topic_registry(db)

    fyp_title = get_owned_lecturer_title(db, title_id, current_user.id)
    if fyp_title.status == FypTitleStatus.draft:
        return to_title_out(fyp_title)
    if fyp_title.status != FypTitleStatus.pending:
        raise HTTPException(status_code=409, detail="Only pending titles can be moved to draft.")

    enforce_activity(db, "lecturer_title_submission", current_user.id)
    fyp_title.status = FypTitleStatus.draft
    fyp_title.submitted_at = None
    fyp_title.reviewed_at = None
    fyp_title.rejection_reason = None
    fyp_title.similarity_score = 0
    fyp_title.duplicate_risk = "Not screened"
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
    lock_policy_registry(db)
    lock_topic_registry(db)

    fyp_title = get_owned_lecturer_title(db, title_id, current_user.id)

    if fyp_title.status == FypTitleStatus.approved:
        raise HTTPException(
            status_code=400,
            detail="Approved title cannot be deleted.",
        )

    if fyp_title.status == FypTitleStatus.pending:
        raise HTTPException(status_code=409, detail="Move this pending title to draft first.")
    if fyp_title.status not in EDITABLE_TITLE_STATUSES:
        enforce_activity(db, "lecturer_title_submission", current_user.id)
    if (db.query(StudentFypRanking.id).filter_by(fyp_title_id=title_id).first()
            or db.query(StudentProjectAllocation.id).filter_by(fyp_title_id=title_id).first()):
        raise HTTPException(409, "This title has student application or assignment history and cannot be permanently deleted.")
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
        .order_by(FypTitle.submitted_at.asc(), FypTitle.id.asc())
        .all()
    )

    return [build_fyp_title_response(title, db) for title in titles]


@router.post("/coordinator/{title_id}/approve", response_model=FypTitleOut)
def approve_fyp_title(
    title_id: int,
    review: ProposalDecision | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    lock_topic_registry(db)

    fyp_title = db.query(FypTitle).filter(FypTitle.id == title_id).first()

    if not fyp_title:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if fyp_title.status != FypTitleStatus.pending:
        raise HTTPException(
            status_code=400,
            detail="Only pending titles can be approved.",
        )

    # Route legacy approval calls through the same stale-review protection.
    if review is None:
        raise HTTPException(409, "Open Title Review and refresh similarity matches before approving.")
    review_proposal(f"lecturer:{title_id}", review.model_copy(update={"decision": "approved"}), current_user, db)
    db.refresh(fyp_title)
    return to_title_out(fyp_title)


@router.post("/coordinator/{title_id}/reject", response_model=FypTitleOut)
def reject_fyp_title(
    title_id: int,
    payload: RejectTitleRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    lock_topic_registry(db)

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
    reason = payload.rejection_reason if payload else None
    fyp_title.rejection_reason = (reason or "").strip() or None

    db.commit()
    db.refresh(fyp_title)

    return to_title_out(fyp_title)


@router.get("/student/titles/{title_id}", response_model=FypTitleOut)
def get_student_title_details(
    title_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    title = db.get(FypTitle, title_id)
    assigned = db.query(StudentProjectAllocation.id).filter_by(
        student_user_id=current_user.id, fyp_title_id=title_id, is_active=True,
    ).first()
    if not title or (title.status != FypTitleStatus.approved and not assigned):
        raise HTTPException(status_code=404, detail="FYP title details were not found.")

    students = db.query(User, StudentProfile).join(
        StudentProjectAllocation, StudentProjectAllocation.student_user_id == User.id,
    ).outerjoin(StudentProfile, StudentProfile.user_id == User.id).filter(
        StudentProjectAllocation.fyp_title_id == title_id,
        StudentProjectAllocation.is_active.is_(True),
    ).order_by(StudentProjectAllocation.id).all()
    response = build_fyp_title_response(title, db)
    response["student_names"] = [
        (profile.full_name if profile else None)
        or f"{student.first_name or ''} {student.last_name or ''}".strip() or "Student"
        for student, profile in students
    ]
    response["allocated_count"] = len(response["student_names"])
    return response


@router.get("/student/approved", response_model=list[FypTitleOut])
def get_approved_titles_for_students(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    titles = (
        db.query(FypTitle)
        .filter(FypTitle.status == FypTitleStatus.approved)
        .options(joinedload(FypTitle.lecturer))
        .order_by(FypTitle.reviewed_at.desc(), FypTitle.created_at.desc())
        .all()
    )

    student_names = {}
    lecturer_profiles = {}
    if titles:
        lecturer_profiles = {
            profile.user_id: profile for profile in db.query(LecturerProfile)
            .filter(LecturerProfile.user_id.in_({title.lecturer_user_id for title in titles})).all()
        }
        allocations = (
            db.query(StudentProjectAllocation.fyp_title_id, User, StudentProfile)
            .join(User, User.id == StudentProjectAllocation.student_user_id)
            .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
            .filter(
                StudentProjectAllocation.fyp_title_id.in_([title.id for title in titles]),
                StudentProjectAllocation.is_active.is_(True),
            )
            .order_by(StudentProjectAllocation.id)
            .all()
        )
        for title_id, student, profile in allocations:
            name = (profile.full_name if profile else None) or f"{student.first_name or ''} {student.last_name or ''}".strip()
            student_names.setdefault(title_id, []).append(name or "Student")

    responses = []
    for title in titles:
        response = build_fyp_title_response(title, db, lecturer_profiles=lecturer_profiles)
        response["student_names"] = student_names.get(title.id, [])
        response["allocated_count"] = len(response["student_names"])
        responses.append(response)
    return responses
