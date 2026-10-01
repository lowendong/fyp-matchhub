from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.panel_assignment import (
    PanelAssignment,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
)
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.schemas.panel_assignment import (
    PanelAssignmentUpdate,
    PanelConflictCreate,
    PanelGenerateRequest,
    PanelLecturerSettingUpdate,
    PanelPublishRequest,
    PanelValidateRequest,
)
from app.services.panel_allocation_engine import (
    PanelAllocationError,
    assert_panel_configuration_valid,
    generate_panel_assignments,
    get_panel_allocation_state,
    lock_panel_assignments,
    panel_assignment_views,
    publish_panel_assignments,
    role_value,
    sync_existing_approved_own_proposals,
    update_panel_assignment,
    validate_panel_assignments,
)

router = APIRouter(prefix="/panels", tags=["Panel Allocation"])


def require_coordinator(user: User):
    if role_value(user) != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the FYP coordinator can manage panel allocations.",
        )


def domain_error(exc: PanelAllocationError):
    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


@router.get("/coordinator/assignments")
def list_panel_assignments(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    try:
        sync_existing_approved_own_proposals(db)
        state = get_panel_allocation_state(db)
        db.commit()
        return state
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.post("/coordinator/generate")
def generate_all_assignments(
    payload: PanelGenerateRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    try:
        return generate_panel_assignments(
            db,
            coordinator_user_id=current_user.id,
            random_seed=payload.random_seed if payload else None,
            mode=payload.mode if payload else "missing",
        )
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.put("/coordinator/assignments/{assignment_id}")
def override_panel_assignment(
    assignment_id: int,
    payload: PanelAssignmentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    assignment = (
        db.query(PanelAssignment)
        .filter(PanelAssignment.id == assignment_id)
        .first()
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="Panel assignment not found.")
    try:
        return update_panel_assignment(
            db,
            assignment,
            payload.panel_one_user_id,
            payload.panel_two_user_id,
        )
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.post("/coordinator/validate")
def validate_all_assignments(
    payload: PanelValidateRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    try:
        return validate_panel_assignments(
            db, current_user.id,
            updates=[item.model_dump(exclude_none=True) for item in payload.assignments] if payload else None,
        )
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.post("/coordinator/publish")
def publish_all_assignments(
    payload: PanelPublishRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    try:
        if payload and payload.expected_assignments is not None:
            lock_panel_assignments(db)
            current = {item.id: item for item in panel_assignment_views(db)}
            for expected in payload.expected_assignments:
                actual = current.get(expected.assignment_id)
                if actual is None or (
                    actual.panel_one_user_id, actual.panel_two_user_id
                ) != (expected.panel_one_user_id, expected.panel_two_user_id):
                    raise PanelAllocationError(
                        "Panel assignments changed since this preview. Refresh the page and review the latest panels."
                    )
        return publish_panel_assignments(
            db, current_user.id, assignment_ids=payload.assignment_ids if payload else None,
        )
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.patch("/coordinator/lecturers/{lecturer_user_id}")
def update_lecturer_panel_setting(
    lecturer_user_id: int,
    payload: PanelLecturerSettingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    lock_panel_assignments(db)
    lecturer = (
        db.query(User)
        .filter(
            User.id == lecturer_user_id,
            User.role == UserRole.lecturer,
            User.is_active.is_(True),
        )
        .first()
    )
    if not lecturer:
        raise HTTPException(status_code=404, detail="Lecturer not found.")
    setting = (
        db.query(PanelLecturerSetting)
        .filter(PanelLecturerSetting.lecturer_user_id == lecturer_user_id)
        .first()
    )
    if not setting:
        setting = PanelLecturerSetting(lecturer_user_id=lecturer_user_id)
        db.add(setting)
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(setting, field, value)
    try:
        assert_panel_configuration_valid(db, lecturer_user_ids={lecturer_user_id})
        state = get_panel_allocation_state(db)
        db.commit()
        return state
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.post("/coordinator/conflicts", status_code=status.HTTP_201_CREATED)
def create_panel_conflict(
    payload: PanelConflictCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    lock_panel_assignments(db)
    project = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.id == payload.project_allocation_id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .first()
    )
    lecturer = (
        db.query(User)
        .filter(
            User.id == payload.lecturer_user_id,
            User.role == UserRole.lecturer,
            User.is_active.is_(True),
        )
        .first()
    )
    if not project or not lecturer:
        raise HTTPException(
            status_code=404,
            detail="Project allocation or lecturer not found.",
        )
    if project.supervisor_user_id == lecturer.id:
        raise HTTPException(
            status_code=400,
            detail="The supervisor is already excluded from panel allocation.",
        )
    existing = (
        db.query(PanelConflict)
        .filter(
            PanelConflict.project_allocation_id == project.id,
            PanelConflict.lecturer_user_id == lecturer.id,
        )
        .first()
    )
    if existing:
        state = get_panel_allocation_state(db)
        db.commit()
        return state
    conflict = PanelConflict(
        project_allocation_id=project.id,
        lecturer_user_id=lecturer.id,
        reason=(payload.reason or "").strip() or None,
        created_by_user_id=current_user.id,
    )
    db.add(conflict)
    try:
        assert_panel_configuration_valid(db, project_allocation_ids={project.id})
        state = get_panel_allocation_state(db)
        db.commit()
        return state
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.delete("/coordinator/conflicts/{conflict_id}")
def delete_panel_conflict(
    conflict_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_coordinator(current_user)
    lock_panel_assignments(db)
    conflict = db.query(PanelConflict).filter(PanelConflict.id == conflict_id).first()
    if not conflict:
        raise HTTPException(status_code=404, detail="Panel conflict not found.")
    db.delete(conflict)
    db.flush()
    state = get_panel_allocation_state(db)
    db.commit()
    return state


@router.get("/student/project")
def get_student_project_information(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if role_value(current_user) != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access student project information.",
        )

    try:
        sync_existing_approved_own_proposals(db)
        state = get_panel_allocation_state(db, include_revisions=False)
        project = next(
            (
                item
                for item in state["assignments"]
                if item["student_user_id"] == current_user.id
            ),
            None,
        )
        if project and project["status"] != "published":
            project = {
                **project,
                "panel_one_user_id": None,
                "panel_two_user_id": None,
                "panel_one_name": None,
                "panel_two_name": None,
                "panel_reasons": [],
                "issues": [],
            }
        db.commit()
        return {"project": project}
    except PanelAllocationError as exc:
        db.rollback()
        domain_error(exc)


@router.get("/me")
def get_my_published_panels(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    state = get_panel_allocation_state(db, include_revisions=False)
    published = [
        item
        for item in state["assignments"]
        if item["status"] == "published"
    ]
    current_role = role_value(current_user)
    if current_role == "student":
        published = [
            item for item in published
            if item["student_user_id"] == current_user.id
        ]
    elif current_role == "lecturer":
        published = [
            item for item in published
            if current_user.id in {
                item["supervisor_user_id"],
                item["panel_one_user_id"],
                item["panel_two_user_id"],
            }
        ]
    elif current_role != "coordinator":
        raise HTTPException(status_code=403, detail="Panel assignments are unavailable.")
    return {"assignments": published}
