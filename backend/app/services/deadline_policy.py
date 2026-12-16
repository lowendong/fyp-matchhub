"""Activity policy resolution shared by the API and submission mutations."""
from datetime import datetime, timedelta, timezone
import re

from fastapi import HTTPException
from sqlalchemy import func, or_, update
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.models.academic_submission import ACADEMIC_SUBMISSION_TYPES
from app.models.application import INACTIVE_OWN_PROPOSAL_STATUSES, StudentFypRanking, StudentOwnProposal
from app.models.deadline_event import (
    AcademicPeriodMembership, DeadlineApplicationReopening, DeadlineEvent, DeadlineScopeState,
)
from app.models.fyp_title import FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.services.application_messages import (
    ASSIGNED_ELSEWHERE_REASON, CONFIRMED_ALLOCATION_REASON, EXPIRED_DECISION_REASON,
    decision_message, decision_reason_variants,
)

ACTIVITIES = {
    "lecturer_title_submission": "Supervisor Title Submission",
    "student_own_title_submission": "Student Own Title Submission",
    "student_ranking": "Student Ranking",
    "lecturer_ranking_review": "Lecturer Decision for Pathway 1",
    "monitoring": "Monitoring Submission",
    "viva": "Viva Submission",
    "final_report": "Final Report Submission",
    "general": "General Calendar Event",
}

SUBMISSION_ACTIVITIES = {"student_ranking", "student_own_title_submission"}
REVIEW_ACTIVITIES = {"lecturer_ranking_review"}
ROUND_ACTIVITIES = {"student_ranking", "lecturer_ranking_review"}
SINGLE_WINDOW_ACTIVITIES = {"student_own_title_submission"}
REVIEW_SUBMISSIONS = {
    "lecturer_ranking_review": "student_ranking",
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
    # Initialize atomically: two first requests may both observe a missing guard.
    # A plain SELECT followed by INSERT lets one fail before obtaining the lock.
    dialect = db.get_bind().dialect.name
    if dialect == "sqlite":
        db.execute(sqlite_insert(DeadlineScopeState).values(scope_id=0, revision=0)
                   .on_conflict_do_nothing(index_elements=["scope_id"]))
    elif dialect in {"mysql", "mariadb"}:
        db.execute(mysql_insert(DeadlineScopeState).values(scope_id=0, revision=0)
                   .on_duplicate_key_update(scope_id=0))
    elif db.get(DeadlineScopeState, 0) is None:
        db.add(DeadlineScopeState(scope_id=0, revision=0))
        db.flush()
    db.execute(update(DeadlineScopeState).where(DeadlineScopeState.scope_id == 0).values(
        revision=DeadlineScopeState.revision + 1
    ))


def policy_key(activity_id, scope, application_round=1, *, project_phase=None):
    key = f"{activity_id}:{scope}"
    if project_phase is not None:
        return f"{key}:project-{project_phase}"
    return key + (f":{application_round}" if application_round != 1 else "")


def policy_lookup_keys(activity_id, scope, application_round=1, *, project_phase=1):
    scopes = (scope, 0) if scope else (0,)
    phases = (project_phase, None) if activity_id in ACADEMIC_SUBMISSION_TYPES else (None,)
    return [policy_key(activity_id, scope_id, application_round, project_phase=phase)
            for scope_id in scopes for phase in phases]


def resolve_policy(db, activity_id, user_id, application_round=1, *, project_phase=1):
    if activity_id not in ACTIVITIES:
        return None
    scope = user_scope(db, user_id)
    if activity_id in SINGLE_WINDOW_ACTIVITIES:
        # Keep legacy deadlines intact. The most recently opening window in the
        # student's scope is the single Pathway 2 policy, regardless of its old round.
        rows = db.query(DeadlineEvent).filter(
            DeadlineEvent.activity_id == activity_id,
            or_(DeadlineEvent.academic_period_id.is_(None), DeadlineEvent.academic_period_id == scope),
        ).populate_existing().all()
        return single_window_policy(rows, scope)
    keys = policy_lookup_keys(activity_id, scope, application_round, project_phase=project_phase)
    rows = db.query(DeadlineEvent).filter(DeadlineEvent.policy_key.in_(keys)).populate_existing().all()
    by_key = {row.policy_key: row for row in rows}
    return next((by_key[key] for key in keys if key in by_key), None)


def single_window_policy(rows, scope=0):
    scoped = [row for row in rows if (row.academic_period_id or 0) == scope]
    candidates = scoped or [row for row in rows if not row.academic_period_id]
    return max(candidates, key=lambda row: (
        aware(row.opens_at) or datetime.min.replace(tzinfo=timezone.utc), row.id or 0,
    ), default=None)


def single_window_policy_is_superseded(db, event):
    if event.activity_id not in SINGLE_WINDOW_ACTIVITIES:
        return False
    current = single_window_policy(
        db.query(DeadlineEvent).filter_by(
            activity_id=event.activity_id, academic_period_id=event.academic_period_id,
        ).populate_existing().all(), event.academic_period_id or 0,
    )
    return bool(current and current.id != event.id)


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


def ranking_locked(db, scope, application_round=1):
    state = db.query(DeadlineScopeState).filter_by(scope_id=scope).populate_existing().first()
    if not state or not state.ranking_locked_at:
        return False
    # The removed coordinator button left the same marker as a real decision.
    # A marker alone must no longer override the saved deadline window.
    reviewed = db.query(StudentFypRanking.id).outerjoin(
        AcademicPeriodMembership, AcademicPeriodMembership.user_id == StudentFypRanking.student_id
    ).filter(
        func.coalesce(AcademicPeriodMembership.academic_period_id, 0) == scope,
        StudentFypRanking.application_round == application_round,
        or_(StudentFypRanking.review_status != "Pending", StudentFypRanking.reviewed_at.is_not(None)),
    ).first()
    if reviewed:
        return True
    if application_round != 1:
        # Legacy allocation records have no round field. Their round-one marker
        # must not prevent unsuccessful students applying in round two.
        return False
    allocated = db.query(StudentProjectAllocation.id).outerjoin(
        AcademicPeriodMembership, AcademicPeriodMembership.user_id == StudentProjectAllocation.student_user_id
    ).filter(
        func.coalesce(AcademicPeriodMembership.academic_period_id, 0) == scope,
        StudentProjectAllocation.source_type == "ranked_title",
    ).first()
    return bool(allocated)


def has_assigned_title(db, user_id):
    return bool(
        db.query(StudentProjectAllocation.id).filter_by(student_user_id=user_id, is_active=True).first()
        or db.query(StudentOwnProposal.id).filter_by(student_id=user_id, status="Approved").first()
        or db.query(StudentFypRanking.id).filter_by(student_id=user_id, review_status="Approved").first()
    )


def current_application_round(db, user_id, now=None):
    """Round two exists only after an explicitly configured application opens."""
    now = aware(now or utc_now())
    # A successful student's result remains associated with its original round.
    for model, status_field in ((StudentFypRanking, "review_status"), (StudentOwnProposal, "status")):
        approved = db.query(model).filter(model.student_id == user_id, getattr(model, status_field) == "Approved").first()
        if approved:
            return approved.application_round
    allocation = db.query(StudentProjectAllocation).filter_by(student_user_id=user_id, is_active=True).first()
    if allocation:
        if allocation.own_proposal_id:
            proposal = db.get(StudentOwnProposal, allocation.own_proposal_id)
            return proposal.application_round if proposal else 1
        ranking = db.query(StudentFypRanking).filter_by(student_id=user_id, fyp_title_id=allocation.fyp_title_id).order_by(
            StudentFypRanking.application_round.desc()).first()
        return ranking.application_round if ranking else 1
    if db.query(StudentFypRanking.id).filter_by(student_id=user_id, application_round=2).first():
        # Removing or rescheduling a policy must never make saved round-two
        # records disappear or make a student overwrite round-one history.
        return 2
    event = resolve_policy(db, "student_ranking", user_id, 2)
    if event and event.opens_at and now >= aware(event.opens_at):
        return 2
    return 1


def round_two_eligibility(db, user_id, now=None):
    now = aware(now or utc_now())
    if has_assigned_title(db, user_id):
        return {"eligible": False, "reason": "You already have an approved title and cannot join round two."}
    event = resolve_policy(db, "lecturer_ranking_review", user_id, 1)
    if not event or not event.closes_at:
        return {"eligible": False, "reason": "Round 2 is unavailable. Contact your coordinator."}
    if now < aware(event.closes_at):
        return {"eligible": False, "reason": "Round 2 opens after the Round 1 review deadline."}
    return {"eligible": True, "reason": "You have no approved title and may apply in round two when submissions open."}


def activity_state(db, activity_id, user_id, now=None, application_round=None, *, project_phase=1):
    now = aware(now or utc_now())
    if activity_id in SINGLE_WINDOW_ACTIVITIES:
        application_round = 1
    elif application_round is None:
        application_round = current_application_round(db, user_id, now) if activity_id in ROUND_ACTIVITIES else 1
    event = resolve_policy(db, activity_id, user_id, application_round, project_phase=project_phase)
    result = {
        "activity_id": activity_id, "deadline_id": event.id if event else None,
        "application_round": application_round,
        "academic_period_id": user_scope(db, user_id) or None,
        "opens_at": aware(event.opens_at) if event else None,
        "closes_at": aware(event.closes_at) if event else None,
        "timezone": "Asia/Kuala_Lumpur (UTC+08:00)", "allocation_locked": False,
        **window_state(event, now),
    }
    if activity_id in ACADEMIC_SUBMISSION_TYPES:
        result["project_phase"] = project_phase
    if activity_id in ROUND_ACTIVITIES and application_round == 2 and not event:
        result.update(status="Not configured", can_submit=False, reason="Round 2 has not been scheduled.")
    if activity_id in SUBMISSION_ACTIVITIES:
        if has_assigned_title(db, user_id):
            result.update(status="Closed", can_submit=False, allocation_locked=True,
                          reason="You already have an approved title. Further applications are not allowed.")
            return result
        if activity_id == "student_ranking" and application_round != current_application_round(db, user_id, now):
            result.update(status="Closed", can_submit=False, eligibility_locked=True, reason="Please use the current application round.")
        if activity_id == "student_ranking" and application_round == 2:
            eligibility = round_two_eligibility(db, user_id, now)
            if not eligibility["eligible"]:
                result.update(status="Closed", can_submit=False, eligibility_locked=True, reason=eligibility["reason"])
        if activity_id == "student_own_title_submission" and db.query(StudentFypRanking.id).filter(
            StudentFypRanking.student_id == user_id, StudentFypRanking.review_status == "Pending",
        ).first():
            result.update(status="Closed", can_submit=False, eligibility_locked=True,
                          reason="You have an active pathway 1 application.")
        if activity_id == "student_ranking" and db.query(StudentOwnProposal.id).filter(
            StudentOwnProposal.student_id == user_id, StudentOwnProposal.status.notin_(INACTIVE_OWN_PROPOSAL_STATUSES),
        ).first():
            result.update(status="Closed", can_submit=False, eligibility_locked=True,
                          reason="You have an active pathway 2 application.")
    if activity_id == "student_ranking":
        if ranking_locked(db, user_scope(db, user_id), application_round):
            result.update(status="Closed", can_submit=False, allocation_locked=True,
                          reason="Ranking is locked. Lecturer review has started.")
    return result


def enforce_activity(db, activity_id, user_id, application_round=None, *, project_phase=1):
    lock_policy_registry(db)
    state = activity_state(db, activity_id, user_id, application_round=application_round, project_phase=project_phase)
    if not state["can_submit"]:
        raise HTTPException(status_code=409, detail=f"{ACTIVITIES[activity_id]}: {state['status']}. {state['reason']}")
    return state


def enforce_review_activity(db, activity_id, student_id, application_round):
    if activity_id not in REVIEW_ACTIVITIES:
        raise ValueError("Expected a lecturer application decision activity.")
    return enforce_activity(db, activity_id, student_id, application_round=application_round)


def confirmed_application_for_allocation(allocation, rankings, proposals):
    """Find an existing source application without guessing its ranking round."""
    if allocation.source_type == "own_proposal":
        candidates = [row for row in proposals if row.id == allocation.own_proposal_id
                      and row.lecturer_user_id == allocation.supervisor_user_id]
    elif allocation.source_type == "ranked_title":
        candidates = [row for row in rankings if row.fyp_title_id == allocation.fyp_title_id]
        if allocation.selected_rank is not None:
            candidates = [row for row in candidates if row.rank_position == allocation.selected_rank]
        rounds = set(re.findall(r"\bRound\s+(\d+)\b", allocation.source_reference or "", re.IGNORECASE))
        if rounds:
            if len(rounds) != 1 or not rounds.issubset({"1", "2"}):
                return None
            application_round = int(next(iter(rounds)))
            candidates = [row for row in candidates if row.application_round == application_round]
    else:
        return None
    # An old confirmed assignment cannot approve a later application to the
    # same title. Legacy references without a round require one unique match.
    if len(candidates) != 1:
        return None
    source = candidates[0]
    if source.submitted_at and allocation.allocated_at and aware(source.submitted_at) > aware(allocation.allocated_at):
        return None
    return source


def reconcile_confirmed_application_results(db, student_ids=None):
    """Align unfinished/automatic results with an existing active allocation.

    This never creates or cancels an allocation or overwrites a manual decision.
    It owns the shared policy lock; the caller commits, including on read routes
    that already persist automatic deadline decisions.
    """
    if student_ids is not None:
        student_ids = set(student_ids)
        if not student_ids:
            return 0
    lock_policy_registry(db)
    query = db.query(StudentProjectAllocation).filter(StudentProjectAllocation.is_active.is_(True))
    if student_ids is not None:
        query = query.filter(StudentProjectAllocation.student_user_id.in_(student_ids))
    changed = 0
    ranking_scopes = set()
    for allocation in query.populate_existing().all():
        rankings = db.query(StudentFypRanking).filter_by(student_id=allocation.student_user_id).populate_existing().all()
        proposals = db.query(StudentOwnProposal).filter_by(student_id=allocation.student_user_id).populate_existing().all()
        winner = confirmed_application_for_allocation(allocation, rankings, proposals)
        for row in [*rankings, *proposals]:
            proposal = isinstance(row, StudentOwnProposal)
            status_field = "status" if proposal else "review_status"
            saved_status = getattr(row, status_field)
            pending_statuses = ("Submitted", "Pending", "Under Review", "Revision Requested") if proposal else ("Pending",)
            if saved_status not in pending_statuses and not (
                saved_status == "Rejected" and decision_message(row.decision_reason) == EXPIRED_DECISION_REASON
            ):
                continue
            is_winner = row is winner
            if not is_winner and winner is None and (
                (not proposal and allocation.source_type == "ranked_title" and row.fyp_title_id == allocation.fyp_title_id)
                or (proposal and allocation.source_type == "own_proposal" and row.id == allocation.own_proposal_id)
            ):
                # Preserve a possible source application when its identity is
                # ambiguous or inconsistent; a coordinator must resolve it.
                continue
            reason = CONFIRMED_ALLOCATION_REASON if is_winner else ASSIGNED_ELSEWHERE_REASON
            setattr(row, status_field, "Approved" if is_winner else "Rejected")
            reviewed_at = aware(allocation.allocated_at) or utc_now()
            if row.submitted_at and aware(row.submitted_at) > reviewed_at:
                reviewed_at = aware(row.submitted_at)
            row.reviewed_at = reviewed_at
            row.decision_reason = reason
            if proposal and decision_message(row.lecturer_response) == EXPIRED_DECISION_REASON:
                row.lecturer_response = reason
            if not proposal:
                ranking_scopes.add(user_scope(db, row.student_id))
            changed += 1
    for scope in ranking_scopes:
        lock_rankings_after_decision(db, scope)
    db.flush()
    return changed


def finalize_expired_applications(db, now=None):
    """Reject unanswered Pathway 1 applications at their student's effective cutoff.

    The caller commits. Sharing the policy registry lock with lecturer decisions
    prevents a deadline sweep and an approval from changing the same application.
    """
    now = aware(now or utc_now())
    reconcile_confirmed_application_results(db)
    expired = db.query(DeadlineEvent.id).filter(
        DeadlineEvent.activity_id.in_(REVIEW_ACTIVITIES), DeadlineEvent.closes_at <= now
    ).first()
    if not expired:
        return 0
    lock_policy_registry(db)
    changed = 0
    rows = db.query(StudentFypRanking).filter_by(review_status="Pending").populate_existing().all()
    for row in rows:
        if has_assigned_title(db, row.student_id):
            # Confirmed assignments and approvals outrank deadline expiry.
            continue
        event = resolve_policy(db, "lecturer_ranking_review", row.student_id, row.application_round)
        if not event or not event.closes_at or now < aware(event.closes_at):
            continue
        row.review_status = "Rejected"
        row.reviewed_at = aware(event.closes_at)
        row.decision_reason = EXPIRED_DECISION_REASON
        lock_rankings_after_decision(db, user_scope(db, row.student_id))
        changed += 1
    db.flush()
    return changed


def expired_application_reopening_plan(db, event, now=None):
    """Resolve matching expiry decisions and eligibility using saved records.

    The same plan drives coordinator counts and the mutation. The mutation's
    caller holds the policy registry lock, so approvals, new applications and
    deadline changes cannot invalidate the eligibility check before commit.
    """
    if event.activity_id not in REVIEW_ACTIVITIES:
        return [], []
    now = aware(now or utc_now())
    query = db.query(StudentFypRanking).filter(
        StudentFypRanking.review_status == "Rejected",
        StudentFypRanking.decision_reason.in_(decision_reason_variants(EXPIRED_DECISION_REASON)),
        StudentFypRanking.application_round == event.application_round,
        StudentFypRanking.fyp_title.has(status=FypTitleStatus.approved),
    )
    candidates = query.populate_existing().all()
    matching, eligible = [], []
    eligibility_by_student = {}
    for row in candidates:
        policy = resolve_policy(db, event.activity_id, row.student_id, row.application_round)
        if not policy or policy.id != event.id:
            continue
        matching.append(row)
        if row.student_id not in eligibility_by_student:
            allowed = not has_assigned_title(db, row.student_id)
            # A later saved round remains history even after its policy changes.
            later_round = db.query(StudentFypRanking.id).filter(
                StudentFypRanking.student_id == row.student_id,
                StudentFypRanking.application_round > event.application_round,
            ).first()
            other_pathway = db.query(StudentOwnProposal.id).filter(
                StudentOwnProposal.student_id == row.student_id,
                StudentOwnProposal.status.notin_(INACTIVE_OWN_PROPOSAL_STATUSES),
            ).first()
            allowed = (allowed and not later_round and not other_pathway
                       and current_application_round(db, row.student_id, now) == event.application_round)
            eligibility_by_student[row.student_id] = allowed
        if eligibility_by_student[row.student_id]:
            eligible.append(row)
    return matching, eligible


def expired_application_reopening_metadata(db, event, now=None, *, schedule_reason=""):
    now = aware(now or utc_now())
    matching, eligible = expired_application_reopening_plan(db, event, now)
    reason = ""
    if event.activity_id not in REVIEW_ACTIVITIES:
        reason = "Only lecturer decision deadlines can reopen expired applications."
    elif not event.opens_at or not event.closes_at or aware(event.opens_at) >= aware(event.closes_at):
        reason = "Save valid opening and closing times before reopening applications."
    elif schedule_reason:
        reason = schedule_reason
    elif window_state(event, now)["status"] != "Open":
        reason = "Extend the deadline and save an open lecturer decision window before reopening applications."
    elif not matching:
        reason = "No automatically rejected applications match this deadline."
    elif not eligible:
        reason = "These students already have an assigned title, a later ranking round, or an active application in the other pathway."
    return {
        "expired_applications_count": len(matching),
        "reopenable_applications_count": len(eligible),
        "can_reopen_expired_applications": not reason and bool(eligible),
        "reopen_reason": reason,
    }


def reopen_expired_applications(db, event, coordinator_id, now=None):
    """Restore eligible expiry decisions; caller validates the window and commits."""
    now = aware(now or utc_now())
    matching, eligible = expired_application_reopening_plan(db, event, now)
    for row in eligible:
        db.add(DeadlineApplicationReopening(
            deadline_event_id=event.id, deadline_title=event.title, activity_id=event.activity_id,
            application_id=row.id, application_round=row.application_round, student_user_id=row.student_id,
            reopened_by_user_id=coordinator_id, reopened_at=now,
            previous_reviewed_at=aware(row.reviewed_at), previous_decision_reason=row.decision_reason,
            new_closes_at=aware(event.closes_at),
        ))
        row.review_status = "Pending"
        row.reviewed_at = None
        row.decision_reason = None
    # Do not clear the shared ranking lock marker. ranking_locked considers the
    # remaining saved decisions and allocations, preserving real lecturer work.
    db.flush()
    return len(eligible), len(matching) - len(eligible)


def lock_rankings_after_decision(db, scope, application_round=1):
    # Caller owns the policy lock and commits only on successful action.
    state = db.get(DeadlineScopeState, scope)
    if state is None:
        state = DeadlineScopeState(scope_id=scope, revision=0)
        db.add(state)
    if not state.ranking_locked_at:
        state.ranking_locked_at = utc_now()
    db.flush()
