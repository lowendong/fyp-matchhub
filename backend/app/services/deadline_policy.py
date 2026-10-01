"""Activity policy resolution shared by the API and submission mutations."""
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, update

from app.models.application import StudentFypRanking
from app.models.deadline_event import AcademicPeriodMembership, DeadlineEvent, DeadlineScopeState
from app.models.panel_assignment import StudentProjectAllocation

ACTIVITIES = {
    "lecturer_title_submission": "Supervisor Title Submission",
    "student_own_title_submission": "Student Own Title Submission",
    "student_ranking": "Student Ranking",
    "monitoring": "Monitoring Submission",
    "viva": "Viva Submission",
    "final_report": "Final Report Submission",
    "general": "General Calendar Event",
}


def utc_now():
    return datetime.now(timezone.utc)


def aware(value):
    return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value


def user_scope(db, user_id):
    membership = db.get(AcademicPeriodMembership, user_id)
    return membership.academic_period_id if membership else 0


def lock_policy_registry(db):
    # Serialize policy changes, submissions and allocation startup. UPDATE also
    # obtains a write lock on SQLite, which ignores FOR UPDATE.
    if db.get(DeadlineScopeState, 0) is None:
        db.add(DeadlineScopeState(scope_id=0, revision=0))
        db.flush()
    db.execute(update(DeadlineScopeState).where(DeadlineScopeState.scope_id == 0).values(
        revision=DeadlineScopeState.revision + 1
    ))


def resolve_policy(db, activity_id, user_id):
    scope = user_scope(db, user_id)
    keys = [f"{activity_id}:0"]
    if scope:
        keys.insert(0, f"{activity_id}:{scope}")
    rows = db.query(DeadlineEvent).filter(DeadlineEvent.policy_key.in_(keys)).populate_existing().all()
    by_key = {row.policy_key: row for row in rows}
    return next((by_key[key] for key in keys if key in by_key), None)


def window_state(event, now=None):
    now = now or utc_now()
    if not event:
        return {"status": "Open", "can_submit": True, "reason": "No activity deadline configured."}
    if event.activity_id == "general":
        overdue = (now >= aware(event.closes_at)) if event.closes_at else (
            bool(event.deadline_date and now.astimezone(timezone(timedelta(hours=8))).date() > event.deadline_date)
        )
        return {"status": "Informational", "can_submit": True,
                "reason": "Overdue; authorized work can continue." if overdue else "Calendar information only."}
    if event.opens_at and now < aware(event.opens_at):
        return {"status": "Not open yet", "can_submit": False, "reason": "The opening time has not been reached."}
    if event.closes_at and now >= aware(event.closes_at):
        return {"status": "Closed", "can_submit": False, "reason": "The closing time has been reached."}
    return {"status": "Open", "can_submit": True, "reason": "Submissions are open."}


def ranking_locked(db, scope):
    state = db.query(DeadlineScopeState).filter_by(scope_id=scope).populate_existing().first()
    if not state or not state.ranking_locked_at:
        return False
    # The removed coordinator button left the same marker as a real decision.
    # A marker alone must no longer override the saved deadline window.
    reviewed = db.query(StudentFypRanking.id).outerjoin(
        AcademicPeriodMembership, AcademicPeriodMembership.user_id == StudentFypRanking.student_id
    ).filter(
        func.coalesce(AcademicPeriodMembership.academic_period_id, 0) == scope,
        or_(StudentFypRanking.review_status != "Pending", StudentFypRanking.reviewed_at.is_not(None)),
    ).first()
    if reviewed:
        return True
    allocated = db.query(StudentProjectAllocation.id).outerjoin(
        AcademicPeriodMembership, AcademicPeriodMembership.user_id == StudentProjectAllocation.student_user_id
    ).filter(
        func.coalesce(AcademicPeriodMembership.academic_period_id, 0) == scope,
        StudentProjectAllocation.source_type == "ranked_title",
    ).first()
    return bool(allocated)


def activity_state(db, activity_id, user_id, now=None):
    event = resolve_policy(db, activity_id, user_id)
    result = {
        "activity_id": activity_id, "deadline_id": event.id if event else None,
        "academic_period_id": user_scope(db, user_id) or None,
        "opens_at": aware(event.opens_at) if event else None,
        "closes_at": aware(event.closes_at) if event else None,
        "timezone": "Asia/Kuala_Lumpur (UTC+08:00)", "allocation_locked": False,
        **window_state(event, now),
    }
    if activity_id == "student_ranking":
        allocated = db.query(StudentProjectAllocation.id).filter_by(student_user_id=user_id, is_active=True).first()
        if ranking_locked(db, user_scope(db, user_id)) or allocated:
            result.update(status="Closed", can_submit=False, allocation_locked=True,
                          reason="Allocation has started. Ranking submission, replacement and withdrawal are locked.")
    return result


def enforce_activity(db, activity_id, user_id):
    lock_policy_registry(db)
    state = activity_state(db, activity_id, user_id)
    if not state["can_submit"]:
        raise HTTPException(status_code=409, detail=f"{ACTIVITIES[activity_id]}: {state['status']}. {state['reason']}")
    return state


def lock_rankings_after_decision(db, scope):
    # Caller owns the policy lock and commits only on successful action.
    state = db.get(DeadlineScopeState, scope)
    if state is None:
        state = DeadlineScopeState(scope_id=scope, revision=0)
        db.add(state)
    if not state.ranking_locked_at:
        state.ranking_locked_at = utc_now()
    db.flush()
