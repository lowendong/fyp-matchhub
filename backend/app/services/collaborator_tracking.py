"""Only coordinator-approved email requests can grant project access."""
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.models.application import StudentOwnProposal
from app.models.collaborator_request import CollaboratorRequest
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.models.fyp_title import FypTitle
from app.models.panel_assignment import StudentProjectAllocation
from app.models.user import User, UserRole


def collaborator_project_content(db: Session, allocation: StudentProjectAllocation) -> dict:
    title = (db.get(FypTitle, allocation.fyp_title_id) if allocation.source_type == 'ranked_title'
             else db.get(StudentOwnProposal, allocation.own_proposal_id))
    return {
        'source_type': allocation.source_type,
        'description': getattr(title, 'description', None),
        'expected_outcome': getattr(title, 'expected_outcome', None),
        'tools': getattr(title, 'tools', None),
        'required_skills': getattr(title, 'required_skills', None),
        'preferred_skills': getattr(title, 'preferred_skills', None),
        'prerequisite_courses': getattr(title, 'prerequisite_courses', None),
    }


def approved_requests(db: Session, email: str):
    return db.query(CollaboratorRequest).join(
        StudentProjectAllocation,
        StudentProjectAllocation.id == CollaboratorRequest.project_allocation_id,
    ).filter(
        CollaboratorRequest.email == email.strip().lower(),
        CollaboratorRequest.status == 'approved',
        StudentProjectAllocation.is_active.is_(True),
    )


def ensure_collaborator_assignment_for_allocation(db, allocation):
    request = db.query(CollaboratorRequest).filter(
        CollaboratorRequest.project_allocation_id == allocation.id,
        CollaboratorRequest.status == 'approved',
    ).first()
    if not request or not allocation.is_active:
        return None
    user = db.query(User).filter(
        func.lower(User.email) == request.email, User.is_active.is_(True),
        User.role.in_([UserRole.collaborator, UserRole.lecturer]),
    ).first()
    if not user or user.id == allocation.supervisor_user_id:
        return None
    assignment = db.query(ProjectCollaboratorAssignment).filter(
        ProjectCollaboratorAssignment.project_allocation_id == allocation.id,
    ).first()
    if not assignment:
        assignment = ProjectCollaboratorAssignment(
            project_allocation_id=allocation.id, collaborator_user_id=user.id,
        )
        db.add(assignment)
    else:
        assignment.collaborator_user_id = user.id
    db.flush()
    return assignment


def link_approved_projects(db: Session, user: User):
    requests = approved_requests(db, user.email).with_for_update().all()
    for request in requests:
        allocation = db.get(StudentProjectAllocation, request.project_allocation_id)
        ensure_collaborator_assignment_for_allocation(db, allocation)


def sync_collaborator_assignments(db: Session) -> int:
    created = 0
    for request in db.query(CollaboratorRequest).filter(CollaboratorRequest.status == 'approved').all():
        allocation = db.get(StudentProjectAllocation, request.project_allocation_id)
        if allocation and ensure_collaborator_assignment_for_allocation(db, allocation):
            created += 1
    return created
