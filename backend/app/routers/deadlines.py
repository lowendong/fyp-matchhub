from collections import defaultdict
from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineEvent
from app.models.application import RANKING_ROUNDS, StudentFypRanking, StudentOwnProposal
from app.models.academic_submission import ACADEMIC_SUBMISSION_TYPES, AcademicProjectSubmission
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.deadline_event import (
    AcademicPeriodCreate, DeadlineEventCreate, DeadlineEventOut, DeadlineEventUpdate,
    PeriodMembershipUpdate, ReopenExpiredApplicationsOut,
)
from app.services import deadline_policy
from app.services.deadline_policy import (
    ACTIVITIES, REVIEW_SUBMISSIONS, SINGLE_WINDOW_ACTIVITIES, activity_state, aware, finalize_expired_applications,
    expired_application_reopening_metadata, reopen_expired_applications,
    lock_policy_registry, policy_key, policy_lookup_keys, ranking_locked, resolve_policy, single_window_policy,
    single_window_policy_is_superseded, user_scope, window_state,
)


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


def event_out(db, event, user=None, *, reopen_schedule_reason=None, project_phases=None):
    state = window_state(event)
    superseded = single_window_policy_is_superseded(db, event)
    locked = event.activity_id == "student_ranking" and ranking_locked(db, event.academic_period_id or 0, event.application_round)
    if locked:
        state.update(status="Closed", can_submit=False, reason="Allocation has started; rankings are locked.")
    result = {field: getattr(event, field) for field in (
        "id", "title", "deadline_date", "activity_id", "application_round", "project_phase", "academic_period_id", "opens_at", "closes_at",
        "created_by_user_id", "created_at", "updated_at",
    )}
    result.update({key: state[key] for key in ("status", "can_submit", "reason")})
    result["allocation_locked"] = locked
    result["superseded"] = superseded
    if not user:
        # The coordinator preview and mutation share eligibility. Students do
        # not receive counts of other students' expired applications.
        if reopen_schedule_reason is None:
            try:
                validate_policy_windows(db)
                reopen_schedule_reason = ""
            except HTTPException as exc:
                reopen_schedule_reason = f"Update the saved schedule before reopening applications. {exc.detail}"
        result.update(expired_application_reopening_metadata(
            db, event, schedule_reason=reopen_schedule_reason,
        ))
    if user:
        if event.activity_id == "student_ranking":
            submitted = db.query(StudentFypRanking.id).filter_by(student_id=user.id, application_round=event.application_round).first()
        elif event.activity_id == "student_own_title_submission":
            submitted = db.query(StudentOwnProposal.id).filter_by(student_id=user.id).first()
        elif project_phases:
            if len(project_phases) == 1:
                result["project_phase"] = project_phases[0]
            submitted = db.query(AcademicProjectSubmission.id).filter_by(
                submitted_by_user_id=user.id, submission_type=event.activity_id
            ).filter(AcademicProjectSubmission.project_phase.in_(project_phases)).first()
        else:
            submitted = None
        result["submission_status"] = ("Submitted" if submitted else "Not submitted") if event.activity_id not in {"general", "student_profile", *REVIEW_SUBMISSIONS} else None
    return result


def validate_policy_windows(db, candidate=None, replacing_id=None):
    """Validate effective schedules, including default policies and overrides."""
    rows = db.query(DeadlineEvent).filter(DeadlineEvent.id != (replacing_id or 0)).all()
    if candidate is not None:
        rows.append(candidate)
    by_key = {(row.activity_id, row.academic_period_id or 0, row.application_round): row for row in rows}
    scopes = {0, *(row.academic_period_id or 0 for row in rows)}
    for scope in scopes:
        def effective(activity, application_round):
            if activity in SINGLE_WINDOW_ACTIVITIES:
                return single_window_policy([row for row in rows if row.activity_id == activity], scope)
            return by_key.get((activity, scope, application_round)) or by_key.get((activity, 0, application_round))

        for application_round in RANKING_ROUNDS:
            for review_activity, submission_activity in REVIEW_SUBMISSIONS.items():
                review = effective(review_activity, application_round)
                submission = effective(submission_activity, application_round)
                if review and submission and review.opens_at and submission.closes_at and aware(review.opens_at) < aware(submission.closes_at):
                    raise HTTPException(status_code=409, detail=(
                        f"Round {application_round}: lecturer decisions must open at or after the corresponding student submission closes."
                    ))
            if application_round == 1:
                continue
            previous_round = application_round - 1
            previous_review = effective("lecturer_ranking_review", previous_round)
            ranking = effective("student_ranking", application_round)
            if ranking and ranking.opens_at and previous_review and previous_review.closes_at and aware(ranking.opens_at) < aware(previous_review.closes_at):
                raise HTTPException(status_code=409, detail=(
                    f"Pathway 1 Round {application_round} must open at or after its Round {previous_round} lecturer decision deadline."
                ))


def save_policy(db, event, payload):
    lock_policy_registry(db)
    # Preserve results earned at an elapsed cutoff before a coordinator extends
    # or replaces that deadline, including during the gap between sweeps.
    finalize_expired_applications(db)
    if payload.academic_period_id and not db.get(AcademicPeriod, payload.academic_period_id):
        raise HTTPException(status_code=404, detail="Academic period not found.")
    stored_round = payload.application_round
    if payload.activity_id in SINGLE_WINDOW_ACTIVITIES and event.id and event.activity_id == payload.activity_id:
        # Editing a legacy window retains its storage key and all earlier events.
        stored_round = event.application_round
    project_phase = payload.project_phase
    if payload.activity_id in ACADEMIC_SUBMISSION_TYPES and "project_phase" not in payload.model_fields_set:
        project_phase = event.project_phase
    key = None if payload.activity_id == "general" else policy_key(
        payload.activity_id, payload.academic_period_id or 0, stored_round, project_phase=project_phase,
    )
    if key:
        duplicate_query = db.query(DeadlineEvent).filter(DeadlineEvent.id != (event.id or 0))
        if payload.activity_id in SINGLE_WINDOW_ACTIVITIES and not event.id:
            duplicate_query = duplicate_query.filter_by(activity_id=payload.activity_id, academic_period_id=payload.academic_period_id)
        else:
            duplicate_query = duplicate_query.filter(DeadlineEvent.policy_key == key)
        duplicate = duplicate_query.first()
        if duplicate:
            if project_phase is not None:
                raise HTTPException(status_code=409, detail=f"This submission already has a deadline for Academic Project {project_phase} in that period. Edit the existing event.")
            raise HTTPException(status_code=409, detail="This activity already has a policy for that period. Edit the existing event.")
    values = payload.model_dump()
    values["application_round"] = stored_round
    values["project_phase"] = project_phase
    if "deadline_date" not in payload.model_fields_set:
        values.pop("deadline_date")
    for field, value in values.items():
        setattr(event, field, clean_title(value) if field == "title" else value)
    event.policy_key = key
    validate_policy_windows(db, event, event.id)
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
    finalize_expired_applications(db)
    db.commit()
    try:
        validate_policy_windows(db)
        schedule_reason = ""
    except HTTPException as exc:
        schedule_reason = f"Update the saved schedule before reopening applications. {exc.detail}"
    return [event_out(db, item, reopen_schedule_reason=schedule_reason)
            for item in db.query(DeadlineEvent).filter(DeadlineEvent.activity_id.in_(ACTIVITIES)).order_by(DeadlineEvent.id).all()]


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


@router.post("/coordinator/{deadline_id:int}/reopen-expired-applications", response_model=ReopenExpiredApplicationsOut)
def reopen_deadline_applications(
    deadline_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    lock_policy_registry(db)
    event = db.query(DeadlineEvent).filter(DeadlineEvent.id == deadline_id).populate_existing().first()
    if not event:
        raise HTTPException(status_code=404, detail="Deadline event not found.")
    validate_policy_windows(db)
    now = deadline_policy.utc_now()
    availability = expired_application_reopening_metadata(db, event, now)
    # A repeated request is harmless: an open window with no eligible rows
    # returns zero counts. Unsupported, incomplete or closed windows cannot
    # change applications even if a client bypasses the disabled UI action.
    if (
        event.activity_id not in REVIEW_SUBMISSIONS
        or single_window_policy_is_superseded(db, event)
        or not event.opens_at or not event.closes_at
        or aware(event.opens_at) >= aware(event.closes_at)
        or window_state(event, now)["status"] != "Open"
    ):
        raise HTTPException(status_code=409, detail=availability["reopen_reason"])
    reopened, skipped = reopen_expired_applications(db, event, current_user.id, now)
    db.commit()
    if reopened:
        message = f"{reopened} application{'s' if reopened != 1 else ''} reopened for lecturer review."
    elif skipped:
        message = "No applications were reopened because the students have already progressed or have an active application in the other pathway."
    else:
        message = "No automatically rejected applications match this deadline."
    if reopened and skipped:
        message += f" {skipped} application{'s were' if skipped != 1 else ' was'} skipped because the students have already progressed or have an active application in the other pathway."
    return {"reopened_count": reopened, "skipped_count": skipped, "message": message}


@router.delete("/coordinator/{deadline_id:int}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deadline_event(
    deadline_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    lock_policy_registry(db)
    finalize_expired_applications(db)
    deadline_event = db.get(DeadlineEvent, deadline_id)
    if not deadline_event:
        raise HTTPException(status_code=404, detail="Deadline event not found.")
    # Allow cleanup of legacy events even when another saved schedule is invalid.
    # Create/update still validate windows; deleting never removes applications.
    db.delete(deadline_event)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/student", response_model=list[DeadlineEventOut])
def list_student_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    finalize_expired_applications(db)
    db.commit()
    scope = user_scope(db, current_user.id)
    events = db.query(DeadlineEvent).filter(
        DeadlineEvent.activity_id.in_(ACTIVITIES),
        DeadlineEvent.academic_period_id.is_(None) | (DeadlineEvent.academic_period_id == scope)
    ).order_by(DeadlineEvent.id).all()
    overrides = {(event.activity_id, event.application_round) for event in events if event.academic_period_id == scope and scope and event.activity_id != "general"}
    single_ids = {policy.id for activity in SINGLE_WINDOW_ACTIVITIES
                  if (policy := resolve_policy(db, activity, current_user.id)) is not None}
    events_by_key = {event.policy_key: event for event in events if event.policy_key}
    effective_phases = defaultdict(list)
    for activity in ACADEMIC_SUBMISSION_TYPES:
        for phase in (1, 2):
            keys = policy_lookup_keys(activity, scope, project_phase=phase)
            event = next((events_by_key[key] for key in keys if key in events_by_key), None)
            if event:
                effective_phases[event.id].append(phase)
    results = []
    for event in events:
        if event.activity_id in ACADEMIC_SUBMISSION_TYPES:
            if event.id in effective_phases:
                results.append(event_out(db, event, current_user, project_phases=effective_phases[event.id]))
        elif (event.activity_id != "lecturer_title_submission"
              and (event.activity_id not in SINGLE_WINDOW_ACTIVITIES or event.id in single_ids)
              and not (event.academic_period_id is None and (event.activity_id, event.application_round) in overrides)):
            results.append(event_out(db, event, current_user))
    return results


@router.get("/policies/me")
def my_activity_policies(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    role = get_role_value(current_user)
    if role not in {"student", "lecturer"}:
        raise HTTPException(status_code=403, detail="Only student and lecturer accounts have submission policies.")
    finalize_expired_applications(db)
    db.commit()
    activities = ["lecturer_title_submission"] if role == "lecturer" else ["student_profile", "student_ranking", "student_own_title_submission", *ACADEMIC_SUBMISSION_TYPES]
    policies = {activity: activity_state(db, activity, current_user.id) for activity in activities}
    if role == "student":
        policies["academic_projects"] = {
            1: {activity: policies[activity] for activity in ACADEMIC_SUBMISSION_TYPES},
            2: {activity: activity_state(db, activity, current_user.id, project_phase=2) for activity in ACADEMIC_SUBMISSION_TYPES},
        }
        ranking_policy = policies["student_ranking"]
        ranking_policy["has_submission"] = db.query(StudentFypRanking.id).filter_by(
            student_id=current_user.id, application_round=ranking_policy["application_round"],
        ).first() is not None
    return policies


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
