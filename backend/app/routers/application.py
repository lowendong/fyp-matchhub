from datetime import datetime, timezone
from io import BytesIO
import os

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from PIL import Image
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.upload_storage import read_upload, upload_response
from app.models.application import (
    DEFAULT_PROPOSAL_QUOTA, INACTIVE_OWN_PROPOSAL_STATUSES, PENDING_OWN_PROPOSAL_STATUSES, RANKING_ROUNDS,
    OwnProposalApprovalSetting, StudentFypRanking, StudentOwnProposal, StudentRankingDraft,
)
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.user import User, UserRole
from app.models.topic_review import TopicClearance
from app.routers.auth import get_current_user
from app.schemas.application import (
    ApprovedOwnProposalResponse,
    OwnProposalCreateRequest,
    OwnProposalQuota,
    OwnProposalResponse,
    OwnProposalReviewRequest,
    ProposalLecturerResponse,
    RankingDraftRequest,
    RankingDraftResponse,
    RankingSubmitRequest,
    RankingSubmitResponse,
)
from app.services.allocation_engine import generate_allocation
from app.services.profile_completion import missing_submission_profile_fields
from app.services.project_eligibility import department_to_field, get_lecturer_profile_field, title_quota
from app.services.application_messages import decision_message
from app.services.deadline_policy import (
    ASSIGNED_ELSEWHERE_REASON, activity_state, confirmed_application_for_allocation,
    current_application_round, enforce_activity, enforce_review_activity,
    finalize_expired_applications, has_assigned_title, lock_policy_registry,
    lock_rankings_after_decision, user_scope,
)
from app.services.panel_allocation_engine import (
    PanelAllocationError,
    create_own_proposal_project_allocation,
    create_ranked_project_allocation,
)
from app.services.topic_similarity import TopicReviewError, assert_review_current, content_hash, lock_topic_registry, proposal_text, record_proposal_version, screen_topics, unavailable_snapshot

OWN_PROPOSAL_STATUSES = {"Submitted", "Pending", "Under Review", "Approved", "Rejected"}
OWN_PROPOSAL_LECTURER_LIMIT = 5

router = APIRouter(prefix="/applications", tags=["Applications"])


def refresh_application_deadlines(db):
    """Persist cutoff decisions even when a subsequent write is refused."""
    finalize_expired_applications(db)
    db.commit()


def application_round_for(db, student_id, requested=None, *, submitting=False):
    current = current_application_round(db, student_id)
    if requested is not None and requested not in RANKING_ROUNDS:
        raise HTTPException(422, f"Application round must be between 1 and {RANKING_ROUNDS[-1]}.")
    if submitting and requested is not None and requested != current:
        raise HTTPException(409, "The application round has changed. Refresh this page before submitting.")
    return current if requested is None else requested


def review_policy_for(db, item, activity):
    policy = activity_state(db, activity, item.student_id, application_round=item.application_round)
    status = item.review_status if isinstance(item, StudentFypRanking) else item.status
    if status == "Withdrawn":
        policy.update(can_submit=False, status="Withdrawn", reason="This application was withdrawn by the student.")
    elif status in {"Approved", "Rejected"}:
        policy.update(can_submit=False, status="Completed", reason="This application already has a final decision.")
    elif has_assigned_title(db, item.student_id):
        policy.update(can_submit=False, status="Closed", reason="This student already has an approved FYP title.")
    return policy


def own_proposal_review_eligibility(db, proposal):
    if proposal.status == "Withdrawn":
        reason = "This application was withdrawn by the student."
    elif proposal.status not in PENDING_OWN_PROPOSAL_STATUSES:
        reason = "This application already has a final decision."
    elif db is not None and has_assigned_title(db, proposal.student_id):
        reason = "This student already has an approved FYP title."
    else:
        reason = None
    return {"can_review": reason is None, "review_block_reason": reason}


def approved_own_proposal_count(db, lecturer_id):
    return db.query(StudentOwnProposal.id).filter_by(lecturer_user_id=lecturer_id, status="Approved").count()


def close_other_applications(db, student_id, *, approved_ranking_id=None, approved_proposal_id=None):
    """One confirmed title closes all other pending choices in the same transaction."""
    now = datetime.utcnow()
    reason = ASSIGNED_ELSEWHERE_REASON
    for ranking in db.query(StudentFypRanking).filter_by(student_id=student_id, review_status="Pending").all():
        if ranking.id != approved_ranking_id:
            ranking.review_status = "Rejected"
            ranking.reviewed_at = now
            ranking.decision_reason = reason
    for proposal in db.query(StudentOwnProposal).filter(
        StudentOwnProposal.student_id == student_id,
        StudentOwnProposal.status.in_(("Submitted", "Pending", "Under Review", "Revision Requested")),
    ).all():
        if proposal.id != approved_proposal_id:
            proposal.status = "Rejected"
            proposal.reviewed_at = now
            proposal.decision_reason = reason


def get_role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def ensure_student(current_user: User):
    if get_role_value(current_user) != "student":
        raise HTTPException(
            status_code=403,
            detail="Only student accounts can access this application function.",
        )


def ensure_lecturer(current_user: User):
    if get_role_value(current_user) != "lecturer":
        raise HTTPException(
            status_code=403,
            detail="Only lecturer accounts can access this application function.",
        )




def get_user_display_name(user: User | None, profile=None) -> str:
    if profile is not None:
        full_name = getattr(profile, "full_name", None)
        if full_name:
            return full_name

    if user is None:
        return "Not available"

    full_name = f"{user.first_name or ''} {user.last_name or ''}".strip()
    return full_name or user.email or "Not available"


def get_initials(name: str) -> str:
    parts = [part for part in name.split() if part]
    if not parts:
        return "LE"

    if len(parts) == 1:
        return parts[0][:2].upper()

    return f"{parts[0][0]}{parts[-1][0]}".upper()


def get_student_programme_field_or_400(student_profile: StudentProfile | None) -> str:
    if not student_profile or not student_profile.programme:
        raise HTTPException(
            status_code=400,
            detail="Please update your programme in My Profile before submitting your own FYP title.",
        )

    return department_to_field(student_profile.programme)


def require_complete_submission_profile(student_profile: StudentProfile | None) -> None:
    missing = missing_submission_profile_fields(student_profile)
    if missing:
        raise HTTPException(
            status_code=400,
            detail="Complete My Profile before submitting: " + ", ".join(missing) + ".",
        )


def get_student_profile_map(db: Session, student_ids: list[int]) -> dict[int, StudentProfile]:
    if not student_ids:
        return {}

    profiles = db.query(StudentProfile).filter(StudentProfile.user_id.in_(student_ids)).all()
    return {profile.user_id: profile for profile in profiles}


def get_lecturer_profile_map(db: Session, lecturer_ids: list[int]) -> dict[int, LecturerProfile]:
    if not lecturer_ids:
        return {}

    profiles = db.query(LecturerProfile).filter(LecturerProfile.user_id.in_(lecturer_ids)).all()
    return {profile.user_id: profile for profile in profiles}


def build_own_proposal_response(
    proposal: StudentOwnProposal,
    student: User | None = None,
    lecturer: User | None = None,
    student_profile: StudentProfile | None = None,
    lecturer_profile: LecturerProfile | None = None,
    student_documents: list[StudentDocument] | None = None,
    db: Session | None = None,
):
    student = student or proposal.student
    lecturer = lecturer or proposal.lecturer

    return {
        "id": proposal.id,
        "student_id": proposal.student_id,
        "lecturer_user_id": proposal.lecturer_user_id,
        "student_name": get_user_display_name(student, student_profile),
        "student_email": (student_profile.email if student_profile and student_profile.email else student.email if student else None),
        "student_matric_number": student_profile.matric_number if student_profile else None,
        "student_programme": student_profile.programme if student_profile else None,
        "student_cgpa": student_profile.cgpa if student_profile else None,
        "student_tools_proficiency": student_profile.tools_proficiency if student_profile else None,
        "student_technical_skills": student_profile.technical_skills if student_profile else None,
        "student_completed_courses": student_profile.completed_courses if student_profile else None,
        "student_project_experience": student_profile.project_experience if student_profile else None,
        "student_uploaded_documents": [
            {"id": document.id, "name": document.original_filename}
            for document in student_documents or []
        ],
        "student_ai_summary": student_profile.ai_summary if student_profile else None,
        "lecturer_name": get_user_display_name(lecturer, lecturer_profile),
        "lecturer_email": (lecturer_profile.email if lecturer_profile and lecturer_profile.email else lecturer.email if lecturer else None),
        "title": proposal.title,
        "area": proposal.area,
        "collaborator": proposal.potential_collaborator,
        "tools": proposal.tools,
        "description": proposal.description,
        "outcome": proposal.expected_outcome,
        "status": proposal.status,
        "lecturer_response": decision_message(proposal.lecturer_response),
        "submitted_at": proposal.submitted_at,
        "reviewed_at": proposal.reviewed_at,
        "coordinator_response": None,
        "originality_status": "approved" if proposal.status == "Approved" else "pending",
        "application_round": proposal.application_round,
        "decision_reason": decision_message(proposal.decision_reason),
        **own_proposal_review_eligibility(db, proposal),
    }


def build_lecturer_submission_summary(
    proposal: StudentOwnProposal,
    student_profile: StudentProfile | None,
):
    return {
        "id": proposal.id,
        "student_matric_number": student_profile.matric_number if student_profile else None,
        "submitted_at": proposal.submitted_at,
        "status": proposal.status,
        "application_round": proposal.application_round,
    }


def get_lecturer_or_404(db: Session, lecturer_user_id: int) -> User:
    lecturer = (
        db.query(User)
        .filter(User.id == lecturer_user_id, User.role == UserRole.lecturer)
        .first()
    )

    if not lecturer:
        raise HTTPException(status_code=404, detail="Lecturer not found.")

    return lecturer
def title_supervisor_name(title: FypTitle | None):
    if not title or not title.lecturer:
        return None
    return " ".join(
        part for part in (title.lecturer.first_name, title.lecturer.last_name) if part
    ).strip() or title.lecturer.email


def get_ranking_draft(db: Session, student_id: int, application_round: int):
    return db.query(StudentRankingDraft).filter_by(
        student_id=student_id, application_round=application_round,
    ).first()


def store_ranking_draft(db: Session, student_id: int, application_round: int, choices: list):
    draft = get_ranking_draft(db, student_id, application_round)
    if not draft:
        draft = StudentRankingDraft(student_id=student_id, application_round=application_round)
        db.add(draft)
    draft.choices = choices + [None] * (5 - len(choices))
    return draft


def build_ranking_response(ranking: StudentFypRanking, db: Session | None = None):
    title = ranking.fyp_title
    lecturer_name = title_supervisor_name(title)

    return {
        "id": ranking.id,
        "rank_position": ranking.rank_position,
        "fyp_title_id": ranking.fyp_title_id,
        "project_title": title.title if title else "",
        "supervisor_name": lecturer_name,
        "submitted_at": ranking.submitted_at,
        "application_round": ranking.application_round,
        "review_status": ranking.review_status,
        "reviewed_at": ranking.reviewed_at,
        "decision_reason": decision_message(ranking.decision_reason),
        "review_policy": review_policy_for(db, ranking, "lecturer_ranking_review") if db is not None else None,
    }


@router.get("/student/rankings")
def get_my_rankings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    selected_round = application_round_for(db, current_user.id, application_round)

    rankings = (
        db.query(StudentFypRanking)
        .filter(StudentFypRanking.student_id == current_user.id, StudentFypRanking.application_round == selected_round)
        .order_by(StudentFypRanking.rank_position.asc())
        .all()
    )

    return [build_ranking_response(ranking, db) for ranking in rankings]


@router.get("/student/application-state")
def get_my_application_state(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    selected_round = current_application_round(db, current_user.id)
    rankings = db.query(StudentFypRanking).filter_by(student_id=current_user.id).order_by(
        StudentFypRanking.application_round, StudentFypRanking.rank_position,
    ).all()
    proposals = db.query(StudentOwnProposal).filter_by(student_id=current_user.id).order_by(
        StudentOwnProposal.application_round, StudentOwnProposal.submitted_at,
    ).all()
    ranking_policy = activity_state(db, "student_ranking", current_user.id, application_round=selected_round)
    proposal_policy = activity_state(db, "student_own_title_submission", current_user.id)
    selected_pathway = "pathway1" if any(r.review_status in {"Pending", "Approved"} for r in rankings) else (
        "pathway2" if any(p.status not in INACTIVE_OWN_PROPOSAL_STATUSES for p in proposals) else None
    )
    has_title = has_assigned_title(db, current_user.id)
    can_apply = not has_title and (
        ranking_policy["can_submit"] if selected_pathway == "pathway1" else
        proposal_policy["can_submit"] if selected_pathway == "pathway2" else
        ranking_policy["can_submit"] or proposal_policy["can_submit"]
    )
    reason = "Your FYP title is confirmed; further applications are closed." if has_title else (
        "Applications are open. Choose an available pathway." if can_apply else
        ranking_policy["reason"] if selected_pathway != "pathway2" else proposal_policy["reason"]
    )
    allocation = db.query(StudentProjectAllocation).filter_by(student_user_id=current_user.id, is_active=True).first()
    confirmed_project = None
    if allocation:
        supervisor = db.get(User, allocation.supervisor_user_id)
        supervisor_profile = db.query(LecturerProfile).filter_by(user_id=allocation.supervisor_user_id).first()
        confirmed_project = {
            "title": allocation.project_title,
            "supervisor_name": get_user_display_name(supervisor, supervisor_profile),
            "fyp_title_id": allocation.fyp_title_id,
            "own_proposal_id": allocation.own_proposal_id,
        }
    return {
        "application_round": selected_round, "has_title": has_title, "can_apply": can_apply,
        "confirmed_project": confirmed_project,
        "reason": reason, "selected_pathway": selected_pathway,
        "ranking_policy": ranking_policy, "proposal_policy": proposal_policy,
        "own_proposals": [build_own_proposal_response(p, db=db) for p in proposals],
        "rounds": [{
            "application_round": number,
            "rankings": [build_ranking_response(r, db) for r in rankings if r.application_round == number],
            "proposals": [build_own_proposal_response(p, db=db) for p in proposals if p.application_round == number],
        } for number in RANKING_ROUNDS],
    }


@router.get("/student/ranking-draft", response_model=RankingDraftResponse)
def get_my_ranking_draft(
    application_round: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    draft = get_ranking_draft(db, current_user.id, application_round)
    return {"application_round": application_round, "choices": draft.choices if draft else None}


@router.put("/student/ranking-draft", response_model=RankingDraftResponse)
def save_my_ranking_draft(
    payload: RankingDraftRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    application_round = payload.application_round
    if db.query(StudentFypRanking.id).filter_by(
        student_id=current_user.id, application_round=application_round,
    ).first():
        raise HTTPException(409, "Withdraw your submitted preference list before editing it.")
    title_ids = [title_id for title_id in payload.title_ids if title_id is not None]
    if len(set(title_ids)) != len(title_ids):
        raise HTTPException(400, "Duplicate FYP titles are not allowed in ranking.")

    # A title may stop being available after it was saved, so keep choices already in the draft.
    draft = get_ranking_draft(db, current_user.id, application_round)
    known = {choice["id"]: choice for choice in (draft.choices if draft else []) if choice}
    for title in db.query(FypTitle).filter(FypTitle.id.in_(title_ids), FypTitle.status == "approved").all():
        known[title.id] = {"id": title.id, "title": title.title, "supervisor": title_supervisor_name(title)}
    if any(title_id not in known for title_id in title_ids):
        raise HTTPException(400, "A selected FYP title is no longer available. Select another title.")

    store_ranking_draft(db, current_user.id, application_round, [known.get(title_id) for title_id in payload.title_ids])
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Your draft was just saved on another device. Save it again to replace it.") from exc
    saved = get_ranking_draft(db, current_user.id, application_round)
    return {"application_round": application_round, "choices": saved.choices if saved else None}


@router.post("/student/rankings", response_model=RankingSubmitResponse)
def submit_my_rankings(
    payload: RankingSubmitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    application_round = application_round_for(db, current_user.id, payload.application_round, submitting=True)
    enforce_activity(db, "student_ranking", current_user.id, application_round=application_round)
    existing_ranking = db.query(StudentFypRanking.id).filter_by(
        student_id=current_user.id, application_round=application_round,
    ).first()
    if existing_ranking:
        raise HTTPException(409, "Withdraw your submitted preference list before editing it.")

    existing_own_proposal_count = (
        db.query(StudentOwnProposal)
        .filter(StudentOwnProposal.student_id == current_user.id, StudentOwnProposal.status.notin_(INACTIVE_OWN_PROPOSAL_STATUSES))
        .count()
    )
    if existing_own_proposal_count > 0:
        raise HTTPException(
            status_code=400,
            detail="You already submitted the Submit Own FYP Title pathway. Lecturer-posted title ranking is locked.",
        )

    ranked_title_ids = payload.ranked_title_ids

    if not 1 <= len(ranked_title_ids) <= 5:
        raise HTTPException(
            status_code=400,
            detail="You must select between 1 and 5 FYP titles.",
        )

    if len(set(ranked_title_ids)) != len(ranked_title_ids):
        raise HTTPException(
            status_code=400,
            detail="Duplicate FYP titles are not allowed in ranking.",
        )

    approved_titles = (
        db.query(FypTitle)
        .filter(
            FypTitle.id.in_(ranked_title_ids),
            FypTitle.status == "approved",
        )
        .all()
    )

    if len(approved_titles) != len(ranked_title_ids):
        raise HTTPException(
            status_code=400,
            detail="All selected FYP titles must be approved titles.",
        )

    for title in approved_titles:
        allocated_count = db.query(StudentProjectAllocation).filter_by(fyp_title_id=title.id, is_active=True).count()
        if allocated_count >= title_quota(title):
            raise HTTPException(409, f"{title.title} has no remaining places. Select another available title.")

    student_profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == current_user.id)
        .first()
    )
    require_complete_submission_profile(student_profile)
    student_field = get_student_programme_field_or_400(student_profile)
    lecturer_ids = [title.lecturer_user_id for title in approved_titles]
    lecturer_profiles = get_lecturer_profile_map(db, lecturer_ids)
    outside_department_titles = [
        title
        for title in approved_titles
        if get_lecturer_profile_field(lecturer_profiles.get(title.lecturer_user_id)) != student_field
    ]

    if outside_department_titles:
        raise HTTPException(
            status_code=400,
            detail=f"You can only rank FYP titles from your {student_field} department.",
        )

    submitted_at = datetime.utcnow()

    new_rankings = []

    for index, title_id in enumerate(ranked_title_ids, start=1):
        ranking = StudentFypRanking(
            student_id=current_user.id,
            fyp_title_id=title_id,
            rank_position=index,
            application_round=application_round,
            submitted_at=submitted_at,
        )

        db.add(ranking)
        new_rankings.append(ranking)

    # The submitted list replaces the draft.
    db.query(StudentRankingDraft).filter_by(
        student_id=current_user.id, application_round=application_round,
    ).delete()
    db.commit()

    for ranking in new_rankings:
        db.refresh(ranking)

    return {
        "message": "FYP title ranking submitted successfully.",
        "rankings": [build_ranking_response(ranking, db) for ranking in new_rankings],
    }


@router.delete("/student/rankings")
def delete_my_rankings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    application_round = application_round_for(db, current_user.id, application_round, submitting=True)
    enforce_activity(db, "student_ranking", current_user.id, application_round=application_round)

    rankings = db.query(StudentFypRanking).filter_by(
        student_id=current_user.id, application_round=application_round,
    )
    withdrawn = [build_ranking_response(row) for row in rankings.order_by(StudentFypRanking.rank_position).all()]
    if withdrawn:
        # Return the withdrawn choices to the draft so the student can edit them.
        choices = [None] * 5
        for item in withdrawn:
            choices[item["rank_position"] - 1] = {
                "id": item["fyp_title_id"], "title": item["project_title"], "supervisor": item["supervisor_name"],
            }
        store_ranking_draft(db, current_user.id, application_round, choices)
    deleted_count = rankings.delete()

    db.commit()

    return {
        "message": "Ranking removed successfully.",
        "deleted_count": deleted_count,
        "rankings": withdrawn,
    }




@router.get("/student/own-proposals/lecturers", response_model=list[ProposalLecturerResponse])
def get_proposal_lecturers(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    lecturers = (
        db.query(User)
        .filter(User.role == UserRole.lecturer)
        .order_by(User.first_name.asc(), User.last_name.asc())
        .all()
    )
    lecturer_ids = [lecturer.id for lecturer in lecturers]
    lecturer_profiles = get_lecturer_profile_map(db, lecturer_ids)
    quotas = dict(db.query(OwnProposalApprovalSetting.lecturer_user_id, OwnProposalApprovalSetting.proposal_quota)
                  .filter(OwnProposalApprovalSetting.lecturer_user_id.in_(lecturer_ids)).all())

    proposals = (
        db.query(StudentOwnProposal)
        .filter(StudentOwnProposal.lecturer_user_id.in_(lecturer_ids))
        .order_by(StudentOwnProposal.submitted_at.desc())
        .all()
        if lecturer_ids
        else []
    )
    student_ids = sorted({proposal.student_id for proposal in proposals})
    student_profiles = get_student_profile_map(db, student_ids)

    proposals_by_lecturer: dict[int, list[StudentOwnProposal]] = {}
    own_proposals_by_lecturer: dict[int, StudentOwnProposal] = {}

    for proposal in proposals:
        if proposal.status != "Withdrawn":
            proposals_by_lecturer.setdefault(proposal.lecturer_user_id, []).append(proposal)
        if proposal.student_id == current_user.id:
            previous = own_proposals_by_lecturer.get(proposal.lecturer_user_id)
            if previous is None or (previous.status in INACTIVE_OWN_PROPOSAL_STATUSES and proposal.status not in INACTIVE_OWN_PROPOSAL_STATUSES):
                own_proposals_by_lecturer[proposal.lecturer_user_id] = proposal

    response = []

    for lecturer in lecturers:
        profile = lecturer_profiles.get(lecturer.id)
        name = get_user_display_name(lecturer, profile)
        department = profile.department if profile and profile.department else "Department of Software Engineering"
        lecturer_proposals = proposals_by_lecturer.get(lecturer.id, [])
        own_proposal = own_proposals_by_lecturer.get(lecturer.id)

        response.append({
            "id": lecturer.id,
            "name": name,
            "initials": get_initials(name),
            "profile_picture_url": lecturer.profile_picture_url,
            "department": department,
            "field": department_to_field(department),
            "email": profile.email if profile and profile.email else lecturer.email,
            "proposal_quota": quotas.get(lecturer.id, DEFAULT_PROPOSAL_QUOTA),
            "accepted_scope": (
                profile.preferred_scope
                if profile and profile.preferred_scope
                else "Accepts student-proposed FYP titles that match the lecturer's research scope."
            ),
            "expected_level": (
                profile.expected_fyp_level
                if profile and profile.expected_fyp_level
                else "Proposal should include problem statement, scope, methods, expected output, and implementation plan."
            ),
            "submissions": [
                build_lecturer_submission_summary(
                    proposal,
                    student_profiles.get(proposal.student_id),
                )
                for proposal in lecturer_proposals
            ],
            "own_submission": build_own_proposal_response(
                own_proposal,
                current_user,
                lecturer,
                student_profiles.get(current_user.id),
                profile,
                db=db,
            ) if own_proposal else None,
        })

    return response


@router.get("/student/own-proposals/approved", response_model=list[ApprovedOwnProposalResponse])
def get_approved_own_proposals(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    rows = (
        db.query(StudentOwnProposal, User)
        .join(User, User.id == StudentOwnProposal.lecturer_user_id)
        .filter(StudentOwnProposal.status == "Approved")
        .order_by(StudentOwnProposal.reviewed_at.desc(), StudentOwnProposal.id.desc())
        .all()
    )
    profiles = get_lecturer_profile_map(db, [lecturer.id for _, lecturer in rows])
    student_ids = {proposal.student_id for proposal, _ in rows}
    students = {student.id: student for student in db.query(User).filter(User.id.in_(student_ids)).all()} if student_ids else {}
    student_profiles = get_student_profile_map(db, list(student_ids))
    proposal_ids = [proposal.id for proposal, _ in rows]
    allocated_proposal_ids = {
        allocation.own_proposal_id
        for allocation in db.query(StudentProjectAllocation).filter(
            StudentProjectAllocation.own_proposal_id.in_(proposal_ids),
            StudentProjectAllocation.is_active.is_(True),
        ).all()
    } if proposal_ids else set()
    response = []
    for proposal, lecturer in rows:
        profile = profiles.get(lecturer.id)
        department = profile.department if profile and profile.department else "Department of Software Engineering"
        response.append({
            "id": proposal.id,
            "lecturer_user_id": lecturer.id,
            "lecturer_name": get_user_display_name(lecturer, profile),
            "department": department,
            "field": department_to_field(department),
            "title": proposal.title,
            "student_name": get_user_display_name(students.get(proposal.student_id), student_profiles.get(proposal.student_id)),
            "allocated_count": 1 if proposal.id in allocated_proposal_ids else 0,
            "quota": 1,
            "area": proposal.area,
            "collaborator": proposal.potential_collaborator,
            "tools": proposal.tools,
            "description": proposal.description,
            "outcome": proposal.expected_outcome,
        })
    return response


@router.get("/student/own-proposals", response_model=list[OwnProposalResponse])
def get_my_own_proposals(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    proposals = (
        db.query(StudentOwnProposal)
        .filter(StudentOwnProposal.student_id == current_user.id)
        .order_by(StudentOwnProposal.submitted_at.asc())
        .all()
    )
    lecturer_ids = [proposal.lecturer_user_id for proposal in proposals]
    lecturers = {
        lecturer.id: lecturer
        for lecturer in db.query(User).filter(User.id.in_(lecturer_ids)).all()
    } if lecturer_ids else {}
    lecturer_profiles = get_lecturer_profile_map(db, lecturer_ids)
    student_profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == current_user.id)
        .first()
    )

    return [
        build_own_proposal_response(
            proposal,
            current_user,
            lecturers.get(proposal.lecturer_user_id),
            student_profile,
            lecturer_profiles.get(proposal.lecturer_user_id),
            db=db,
        )
        for proposal in proposals
    ]


@router.post("/student/own-proposals", response_model=OwnProposalResponse)
def submit_my_own_proposal(
    payload: OwnProposalCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    if payload.application_round not in (None, 1):
        raise HTTPException(status_code=409, detail="Pathway 2 has a single application window. Refresh the application page.")
    application_round = 1
    enforce_activity(db, "student_own_title_submission", current_user.id, application_round=application_round)
    lock_topic_registry(db)

    existing_ranking_count = (
        db.query(StudentFypRanking)
        .filter(StudentFypRanking.student_id == current_user.id, StudentFypRanking.review_status == "Pending")
        .count()
    )
    if existing_ranking_count > 0:
        raise HTTPException(
            status_code=400,
            detail="You already submitted the Lecturer-Posted Title pathway. Submit Own FYP Title is locked.",
        )

    lecturer = get_lecturer_or_404(db, payload.lecturer_user_id)
    student_profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == current_user.id)
        .first()
    )
    require_complete_submission_profile(student_profile)
    lecturer_profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == lecturer.id)
        .first()
    )
    student_field = get_student_programme_field_or_400(student_profile)
    lecturer_field = get_lecturer_profile_field(lecturer_profile)

    if student_field != lecturer_field:
        raise HTTPException(
            status_code=400,
            detail=f"You can only submit own FYP titles to lecturers in your {student_field} department.",
        )

    existing_proposal = (
        db.query(StudentOwnProposal)
        .filter(
            StudentOwnProposal.student_id == current_user.id,
            StudentOwnProposal.lecturer_user_id == payload.lecturer_user_id,
        )
        .order_by(StudentOwnProposal.status.in_(INACTIVE_OWN_PROPOSAL_STATUSES).asc(), StudentOwnProposal.submitted_at.desc(), StudentOwnProposal.id.desc())
        .populate_existing().first()
    )

    if existing_proposal and existing_proposal.status not in {"Revision Requested", *INACTIVE_OWN_PROPOSAL_STATUSES}:
        raise HTTPException(
            status_code=400,
            detail="You already submitted one own FYP title to this lecturer. Please choose a different lecturer.",
        )

    active_submission_count = (
        db.query(StudentOwnProposal.lecturer_user_id)
        .filter(
            StudentOwnProposal.student_id == current_user.id,
            StudentOwnProposal.status.notin_(INACTIVE_OWN_PROPOSAL_STATUSES),
        )
        .distinct().count()
    )

    uses_new_slot = not existing_proposal or existing_proposal.status in INACTIVE_OWN_PROPOSAL_STATUSES
    if uses_new_slot and active_submission_count >= OWN_PROPOSAL_LECTURER_LIMIT:
        raise HTTPException(
            status_code=400,
            detail="You can have at most 5 active own FYP proposals. A rejected or withdrawn proposal frees a submission slot.",
        )

    if not existing_proposal:
        existing_proposal = StudentOwnProposal(
            student_id=current_user.id,
            lecturer_user_id=payload.lecturer_user_id,
            application_round=application_round,
        )
        db.add(existing_proposal)

    existing_proposal.title = payload.title.strip()
    existing_proposal.area = (payload.area or "").strip() or None
    existing_proposal.potential_collaborator = (payload.collaborator or "").strip() or None
    existing_proposal.tools = (payload.tools or "").strip() or None
    existing_proposal.description = (payload.description or "").strip() or None
    existing_proposal.expected_outcome = (payload.outcome or "").strip() or None
    existing_proposal.status = "Submitted"
    existing_proposal.lecturer_response = None
    existing_proposal.submitted_at = datetime.utcnow()
    existing_proposal.reviewed_at = None
    existing_proposal.decision_reason = None
    record_proposal_version(db, "student", existing_proposal)

    db.commit()
    db.refresh(existing_proposal)

    return build_own_proposal_response(
        existing_proposal,
        current_user,
        lecturer,
        student_profile,
        lecturer_profile,
        db=db,
    )


@router.post("/student/own-proposals/{proposal_id}/withdraw", response_model=OwnProposalResponse)
def withdraw_my_own_proposal(
    proposal_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_student(current_user)
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    lock_topic_registry(db)
    proposal = db.query(StudentOwnProposal).filter(
        StudentOwnProposal.id == proposal_id,
        StudentOwnProposal.student_id == current_user.id,
    ).populate_existing().with_for_update().first()
    if not proposal:
        raise HTTPException(404, "Own proposal submission not found.")
    if proposal.status not in PENDING_OWN_PROPOSAL_STATUSES:
        raise HTTPException(409, "Only a pending proposal can be withdrawn. Refresh the application page.")
    enforce_activity(db, "student_own_title_submission", current_user.id, application_round=1)
    proposal.status = "Withdrawn"
    proposal.lecturer_response = None
    proposal.reviewed_at = None
    proposal.decision_reason = "Proposal withdrawn."
    db.commit()
    db.refresh(proposal)
    return build_own_proposal_response(proposal, db=db)


@router.get("/lecturer/own-proposals/quota", response_model=OwnProposalQuota)
def get_own_proposal_quota(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_lecturer(current_user)
    setting = db.get(OwnProposalApprovalSetting, current_user.id)
    return {"proposal_quota": setting.proposal_quota if setting else DEFAULT_PROPOSAL_QUOTA}


@router.put("/lecturer/own-proposals/quota", response_model=OwnProposalQuota)
def update_own_proposal_quota(
    payload: OwnProposalQuota,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_lecturer(current_user)
    # Reconcile existing allocations and hold the same lock used by approvals until commit.
    finalize_expired_applications(db)
    approved_count = approved_own_proposal_count(db, current_user.id)
    if payload.proposal_quota < approved_count:
        raise HTTPException(409, f"Your approval limit must be at least {approved_count}, the number of titles you have already approved.")
    setting = db.get(OwnProposalApprovalSetting, current_user.id)
    if setting is None:
        setting = OwnProposalApprovalSetting(lecturer_user_id=current_user.id)
        db.add(setting)
    setting.proposal_quota = payload.proposal_quota
    db.commit()
    return payload


@router.get("/lecturer/own-proposals", response_model=list[OwnProposalResponse])
def get_lecturer_own_proposals(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_lecturer(current_user)
    refresh_application_deadlines(db)

    proposals = (
        db.query(StudentOwnProposal)
        .filter(StudentOwnProposal.lecturer_user_id == current_user.id, StudentOwnProposal.status != "Withdrawn")
        .order_by(StudentOwnProposal.submitted_at.desc())
        .all()
    )
    student_ids = [proposal.student_id for proposal in proposals]
    students = {
        student.id: student
        for student in db.query(User).filter(User.id.in_(student_ids)).all()
    } if student_ids else {}
    student_profiles = get_student_profile_map(db, student_ids)
    documents_by_student: dict[int, list[StudentDocument]] = {}
    if student_ids:
        for document in (
            db.query(StudentDocument)
            .filter(StudentDocument.student_user_id.in_(student_ids))
            .order_by(StudentDocument.id.asc())
            .all()
        ):
            documents_by_student.setdefault(document.student_user_id, []).append(document)
    lecturer_profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == current_user.id)
        .first()
    )

    lock_topic_registry(db)
    try:
        snapshot = screen_topics(db, "student", current_user.id)
        db.commit()
    except TopicReviewError as exc:
        db.rollback()
        snapshot = unavailable_snapshot(db, "student", current_user.id, exc)
    by_key = {t["key"]: t for t in snapshot["topics"]}
    allocations_by_proposal = {
        allocation.own_proposal_id: allocation.id
        for allocation in db.query(StudentProjectAllocation).filter(
            StudentProjectAllocation.own_proposal_id.in_([proposal.id for proposal in proposals]),
            StudentProjectAllocation.supervisor_user_id == current_user.id,
            StudentProjectAllocation.source_type == "own_proposal",
            StudentProjectAllocation.is_active.is_(True),
        ).all()
    }
    result = []
    for proposal in proposals:
        item = build_own_proposal_response(proposal, students.get(proposal.student_id), current_user,
                                           student_profiles.get(proposal.student_id), lecturer_profile,
                                           documents_by_student.get(proposal.student_id), db=db)
        item["can_remove_approval"] = proposal.status == "Approved"
        item["project_allocation_id"] = allocations_by_proposal.get(proposal.id)
        review = by_key.get(f"student:{proposal.id}")
        item["similarity_review"] = {"screening_available": snapshot["screening_available"],
                                     "screening_error": snapshot["screening_error"], "threshold": snapshot["threshold"],
                                     "matches": review["matches"] if review else [],
                                     "content_hash": review["content_hash"] if review else None,
                                     "review_token": review["review_token"] if review else None}
        result.append(item)
    return result



@router.get("/lecturer/own-proposals/{proposal_id}/documents/{document_id}/view")
def view_own_proposal_student_document(
    proposal_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = get_authorized_own_proposal_document(proposal_id, document_id, db, current_user)

    return upload_response(
        document.file_path, "student_documents",
        filename=document.original_filename,
        media_type=document.content_type or "application/octet-stream",
        missing_detail="Document not found.",
    )


def get_authorized_own_proposal_document(
    proposal_id: int,
    document_id: int,
    db: Session,
    current_user: User,
):
    ensure_lecturer(current_user)
    proposal = db.query(StudentOwnProposal).filter(
        StudentOwnProposal.id == proposal_id,
        StudentOwnProposal.lecturer_user_id == current_user.id,
    ).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found.")

    document = db.query(StudentDocument).filter(
        StudentDocument.id == document_id,
        StudentDocument.student_user_id == proposal.student_id,
    ).first()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found.")
    return document


@router.get("/lecturer/own-proposals/{proposal_id}/documents/{document_id}/thumbnail")
def preview_own_proposal_student_document(
    proposal_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = get_authorized_own_proposal_document(proposal_id, document_id, db, current_user)
    return render_document_thumbnail(document.file_path, document.original_filename)


@router.delete("/lecturer/own-proposals/{proposal_id}/allocation")
def remove_own_proposal_approval(
    proposal_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    allocation_id: int | None = None,
):
    ensure_lecturer(current_user)
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    lock_topic_registry(db)
    proposal = db.query(StudentOwnProposal).populate_existing().filter_by(
        id=proposal_id, lecturer_user_id=current_user.id,
    ).first()
    if not proposal:
        raise HTTPException(404, "Own proposal submission not found.")
    if proposal.status != "Approved":
        raise HTTPException(409, "This proposal is no longer approved. Refresh the student title list.")
    allocation = db.query(StudentProjectAllocation).populate_existing().filter_by(
        own_proposal_id=proposal.id, student_user_id=proposal.student_id,
        supervisor_user_id=current_user.id, source_type="own_proposal", is_active=True,
    ).first()
    # Zero identifies a legacy approval that has not been synced to an allocation.
    if allocation_id is not None and allocation_id != (allocation.id if allocation else 0):
        raise HTTPException(409, "The assignment has changed. Refresh the student title list.")

    if allocation:
        allocation.is_active = False
    proposal.status = "Pending"
    proposal.reviewed_at = datetime.utcnow()
    proposal.lecturer_response = None
    proposal.decision_reason = "Approval removed by supervisor."
    db.add(TopicClearance(
        topic_key=f"student:{proposal.id}",
        content_hash=content_hash(proposal_text(proposal.title, proposal.description, proposal.expected_outcome)),
        decision="revision", reason=proposal.decision_reason, reviewer_user_id=current_user.id,
    ))
    db.flush()

    # Restore choices closed automatically by the approval, preserving manual decisions.
    for other in db.query(StudentOwnProposal).filter_by(student_id=proposal.student_id, status="Rejected").all():
        if decision_message(other.decision_reason) == ASSIGNED_ELSEWHERE_REASON:
            other.status = "Pending"
            other.reviewed_at = None
            other.decision_reason = None
            other.lecturer_response = None
    reopened_rounds = set()
    for ranking in db.query(StudentFypRanking).filter_by(student_id=proposal.student_id, review_status="Rejected").all():
        if (decision_message(ranking.decision_reason) == ASSIGNED_ELSEWHERE_REASON
                and getattr(ranking.fyp_title, "status", None) == FypTitleStatus.approved
                and activity_state(db, "lecturer_ranking_review", proposal.student_id,
                                   application_round=ranking.application_round)["can_submit"]):
            ranking.review_status = "Pending"
            # Keep review history so removing approval does not reopen ranking edits.
            ranking.reviewed_at = proposal.reviewed_at
            ranking.decision_reason = None
            reopened_rounds.add(ranking.application_round)
    for application_round in reopened_rounds:
        lock_rankings_after_decision(db, user_scope(db, proposal.student_id), application_round=application_round)
    db.commit()
    return {"message": "Approval removed. The proposal is pending review again.",
            "proposal_id": proposal.id, "student_id": proposal.student_id, "status": "Pending"}


@router.patch("/lecturer/own-proposals/{proposal_id}", response_model=OwnProposalResponse)
def review_own_proposal(
    proposal_id: int,
    payload: OwnProposalReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_lecturer(current_user)
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    lock_topic_registry(db)

    status_value = payload.status.strip()
    if status_value not in OWN_PROPOSAL_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid proposal status.")

    proposal = (
        db.query(StudentOwnProposal)
        .filter(
            StudentOwnProposal.id == proposal_id,
            StudentOwnProposal.lecturer_user_id == current_user.id,
        )
        .populate_existing()
        .first()
    )

    if not proposal:
        raise HTTPException(status_code=404, detail="Own proposal submission not found.")

    if proposal.status == "Withdrawn":
        raise HTTPException(409, "This proposal was withdrawn by the student and cannot be reviewed.")
    if proposal.status in {"Approved", "Rejected"}:
        raise HTTPException(409, "This proposal already has a final decision and cannot be changed.")

    confirmed_allocation = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.own_proposal_id == proposal.id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .first()
    )
    if confirmed_allocation and status_value != "Approved":
        raise HTTPException(
            status_code=409,
            detail="This proposal is already the student's confirmed FYP project and cannot be unapproved.",
        )

    if status_value == "Approved":
        setting = db.get(OwnProposalApprovalSetting, current_user.id)
        quota = setting.proposal_quota if setting else DEFAULT_PROPOSAL_QUOTA
        if approved_own_proposal_count(db, current_user.id) >= quota:
            raise HTTPException(409, f"Your own-title approval limit of {quota} has been reached. Increase the limit or remove an approval to make room.")

    if status_value == "Approved" and not confirmed_allocation:
        if has_assigned_title(db, proposal.student_id):
            raise HTTPException(409, "This student already has an approved FYP title.")
        try:
            assert_review_current(db, f"student:{proposal.id}", payload.content_hash, payload.review_token, "student", current_user.id)
        except TopicReviewError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
    proposal.status = status_value
    proposal.lecturer_response = (payload.lecturer_response or "").strip() or None
    proposal.reviewed_at = datetime.utcnow()
    proposal.decision_reason = proposal.lecturer_response or (
        f"{status_value} by supervisor." if status_value in {"Approved", "Rejected"} else None
    )

    try:
        if status_value == "Approved":
            other_approved = (
                db.query(StudentOwnProposal)
                .filter(
                    StudentOwnProposal.student_id == proposal.student_id,
                    StudentOwnProposal.id != proposal.id,
                    StudentOwnProposal.status == "Approved",
                )
                .first()
            )
            if other_approved:
                raise PanelAllocationError(
                    "This student already has another approved own-title proposal."
                )
            create_own_proposal_project_allocation(db, proposal)
            close_other_applications(db, proposal.student_id, approved_proposal_id=proposal.id)
        if not confirmed_allocation:
            db.add(TopicClearance(topic_key=f"student:{proposal.id}",
                                  content_hash=content_hash(proposal_text(proposal.title, proposal.description, proposal.expected_outcome)),
                                  decision="approved" if status_value == "Approved" else "rejected" if status_value == "Rejected" else "revision",
                                  reason=proposal.lecturer_response or f"{status_value} by supervisor.", reviewer_user_id=current_user.id))
        db.commit()
    except PanelAllocationError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.refresh(proposal)

    student = db.query(User).filter(User.id == proposal.student_id).first()
    student_profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == proposal.student_id)
        .first()
    )
    lecturer_profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == current_user.id)
        .first()
    )

    return build_own_proposal_response(
        proposal,
        student,
        current_user,
        student_profile,
        lecturer_profile,
        db=db,
    )
@router.get("/lecturer/titles/{title_id}/applicants")
def get_lecturer_title_applicants(
    title_id: int,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
):
    if get_role_value(current_user) != "lecturer":
        raise HTTPException(status_code=403, detail="Only lecturer can view applicants.")
    refresh_application_deadlines(db)

    title_check = db.get(FypTitle, title_id)

    if not title_check:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if int(title_check.lecturer_user_id) != int(current_user.id):
        raise HTTPException(
            status_code=403,
            detail="You can only view applicants for your own title."
        )

    applicants = (
        db.query(StudentFypRanking, User, StudentProfile)
        .join(User, User.id == StudentFypRanking.student_id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .filter(StudentFypRanking.fyp_title_id == title_id)
        .order_by(StudentFypRanking.rank_position.asc(), StudentFypRanking.submitted_at.asc())
        .all()
    )
    student_ids = [student.id for _, student, _ in applicants]
    documents_by_student = {}
    for document in (
        db.query(StudentDocument)
        .filter(StudentDocument.student_user_id.in_(student_ids))
        .order_by(StudentDocument.id.asc())
        .all()
    ):
        documents_by_student.setdefault(document.student_user_id, []).append(
            f"{document.id}::{document.original_filename}"
        )

    allocation_result = generate_allocation(
        db=db,
        lecturer_user_id=current_user.id,
    )

    allocation_score_map = {}
    suitability_score_map = {}
    allocation_detail_map = {}

    allocations_by_student = {
        allocation.student_user_id: allocation
        for allocation in db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.student_user_id.in_(student_ids),
            StudentProjectAllocation.is_active.is_(True),
        )
        .all()
    }

    for item in allocation_result.get("candidate_scores", []):
        key = (item["student_id"], item["fyp_title_id"], item.get("application_round", 1))

        allocation_score_map[key] = item["allocation_score"]
        suitability_score_map[key] = item["suitability_score"]
        allocation_detail_map[key] = item

    final_applicants = []

    for ranking, student, profile in applicants:
        applicant_dict = {
            "ranking_id": ranking.id,
            "rank_position": ranking.rank_position,
            "fyp_title_id": ranking.fyp_title_id,
            "submitted_at": ranking.submitted_at,
            "review_status": ranking.review_status,
            "reviewed_at": ranking.reviewed_at,
            "application_round": ranking.application_round,
            "decision_reason": decision_message(ranking.decision_reason),
            "review_policy": review_policy_for(db, ranking, "lecturer_ranking_review"),
            "student_id": student.id,
            "student_name": (profile.full_name if profile else None)
                or f"{student.first_name} {student.last_name}".strip(),
            "student_email": student.email,
            "uploaded_documents": "||".join(documents_by_student.get(student.id, [])),
        }
        for field in (
            "full_name", "matric_number", "programme", "cgpa", "technical_skills",
            "tools_proficiency", "completed_courses", "project_experience", "ai_summary",
        ):
            applicant_dict[field] = getattr(profile, field, None)

        key = (
            applicant_dict["student_id"],
            applicant_dict["fyp_title_id"],
            applicant_dict["application_round"],
        )

        # Decided applicants are no longer scored: None means "no current score", not 0%.
        applicant_dict["allocation_score"] = allocation_score_map.get(key)
        applicant_dict["approved_score"] = ranking.approved_score
        applicant_dict["suitability_score"] = suitability_score_map.get(key, 0)

        allocation_detail = allocation_detail_map.get(key, {})
        applicant_dict["selection_score"] = allocation_detail.get(
            "selection_score",
            applicant_dict["allocation_score"],
        )
        applicant_dict["choice_margin"] = allocation_detail.get(
            "choice_margin",
            0,
        )
        applicant_dict["ga_selection_confidence"] = allocation_detail.get(
            "ga_selection_confidence",
            0,
        )
        applicant_dict["title_applicant_rank"] = allocation_detail.get(
            "title_applicant_rank",
        )
        applicant_dict["title_applicant_count"] = allocation_detail.get(
            "title_applicant_count",
            0,
        )
        applicant_dict["skill_match_score"] = allocation_detail.get(
            "skill_match_score",
        )
        applicant_dict["tool_match_score"] = allocation_detail.get(
            "tool_match_score",
        )
        applicant_dict["course_match_score"] = allocation_detail.get(
            "course_match_score",
        )
        applicant_dict["cgpa_score"] = allocation_detail.get("cgpa_score")
        applicant_dict["choice_score"] = allocation_detail.get("choice_score")
        applicant_dict["score_components"] = allocation_detail.get(
            "score_components",
            [],
        )
        applicant_dict["dynamic_weights"] = allocation_detail.get(
            "dynamic_weights",
            {},
        )
        applicant_dict["comparison_summary"] = allocation_detail.get(
            "comparison_summary",
        )
        applicant_dict["allocation_explanation"] = allocation_detail.get(
            "explanation",
            [],
        )
        allocation = allocations_by_student.get(student.id)
        applicant_dict["is_allocated"] = bool(
            allocation and allocation.fyp_title_id == title_id and ranking.review_status != "Rejected"
        )
        applicant_dict["is_allocated_elsewhere"] = bool(allocation and allocation.fyp_title_id != title_id)
        applicant_dict["allocated_supervisor_id"] = allocation.supervisor_user_id if allocation else None
        applicant_dict["project_allocation_id"] = allocation.id if allocation else None
        winner = confirmed_application_for_allocation(
            allocation,
            [item for item, user, _ in applicants if user.id == student.id],
            [],
        ) if allocation and allocation.source_type == "ranked_title" else None
        applicant_dict["unassign_policy"] = activity_state(
            db, "lecturer_ranking_review", student.id, application_round=ranking.application_round,
        ) if applicant_dict["is_allocated"] and winner and winner.id == ranking.id else None

        final_applicants.append(applicant_dict)

    return final_applicants


@router.post("/lecturer/titles/{title_id}/allocations/{student_id}", status_code=201)
def approve_ranked_title_student(
    title_id: int,
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
):
    ensure_lecturer(current_user)
    # Read the score before the commit and lock below, so slow scoring does not hold
    # the lock and the checks after it still see the latest data.
    scores = {
        (item["student_id"], item["fyp_title_id"], item.get("application_round", 1)): item["allocation_score"]
        for item in generate_allocation(db=db, lecturer_user_id=current_user.id).get("candidate_scores", [])
    }
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    application_round = application_round_for(db, student_id, application_round)

    title = (
        db.query(FypTitle)
        .filter(
            FypTitle.id == title_id,
            FypTitle.lecturer_user_id == current_user.id,
        )
        .first()
    )
    if not title:
        raise HTTPException(status_code=404, detail="FYP title not found.")
    title_status = title.status.value if hasattr(title.status, "value") else str(title.status)
    if title_status != "approved":
        raise HTTPException(
            status_code=409,
            detail="Students can only be allocated to an approved FYP title.",
        )

    student = (
        db.query(User)
        .filter(User.id == student_id, User.role == UserRole.student)
        .first()
    )
    ranking = (
        db.query(StudentFypRanking)
        .filter(
            StudentFypRanking.student_id == student_id,
            StudentFypRanking.fyp_title_id == title_id,
            StudentFypRanking.application_round == application_round,
        )
        .first()
    )
    if not student or not ranking:
        raise HTTPException(
            status_code=404,
            detail="This student did not rank the selected FYP title.",
        )

    enforce_review_activity(db, "lecturer_ranking_review", student_id, application_round)
    if ranking.review_status == "Rejected":
        raise HTTPException(409, "This application has already been rejected.")
    if ranking.review_status == "Approved":
        raise HTTPException(409, "This application has already been approved.")
    if has_assigned_title(db, student_id):
        raise HTTPException(409, "This student already has an approved FYP title.")

    try:
        allocation = create_ranked_project_allocation(
            db,
            student=student,
            fyp_title=title,
            rank_position=ranking.rank_position,
            application_round=application_round,
        )
        lock_rankings_after_decision(db, user_scope(db, student.id), application_round=application_round)
        ranking.review_status = "Approved"
        ranking.reviewed_at = datetime.utcnow()
        ranking.decision_reason = "Approved by supervisor."
        ranking.approved_score = scores.get((student_id, title_id, application_round))
        close_other_applications(db, student.id, approved_ranking_id=ranking.id)
        db.commit()
        db.refresh(allocation)
    except PanelAllocationError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    return {
        "id": allocation.id,
        "student_id": allocation.student_user_id,
        "fyp_title_id": allocation.fyp_title_id,
        "supervisor_user_id": allocation.supervisor_user_id,
        "selected_rank": allocation.selected_rank,
        "project_title": allocation.project_title,
        "source_type": allocation.source_type,
        "application_round": application_round,
    }


@router.delete("/lecturer/titles/{title_id}/allocations/{student_id}")
def remove_ranked_title_student(
    title_id: int,
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
    allocation_id: int | None = None,
):
    ensure_lecturer(current_user)
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    lock_topic_registry(db)
    application_round = application_round_for(db, student_id, application_round)
    title = db.query(FypTitle).populate_existing().filter_by(
        id=title_id, lecturer_user_id=current_user.id,
    ).first()
    if not title:
        raise HTTPException(404, "FYP title not found.")
    allocation = db.query(StudentProjectAllocation).populate_existing().filter_by(
        student_user_id=student_id, fyp_title_id=title_id,
        supervisor_user_id=current_user.id, source_type="ranked_title", is_active=True,
    ).first()
    if not allocation:
        raise HTTPException(404, "This student is no longer assigned to this title.")
    if allocation_id is not None and allocation.id != allocation_id:
        raise HTTPException(409, "The assignment has changed. Refresh the applicant list.")
    rankings = db.query(StudentFypRanking).populate_existing().filter_by(student_id=student_id).all()
    ranking = confirmed_application_for_allocation(allocation, rankings, [])
    if not ranking or ranking.application_round != application_round or ranking.review_status != "Approved":
        raise HTTPException(409, "The assignment has changed. Refresh the applicant list.")
    enforce_review_activity(db, "lecturer_ranking_review", student_id, application_round)

    allocation.is_active = False
    ranking.review_status = "Pending"
    # Retain the fact that review started, so removal does not reopen ranking edits.
    ranking.reviewed_at = datetime.utcnow()
    ranking.decision_reason = "Approval removed by supervisor."
    ranking.approved_score = None
    db.flush()
    for choice in rankings:
        if (choice.application_round == application_round and choice.review_status == "Rejected"
                and decision_message(choice.decision_reason) == ASSIGNED_ELSEWHERE_REASON
                and getattr(choice.fyp_title, "status", None) == FypTitleStatus.approved
                and activity_state(db, "lecturer_ranking_review", student_id,
                                   application_round=choice.application_round)["can_submit"]):
            choice.review_status = "Pending"
            choice.reviewed_at = None
            choice.decision_reason = None
    title.allocated_count = db.query(StudentProjectAllocation).filter_by(
        fyp_title_id=title_id, is_active=True,
    ).count()
    lock_rankings_after_decision(db, user_scope(db, student_id), application_round=application_round)
    db.commit()
    return {"message": "Student removed from this title.", "student_id": student_id,
            "fyp_title_id": title_id, "application_round": application_round, "review_status": "Pending"}


@router.post("/lecturer/titles/{title_id}/applicants/{student_id}/reject")
def reject_ranked_title_student(
    title_id: int,
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    application_round: int | None = None,
):
    ensure_lecturer(current_user)
    refresh_application_deadlines(db)
    lock_policy_registry(db)
    application_round = application_round_for(db, student_id, application_round)
    title = db.query(FypTitle).filter(
        FypTitle.id == title_id,
        FypTitle.lecturer_user_id == current_user.id,
    ).first()
    if not title:
        raise HTTPException(status_code=404, detail="FYP title not found.")
    if title.status != "approved":
        raise HTTPException(status_code=409, detail="Only approved FYP titles can have application decisions.")

    # Use the allocation guard so a concurrent approval cannot be rejected.
    lock_topic_registry(db)
    ranking = db.query(StudentFypRanking).populate_existing().filter(
        StudentFypRanking.student_id == student_id,
        StudentFypRanking.fyp_title_id == title_id,
        StudentFypRanking.application_round == application_round,
    ).first()
    if not ranking:
        db.rollback()
        raise HTTPException(status_code=404, detail="This student did not rank the selected FYP title.")
    enforce_review_activity(db, "lecturer_ranking_review", student_id, application_round)
    if ranking.review_status == "Approved":
        raise HTTPException(409, "This application has already been approved and cannot be rejected.")
    allocation = db.query(StudentProjectAllocation).filter(
        StudentProjectAllocation.student_user_id == student_id,
        StudentProjectAllocation.is_active.is_(True),
    ).first()
    if allocation:
        db.rollback()
        raise HTTPException(status_code=409, detail="This student already has a confirmed FYP project allocation.")

    if ranking.review_status != "Rejected":
        ranking.review_status = "Rejected"
        ranking.reviewed_at = datetime.utcnow()
        ranking.decision_reason = "Rejected by supervisor."
    lock_rankings_after_decision(db, user_scope(db, student_id), application_round=application_round)
    db.commit()
    return {"message": "Student application rejected.", "student_id": student_id, "review_status": "Rejected"}

def get_authorized_applicant_document(
    title_id: int,
    student_id: int,
    document_id: int,
    db: Session,
    current_user: User,
):
    if get_role_value(current_user) != "lecturer":
        raise HTTPException(status_code=403, detail="Only lecturer can view applicant documents.")

    title_check = db.execute(
        text("""
            SELECT id, lecturer_user_id
            FROM fyp_titles
            WHERE id = :title_id
        """),
        {"title_id": title_id},
    ).mappings().first()

    if not title_check:
        raise HTTPException(status_code=404, detail="FYP title not found.")

    if int(title_check["lecturer_user_id"]) != int(current_user.id):
        raise HTTPException(status_code=403, detail="You can only view documents for your own title.")

    ranking_check = db.execute(
        text("""
            SELECT id
            FROM student_fyp_rankings
            WHERE fyp_title_id = :title_id
            AND student_id = :student_id
        """),
        {
            "title_id": title_id,
            "student_id": student_id,
        },
    ).mappings().first()

    if not ranking_check:
        raise HTTPException(status_code=403, detail="This student did not apply for this title.")

    document = db.execute(
        text("""
            SELECT id, original_filename, file_path, content_type
            FROM student_documents
            WHERE id = :document_id
            AND student_user_id = :student_id
        """),
        {
            "document_id": document_id,
            "student_id": student_id,
        },
    ).mappings().first()

    if not document:
        raise HTTPException(status_code=404, detail="Document not found.")

    return document


@router.get("/lecturer/titles/{title_id}/applicants/{student_id}/documents/{document_id}/view")
def view_applicant_document(
    title_id: int,
    student_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = get_authorized_applicant_document(
        title_id, student_id, document_id, db, current_user
    )

    return upload_response(
        document["file_path"], "student_documents",
        filename=document["original_filename"],
        media_type=document["content_type"] or "application/octet-stream",
        missing_detail="Document file missing from server.",
    )


@router.get("/lecturer/titles/{title_id}/applicants/{student_id}/documents/{document_id}/thumbnail")
def preview_applicant_document(
    title_id: int,
    student_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = get_authorized_applicant_document(
        title_id, student_id, document_id, db, current_user
    )
    return render_document_thumbnail(document["file_path"], document["original_filename"])


def render_document_thumbnail(file_path: str, original_filename: str):
    extension = os.path.splitext(original_filename)[1].lower()

    try:
        if extension == ".pdf":
            import pymupdf

            data = read_upload(file_path, "student_documents")
            with pymupdf.open(stream=data, filetype="pdf") as pdf:
                if not pdf.page_count:
                    raise ValueError("PDF has no pages")
                page = pdf[0]
                scale = min(
                    1.5,
                    260 / max(page.rect.width, 1),
                    360 / max(page.rect.height, 1),
                )
                thumbnail = page.get_pixmap(
                    matrix=pymupdf.Matrix(scale, scale), alpha=False
                ).tobytes("png")
        elif extension in {".png", ".jpg", ".jpeg"}:
            with Image.open(BytesIO(read_upload(file_path, "student_documents"))) as source:
                source.thumbnail((260, 360))
                preview = source.convert("RGB")
                buffer = BytesIO()
                preview.save(buffer, format="PNG")
                thumbnail = buffer.getvalue()
        else:
            raise HTTPException(status_code=415, detail="No image preview for this file type.")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Document file missing from server.") from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Could not preview this document.") from exc

    return Response(
        content=thumbnail,
        media_type="image/png",
        headers={"Cache-Control": "private, no-store"},
    )
