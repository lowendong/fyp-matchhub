"""Activity policy resolution shared by the API and submission mutations."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import re

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, update
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.models.academic_submission import ACADEMIC_SUBMISSION_TYPES
from app.models.application import INACTIVE_OWN_PROPOSAL_STATUSES, RANKING_ROUNDS, StudentFypRanking, StudentOwnProposal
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
    "student_profile": "Student Profile",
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
UNFINISHED_RANKING_STATUSES = ("Pending",)
UNFINISHED_PROPOSAL_STATUSES = ("Submitted", "Pending", "Under Review", "Revision Requested")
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


def scopes_by_student(db, student_ids):
    """Bulk version of user_scope. A missing student uses the default scope 0."""
    return dict(
        db.query(AcademicPeriodMembership.user_id, AcademicPeriodMembership.academic_period_id)
        .filter(AcademicPeriodMembership.user_id.in_(student_ids)).tuples().all()
    )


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
        # The legacy allocation marker applies to round one only.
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
    """Use the latest started ranking round while preserving saved applications."""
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
    latest_saved_round = db.query(func.max(StudentFypRanking.application_round)).filter(
        StudentFypRanking.student_id == user_id,
        StudentFypRanking.application_round.in_(RANKING_ROUNDS),
    ).scalar() or 1
    for application_round in reversed(RANKING_ROUNDS[1:]):
        if application_round <= latest_saved_round:
            break
        event = resolve_policy(db, "student_ranking", user_id, application_round)
        if event and event.opens_at and now >= aware(event.opens_at):
            return application_round
    return latest_saved_round


def current_application_rounds(db, student_ids, now=None):
    """Bulk version of current_application_round."""
    now = aware(now or utc_now())
    student_ids = set(student_ids)
    if not student_ids:
        return {}
    assigned_students = students_with_assigned_title(db, student_ids)
    rounds = {student_id: current_application_round(db, student_id, now) for student_id in assigned_students}
    latest_saved_rounds = dict(
        db.query(StudentFypRanking.student_id, func.max(StudentFypRanking.application_round)).filter(
            StudentFypRanking.student_id.in_(student_ids),
            StudentFypRanking.application_round.in_(RANKING_ROUNDS),
        ).group_by(StudentFypRanking.student_id).tuples().all()
    )
    scopes = scopes_by_student(db, student_ids)
    started = {}
    for student_id in student_ids - assigned_students:
        latest_saved_round = latest_saved_rounds.get(student_id) or 1
        rounds[student_id] = latest_saved_round
        for application_round in reversed(RANKING_ROUNDS[1:]):
            if application_round <= latest_saved_round:
                break
            # Students in the same academic period and round share one opening time.
            key = (scopes.get(student_id, 0), application_round)
            if key not in started:
                event = resolve_policy(db, "student_ranking", student_id, application_round)
                started[key] = bool(event and event.opens_at and now >= aware(event.opens_at))
            if started[key]:
                rounds[student_id] = application_round
                break
    return rounds


def previous_review_block_reason(db, user_id, application_round, now):
    previous_round = application_round - 1
    event = resolve_policy(db, "lecturer_ranking_review", user_id, previous_round)
    if not event or not event.closes_at:
        return f"Round {application_round} requires a Round {previous_round} review deadline."
    if now < aware(event.closes_at):
        return f"Round {application_round} opens after the Round {previous_round} review deadline."
    return None


def review_schedule_block(db, review_event, student_id, application_round, now):
    """Explain why lecturer decisions cannot start yet, or return None.

    The first decision locks ranking for the whole academic period, so other
    students must have had their full ranking window before it is allowed.
    """
    if not review_event:
        return "Not configured", f"The coordinator must set the Round {application_round} review deadline first."
    ranking_event = resolve_policy(db, "student_ranking", student_id, application_round)
    if not ranking_event or not ranking_event.closes_at:
        return "Not configured", f"The coordinator must set the Round {application_round} student ranking deadline first."
    if now < aware(ranking_event.closes_at):
        return "Not open yet", f"Decisions start after Round {application_round} student ranking closes."
    return None


def activity_state(db, activity_id, user_id, now=None, application_round=None, *, project_phase=1):
    now = aware(now or utc_now())
    if activity_id not in ROUND_ACTIVITIES:
        application_round = 1
    elif application_round is None:
        application_round = current_application_round(db, user_id, now)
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
    if activity_id in ROUND_ACTIVITIES and application_round > 1 and not event:
        result.update(status="Not configured", can_submit=False, reason=f"Round {application_round} has not been scheduled.")
    if activity_id in REVIEW_ACTIVITIES and (result["can_submit"] or not event):
        block = review_schedule_block(db, event, user_id, application_round, now)
        if block:
            result.update(status=block[0], can_submit=False, reason=block[1])
    if activity_id in SUBMISSION_ACTIVITIES:
        if has_assigned_title(db, user_id):
            result.update(status="Closed", can_submit=False, allocation_locked=True,
                          reason="You already have an approved title. Further applications are not allowed.")
            return result
        if activity_id == "student_ranking" and application_round != current_application_round(db, user_id, now):
            result.update(status="Closed", can_submit=False, eligibility_locked=True, reason="Please use the current application round.")
        if activity_id == "student_ranking" and application_round > 1 and event:
            block_reason = previous_review_block_reason(db, user_id, application_round, now)
            if block_reason:
                result.update(status="Closed", can_submit=False, eligibility_locked=True, reason=block_reason)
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


def require_open_activity(db, activity_id, user_id, application_round=None, *, project_phase=1):
    """Reject a closed window without taking the shared policy lock.

    Use this alone when the request may be slow, such as AI document extraction,
    and changes nothing that other students' applications depend on.
    """
    state = activity_state(db, activity_id, user_id, application_round=application_round, project_phase=project_phase)
    if not state["can_submit"]:
        raise HTTPException(status_code=409, detail=f"{ACTIVITIES[activity_id]}: {state['status']}. {state['reason']}")
    return state


def enforce_activity(db, activity_id, user_id, application_round=None, *, project_phase=1):
    lock_policy_registry(db)
    return require_open_activity(db, activity_id, user_id, application_round, project_phase=project_phase)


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
            if len(rounds) != 1 or not rounds.issubset(str(number) for number in RANKING_ROUNDS):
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


def students_with_unfinished_applications(db):
    """Select students whose saved results may still need aligning with an allocation."""
    expired = decision_reason_variants(EXPIRED_DECISION_REASON)
    return [
        db.query(model.student_id).filter(or_(
            status.in_(unfinished),
            and_(status == "Rejected", model.decision_reason.in_(expired)),
        )).scalar_subquery()
        for model, status, unfinished in (
            (StudentFypRanking, StudentFypRanking.review_status, UNFINISHED_RANKING_STATUSES),
            (StudentOwnProposal, StudentOwnProposal.status, UNFINISHED_PROPOSAL_STATUSES),
        )
    ]


def rows_by_student(db, model, student_ids):
    grouped = defaultdict(list)
    for row in db.query(model).filter(model.student_id.in_(student_ids)).populate_existing().all():
        grouped[row.student_id].append(row)
    return grouped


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
    # Most confirmed students have nothing left to align, so only load the others.
    query = query.filter(or_(*(
        StudentProjectAllocation.student_user_id.in_(students)
        for students in students_with_unfinished_applications(db)
    )))
    allocations = query.populate_existing().all()
    if not allocations:
        return 0
    allocated_students = {allocation.student_user_id for allocation in allocations}
    rankings_by_student = rows_by_student(db, StudentFypRanking, allocated_students)
    proposals_by_student = rows_by_student(db, StudentOwnProposal, allocated_students)
    changed = 0
    ranking_scopes = set()
    for allocation in allocations:
        rankings = rankings_by_student[allocation.student_user_id]
        proposals = proposals_by_student[allocation.student_user_id]
        winner = confirmed_application_for_allocation(allocation, rankings, proposals)
        for row in [*rankings, *proposals]:
            proposal = isinstance(row, StudentOwnProposal)
            status_field = "status" if proposal else "review_status"
            saved_status = getattr(row, status_field)
            pending_statuses = UNFINISHED_PROPOSAL_STATUSES if proposal else UNFINISHED_RANKING_STATUSES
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


def students_with_assigned_title(db, student_ids):
    """Bulk version of has_assigned_title."""
    return {
        student_id
        for column, condition in (
            (StudentProjectAllocation.student_user_id, StudentProjectAllocation.is_active.is_(True)),
            (StudentOwnProposal.student_id, StudentOwnProposal.status == "Approved"),
            (StudentFypRanking.student_id, StudentFypRanking.review_status == "Approved"),
        )
        for (student_id,) in db.query(column).filter(column.in_(student_ids), condition)
    }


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
    if not rows:
        return 0
    student_ids = {row.student_id for row in rows}
    assigned_students = students_with_assigned_title(db, student_ids)
    scopes = scopes_by_student(db, student_ids)
    events = {}
    expired_scopes = set()
    for row in rows:
        if row.student_id in assigned_students:
            # Confirmed assignments and approvals outrank deadline expiry.
            continue
        # Students in the same academic period and round share one deadline.
        key = (scopes.get(row.student_id, 0), row.application_round)
        if key not in events:
            events[key] = resolve_policy(db, "lecturer_ranking_review", row.student_id, row.application_round)
        event = events[key]
        if not event or not event.closes_at or now < aware(event.closes_at):
            continue
        row.review_status = "Rejected"
        row.reviewed_at = aware(event.closes_at)
        row.decision_reason = EXPIRED_DECISION_REASON
        expired_scopes.add(key[0])
        changed += 1
    for scope in expired_scopes:
        lock_rankings_after_decision(db, scope)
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
