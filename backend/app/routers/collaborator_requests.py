from datetime import datetime
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.db import get_db
from app.models.collaborator_request import CollaboratorRequest
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.services.collaborator_tracking import collaborator_project_content, ensure_collaborator_assignment_for_allocation
from app.services.panel_allocation_engine import user_display_name

router = APIRouter(prefix='/collaborator-requests', tags=['Collaborator requests'])


class RequestInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    email: EmailStr
    organization: str = Field(default='', max_length=255)
    consent_confirmed: Literal[True]

    @field_validator('name')
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError('Enter the collaborator name.')
        return value.strip()


class ReviewInput(BaseModel):
    decision: Literal['approved', 'rejected']
    note: str = Field(default='', max_length=2000)
    expected_status: Literal['pending', 'approved', 'active', 'rejected'] | None = None
    expected_submitted_at: datetime | None = None


class PendingRequestSnapshot(BaseModel):
    id: int = Field(gt=0)
    submitted_at: datetime


class ApproveAllInput(BaseModel):
    requests: list[PendingRequestSnapshot] = Field(min_length=1)


def require_role(user, role):
    if user.role != role:
        raise HTTPException(403, 'You cannot access this function.')


def request_dict(db, row):
    project = db.get(StudentProjectAllocation, row.project_allocation_id)
    student = db.get(User, row.student_user_id)
    assignment = db.query(ProjectCollaboratorAssignment).filter_by(project_allocation_id=project.id).first()
    account = db.get(User, assignment.collaborator_user_id) if assignment else None
    active = row.status == 'approved' and account and account.is_active and account.email.lower() == row.email
    return {
        'id': row.id, 'name': row.name, 'email': row.email,
        'organization': row.organization, 'status': 'active' if active else row.status,
        'review_note': row.review_note, 'submitted_at': row.submitted_at,
        'reviewed_at': row.reviewed_at, 'project_title': project.project_title,
        'student_name': f'{student.first_name} {student.last_name}'.strip(),
        'project_allocation_id': project.id,
    }


@router.get('/student')
def student_request(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.student)
    project = db.query(StudentProjectAllocation).filter_by(student_user_id=current_user.id, is_active=True).first()
    if not project:
        return {'project': None, 'request': None}
    row = db.query(CollaboratorRequest).filter_by(project_allocation_id=project.id).first()
    return {'project': {'id': project.id, 'title': project.project_title}, 'request': request_dict(db, row) if row else None}


@router.put('/student')
def submit_request(payload: RequestInput, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.student)
    project = db.query(StudentProjectAllocation).filter_by(student_user_id=current_user.id, is_active=True).with_for_update().first()
    if not project:
        raise HTTPException(409, 'You need a confirmed project before adding a collaborator.')
    row = db.query(CollaboratorRequest).filter_by(project_allocation_id=project.id).with_for_update().first()
    if row and row.status == 'pending':
        raise HTTPException(409, 'Your collaborator request is pending review.')
    if row and row.status == 'approved':
        raise HTTPException(409, 'Your collaborator is approved. Contact the coordinator to change it.')
    email = str(payload.email).lower()
    account = db.query(User).filter(func.lower(User.email) == email).first()
    if account and (account.role not in (UserRole.collaborator, UserRole.lecturer) or not account.is_active or account.id == project.supervisor_user_id):
        raise HTTPException(409, 'This email cannot be used as the collaborator for your project.')
    values = {
        'name': payload.name, 'email': email, 'organization': payload.organization.strip() or None,
        'consent_confirmed': True, 'status': 'pending', 'review_note': None,
        'reviewed_at': None, 'reviewed_by_user_id': None, 'submitted_at': datetime.utcnow(),
    }
    if row:
        # SQLite does not enforce FOR UPDATE. Only a rejected row can be resubmitted.
        updated = db.query(CollaboratorRequest).filter_by(id=row.id, status='rejected').update(values)
        if not updated:
            raise HTTPException(409, 'Your collaborator request changed. Refresh to see its current status.')
    else:
        db.add(CollaboratorRequest(project_allocation_id=project.id, student_user_id=current_user.id, **values))
    db.commit()
    return student_request(db, current_user)


@router.get('/lecturer')
def lecturer_requests(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.lecturer)
    rows = (
        db.query(CollaboratorRequest, StudentProjectAllocation, User, StudentProfile)
        .join(StudentProjectAllocation, StudentProjectAllocation.id == CollaboratorRequest.project_allocation_id)
        .join(User, User.id == StudentProjectAllocation.student_user_id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .filter(
            StudentProjectAllocation.supervisor_user_id == current_user.id,
            StudentProjectAllocation.is_active.is_(True),
            CollaboratorRequest.status == 'approved',
        )
        .order_by(CollaboratorRequest.reviewed_at.desc(), CollaboratorRequest.id.desc())
        .all()
    )
    return {'requests': [
        {
            'id': row.id,
            'project_allocation_id': project.id,
            'source_type': project.source_type,
            'project_title': project.project_title,
            'student_name': user_display_name(student, profile),
            'matric_number': profile.matric_number if profile else None,
            'name': row.name,
            'email': row.email,
        }
        for row, project, student, profile in rows
    ]}


@router.get('/coordinator')
def coordinator_requests(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.coordinator)
    rows = db.query(CollaboratorRequest).join(StudentProjectAllocation).filter(
        StudentProjectAllocation.is_active.is_(True),
    ).order_by(CollaboratorRequest.submitted_at.desc()).all()
    return {'requests': [request_dict(db, row) for row in rows]}


@router.get('/coordinator/{request_id}/project')
def coordinator_request_project(request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.coordinator)
    project = (
        db.query(StudentProjectAllocation)
        .join(CollaboratorRequest, CollaboratorRequest.project_allocation_id == StudentProjectAllocation.id)
        .filter(CollaboratorRequest.id == request_id, StudentProjectAllocation.is_active.is_(True))
        .first()
    )
    if not project:
        raise HTTPException(404, 'Project details were not found for this request.')
    supervisor = db.get(User, project.supervisor_user_id)
    supervisor_profile = db.query(LecturerProfile).filter_by(user_id=project.supervisor_user_id).first()
    return {
        'project_title': project.project_title,
        'project_area': project.project_area,
        'supervisor_name': user_display_name(supervisor, supervisor_profile),
        **collaborator_project_content(db, project),
    }


def apply_request_review(db, row, decision, coordinator_id, note=''):
    project = db.get(StudentProjectAllocation, row.project_allocation_id)
    if not project or not project.is_active:
        raise HTTPException(409, 'This project is no longer active.')
    if decision == 'approved':
        if row.status != 'pending':
            raise HTTPException(409, 'Only pending requests can be approved.')
        account = db.query(User).filter(func.lower(User.email) == row.email).first()
        if account and (account.role not in (UserRole.collaborator, UserRole.lecturer) or not account.is_active or account.id == project.supervisor_user_id):
            raise HTTPException(409, f'{row.name} cannot be assigned as the collaborator for {project.project_title}.')
    # Check the snapshot at write time as well, since SQLite ignores FOR UPDATE.
    updated = db.query(CollaboratorRequest).filter_by(
        id=row.id, status=row.status, submitted_at=row.submitted_at,
    ).update({
        'status': decision, 'review_note': note.strip() or None,
        'reviewed_by_user_id': coordinator_id, 'reviewed_at': datetime.utcnow(),
    })
    if not updated:
        raise HTTPException(409, 'This request changed. Refresh the approvals page and try again.')
    if decision == 'approved':
        ensure_collaborator_assignment_for_allocation(db, project)
    else:
        db.query(ProjectCollaboratorAssignment).filter_by(project_allocation_id=project.id).delete()


@router.post('/coordinator/approve-all')
def approve_all_requests(payload: ApproveAllInput, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.coordinator)
    expected = {item.id: item.submitted_at for item in payload.requests}
    rows = (db.query(CollaboratorRequest).filter(CollaboratorRequest.id.in_(expected))
            .order_by(CollaboratorRequest.id).populate_existing().with_for_update().all())
    if len(rows) != len(payload.requests) or any(row.status != 'pending' or row.submitted_at != expected[row.id] for row in rows):
        raise HTTPException(409, 'Pending requests changed. Refresh the approvals page and try again.')
    try:
        for row in rows:
            apply_request_review(db, row, 'approved', current_user.id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {'requests': [request_dict(db, row) for row in rows]}


@router.patch('/coordinator/{request_id}')
def review_request(request_id: int, payload: ReviewInput, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_role(current_user, UserRole.coordinator)
    row = db.query(CollaboratorRequest).filter_by(id=request_id).populate_existing().with_for_update().first()
    if not row:
        raise HTTPException(404, 'Request not found.')
    expected_status = 'approved' if payload.expected_status == 'active' else payload.expected_status
    if (expected_status is not None and row.status != expected_status
            or payload.expected_submitted_at is not None and row.submitted_at != payload.expected_submitted_at):
        raise HTTPException(409, 'This request changed. Refresh the approvals page and try again.')
    apply_request_review(db, row, payload.decision, current_user.id, payload.note)
    db.commit()
    return request_dict(db, row)
