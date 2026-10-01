from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineEvent
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.academic_submission import AcademicProjectSubmission
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.deadline_event import AcademicPeriodCreate, DeadlineEventCreate, DeadlineEventOut, DeadlineEventUpdate, PeriodMembershipUpdate
from app.services.deadline_policy import activity_state, lock_policy_registry, ranking_locked, user_scope, window_state


router = APIRouter(prefix="/deadlines", tags=["Deadlines"])


def get_role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def require_coordinator(user: User) -> None:
    if get_role_value(user) != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only FYP coordinator accounts can manage deadline events.",
        )


def require_student(user: User) -> None:
    if get_role_value(user) != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access student deadlines.",
        )


def clean_title(title: str) -> str:
    value = title.strip()
    if not value:
        raise HTTPException(status_code=400, detail="Please enter an event title.")
    return value


def event_out(db, event, user=None):
    state = window_state(event)
    locked = event.activity_id == "student_ranking" and ranking_locked(db, event.academic_period_id or 0)
    if locked:
        state.update(status="Closed", can_submit=False, reason="Allocation has started; rankings are locked.")
    if user and event.activity_id != "general":
        state = activity_state(db, event.activity_id, user.id)
    result = {field: getattr(event, field) for field in (
        "id", "title", "deadline_date", "activity_id", "academic_period_id", "opens_at", "closes_at",
        "created_by_user_id", "created_at", "updated_at",
    )}
    result.update({key: state[key] for key in ("status", "can_submit", "reason")})
    result["allocation_locked"] = state.get("allocation_locked", locked)
    if user:
        if event.activity_id == "student_ranking":
            submitted = db.query(StudentFypRanking.id).filter_by(student_id=user.id).first()
        elif event.activity_id == "student_own_title_submission":
            submitted = db.query(StudentOwnProposal.id).filter_by(student_id=user.id).first()
        elif event.activity_id in {"monitoring", "viva", "final_report"}:
            submitted = db.query(AcademicProjectSubmission.id).filter_by(
                submitted_by_user_id=user.id, submission_type=event.activity_id
            ).first()
        else:
            submitted = None
        result["submission_status"] = ("Submitted" if submitted else "Not submitted") if event.activity_id != "general" else None
    return result


def save_policy(db, event, payload):
    lock_policy_registry(db)
    if payload.academic_period_id and not db.get(AcademicPeriod, payload.academic_period_id):
        raise HTTPException(status_code=404, detail="Academic period not found.")
    key = None if payload.activity_id == "general" else f"{payload.activity_id}:{payload.academic_period_id or 0}"
    if key:
        duplicate = db.query(DeadlineEvent).filter(DeadlineEvent.policy_key == key, DeadlineEvent.id != (event.id or 0)).first()
        if duplicate:
            raise HTTPException(status_code=409, detail="This activity already has a policy for that period. Edit the existing event.")
    values = payload.model_dump()
    if "deadline_date" not in payload.model_fields_set:
        values.pop("deadline_date")
    for field, value in values.items():
        setattr(event, field, clean_title(value) if field == "title" else value)
    event.policy_key = key
    # Retire legacy settings on edit so an intentionally cleared calendar time
    # cannot be restored by the migration's fallback on the next restart.
    event.due_at = None
    event.late_policy = "strict"
    if event.closes_at and event.deadline_date is None:
        event.deadline_date = event.closes_at.astimezone(timezone(timedelta(hours=8))).date()
    db.add(event)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="A policy for this activity and period already exists.") from exc
    db.refresh(event)
    return event_out(db, event)


@router.get("/coordinator", response_model=list[DeadlineEventOut])
def list_coordinator_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    return [event_out(db, item) for item in db.query(DeadlineEvent).order_by(DeadlineEvent.id).all()]


@router.post("/coordinator", response_model=DeadlineEventOut, status_code=status.HTTP_201_CREATED)
def create_deadline_event(
    payload: DeadlineEventCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    return save_policy(db, DeadlineEvent(created_by_user_id=current_user.id), payload)


@router.put("/coordinator/{deadline_id:int}", response_model=DeadlineEventOut)
def update_deadline_event(
    deadline_id: int,
    payload: DeadlineEventUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    deadline_event = db.query(DeadlineEvent).filter(DeadlineEvent.id == deadline_id).first()
    if not deadline_event:
        raise HTTPException(status_code=404, detail="Deadline event not found.")

    return save_policy(db, deadline_event, payload)


@router.delete("/coordinator/{deadline_id:int}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deadline_event(
    deadline_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    lock_policy_registry(db)
    deadline_event = db.get(DeadlineEvent, deadline_id)
    if not deadline_event:
        raise HTTPException(status_code=404, detail="Deadline event not found.")
    db.delete(deadline_event)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/student", response_model=list[DeadlineEventOut])
def list_student_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    scope = user_scope(db, current_user.id)
    events = db.query(DeadlineEvent).filter(
        DeadlineEvent.academic_period_id.is_(None) | (DeadlineEvent.academic_period_id == scope)
    ).order_by(DeadlineEvent.id).all()
    overrides = {event.activity_id for event in events if event.academic_period_id == scope and scope and event.activity_id != "general"}
    return [event_out(db, event, current_user) for event in events
            if event.activity_id != "lecturer_title_submission"
            and not (event.academic_period_id is None and event.activity_id in overrides)]


@router.get("/policies/me")
def my_activity_policies(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    role = get_role_value(current_user)
    if role not in {"student", "lecturer"}:
        raise HTTPException(status_code=403, detail="Only student and lecturer accounts have submission policies.")
    activities = ["lecturer_title_submission"] if role == "lecturer" else ["student_ranking", "student_own_title_submission", "monitoring", "viva", "final_report"]
    return {activity: activity_state(db, activity, current_user.id) for activity in activities}


@router.get("/coordinator/periods")
def list_periods(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_coordinator(current_user)
    return [{"id": period.id, "semester": period.semester, "cohort": period.cohort,
             "ranking_locked": ranking_locked(db, period.id)} for period in db.query(AcademicPeriod).order_by(AcademicPeriod.id).all()]


@router.post("/coordinator/periods", status_code=201)
def create_period(payload: AcademicPeriodCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_coordinator(current_user)
    lock_policy_registry(db)
    period = AcademicPeriod(**payload.model_dump(), period_key=f"{payload.semester.casefold()}|{payload.cohort.casefold()}")
    db.add(period)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="This semester/cohort already exists.") from exc
    db.refresh(period)
    return {"id": period.id, "semester": period.semester, "cohort": period.cohort, "ranking_locked": False}


@router.get("/coordinator/period-memberships")
def list_memberships(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_coordinator(current_user)
    rows = db.query(User, AcademicPeriodMembership).outerjoin(AcademicPeriodMembership, AcademicPeriodMembership.user_id == User.id).filter(
        User.role.in_(["student", "lecturer"]), User.is_active.is_(True)
    ).order_by(User.first_name, User.id).all()
    return [{"user_id": user.id, "name": f"{user.first_name} {user.last_name}".strip(), "email": user.email,
             "role": get_role_value(user), "academic_period_id": membership.academic_period_id if membership else None}
            for user, membership in rows]


@router.put("/coordinator/period-memberships")
def assign_memberships(payload: PeriodMembershipUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_coordinator(current_user)
    lock_policy_registry(db)
    if payload.academic_period_id and not db.get(AcademicPeriod, payload.academic_period_id):
        raise HTTPException(status_code=404, detail="Academic period not found.")
    ids = set(payload.user_ids)
    users = db.query(User).filter(User.id.in_(ids), User.role.in_(["student", "lecturer"]), User.is_active.is_(True)).all()
    if len(users) != len(ids):
        raise HTTPException(status_code=400, detail="Select active student or lecturer accounts.")
    for user in users:
        membership = db.get(AcademicPeriodMembership, user.id)
        if get_role_value(user) == "student" and ranking_locked(db, user_scope(db, user.id)) and payload.academic_period_id != (membership.academic_period_id if membership else None):
            raise HTTPException(status_code=409, detail="This student's allocation period is locked. Membership cannot be moved during allocation.")
        if payload.academic_period_id:
            if membership:
                membership.academic_period_id = payload.academic_period_id
            else:
                db.add(AcademicPeriodMembership(user_id=user.id, academic_period_id=payload.academic_period_id))
        elif membership:
            db.delete(membership)
    db.commit()
    return {"updated_count": len(users)}
