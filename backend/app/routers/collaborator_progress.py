from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.models.collaborator_request import CollaboratorRequest

from app.db import get_db
from app.models.academic_submission import AcademicProjectSubmission
from app.models.application import StudentOwnProposal
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.models.fyp_title import FypTitle
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User
from app.routers.auth import get_current_user
from app.services.panel_allocation_engine import role_value, user_display_name


router = APIRouter(prefix="/collaborator/progress", tags=["Collaborator Progress"])
MILESTONES = (
    ("monitoring", "Monitoring"),
    ("viva", "Viva"),
    ("final_report", "Final Report"),
)


def require_collaborator(user: User):
    if role_value(user) not in ("collaborator", "lecturer"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only collaborator accounts can access project progress.",
        )


def collaborator_projects_query(db: Session, current_user: User):
    return (
        db.query(ProjectCollaboratorAssignment, StudentProjectAllocation, User, StudentProfile)
        .join(
            StudentProjectAllocation,
            StudentProjectAllocation.id == ProjectCollaboratorAssignment.project_allocation_id,
        )
        .join(User, User.id == StudentProjectAllocation.student_user_id)
        .join(CollaboratorRequest, CollaboratorRequest.project_allocation_id == StudentProjectAllocation.id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .filter(
            ProjectCollaboratorAssignment.collaborator_user_id == current_user.id,
            CollaboratorRequest.status == "approved",
            CollaboratorRequest.email == current_user.email.lower(),
            StudentProjectAllocation.supervisor_user_id != current_user.id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .order_by(User.first_name.asc(), User.last_name.asc(), StudentProjectAllocation.id.asc())
    )


def project_progress_dict(db: Session, allocation, student, student_profile):
    supervisor = db.query(User).filter(User.id == allocation.supervisor_user_id).first()
    supervisor_profile = db.query(LecturerProfile).filter(
        LecturerProfile.user_id == allocation.supervisor_user_id
    ).first()
    submissions = db.query(AcademicProjectSubmission).filter(
        AcademicProjectSubmission.project_allocation_id == allocation.id
    ).all()
    submission_map = {submission.submission_type: submission for submission in submissions}

    milestones = []
    for submission_type, label in MILESTONES:
        submission = submission_map.get(submission_type)
        milestones.append(
            {
                "type": submission_type,
                "label": label,
                "is_submitted": submission is not None,
                "submitted_at": submission.updated_at if submission else None,
            }
        )

    submitted_count = sum(item["is_submitted"] for item in milestones)
    if submitted_count == len(MILESTONES):
        overall_status = "Completed"
    elif submitted_count:
        overall_status = "In progress"
    else:
        overall_status = "Not started"

    activity_dates = [submission.updated_at for submission in submissions if submission.updated_at]
    return {
        "project_allocation_id": allocation.id,
        "project_title": allocation.project_title,
        "project_area": allocation.project_area,
        "student_user_id": student.id,
        "student_name": user_display_name(student, student_profile),
        "matric_number": student_profile.matric_number if student_profile else None,
        "supervisor_name": user_display_name(supervisor, supervisor_profile),
        "student_email": student.email,
        "supervisor_email": supervisor.email if supervisor else None,
        "overall_status": overall_status,
        "submitted_count": submitted_count,
        "total_milestones": len(MILESTONES),
        "progress_percentage": round((submitted_count / len(MILESTONES)) * 100),
        "latest_activity_at": max(activity_dates) if activity_dates else None,
        "milestones": milestones,
    }


def get_collaborator_project_progress(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_collaborator(current_user)
    rows = collaborator_projects_query(db, current_user).all()
    projects = [project_progress_dict(db, allocation, student, profile) for _, allocation, student, profile in rows]
    return {
        "summary": {
            "total_projects": len(projects),
            "in_progress": sum(project["overall_status"] == "In progress" for project in projects),
            "completed": sum(project["overall_status"] == "Completed" for project in projects),
            "not_started": sum(project["overall_status"] == "Not started" for project in projects),
        },
        "projects": projects,
    }


router.add_api_route("", get_collaborator_project_progress, methods=["GET"])


@router.get("/{project_allocation_id}")
def get_collaborator_project_details(
    project_allocation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_collaborator(current_user)
    row = collaborator_projects_query(db, current_user).filter(
        StudentProjectAllocation.id == project_allocation_id,
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found or collaboration is no longer approved.")
    _, allocation, student, profile = row
    project = project_progress_dict(db, allocation, student, profile)
    title = db.get(FypTitle, allocation.fyp_title_id) if allocation.source_type == "ranked_title" else db.get(StudentOwnProposal, allocation.own_proposal_id)
    project.update({
        "source_type": allocation.source_type,
        "description": title.description if title else None,
        "expected_outcome": title.expected_outcome if title else None,
        "tools": title.tools if title else None,
        "required_skills": getattr(title, "required_skills", None),
        "preferred_skills": getattr(title, "preferred_skills", None),
        "prerequisite_courses": getattr(title, "prerequisite_courses", None),
    })
    return project
