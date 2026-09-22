from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.models.collaborator_request import CollaboratorRequest

from app.db import get_db
from app.models.academic_submission import AcademicProjectSubmission
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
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


def get_collaborator_project_progress(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_collaborator(current_user)

    rows = (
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
        .all()
    )

    projects = []
    for _, allocation, student, student_profile in rows:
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
        projects.append(
            {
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
        )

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
