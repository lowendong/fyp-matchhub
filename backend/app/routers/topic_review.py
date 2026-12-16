from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.application import StudentFypRanking
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.topic_review import TopicClearance
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.fyp_title import FypTitleOut
from app.services.deadline_policy import lock_policy_registry
from app.services.topic_similarity import (
    TopicReviewError, assert_review_current, load_topics, lock_topic_registry,
    record_proposal_version, screen_topics, unavailable_snapshot,
)

router = APIRouter(prefix="/topic-review", tags=["Topic similarity review"])


def coordinator(user=Depends(get_current_user)):
    role = user.role.value if hasattr(user.role, "value") else user.role
    if role != "coordinator":
        raise HTTPException(403, "Only coordinators can review lecturer proposals.")
    return user


class ProposalDecision(BaseModel):
    content_hash: str
    review_token: str | None = None
    decision: Literal["approved", "rejected"]
    reason: str = Field(default="Approved after reviewing project scope.", max_length=4000)


def add_review_list_details(db: Session, result: dict) -> dict:
    approved = (
        db.query(FypTitle, User).join(User, User.id == FypTitle.lecturer_user_id)
        .filter(FypTitle.status == FypTitleStatus.approved)
        .order_by(FypTitle.reviewed_at.desc(), FypTitle.id.desc()).all()
    )
    lecturer_ids = {topic["lecturer_user_id"] for topic in result["topics"]}
    lecturer_ids.update(title.lecturer_user_id for title, _ in approved)
    profiles = {
        profile.user_id: profile for profile in db.query(LecturerProfile)
        .filter(LecturerProfile.user_id.in_(lecturer_ids)).all()
    }

    def staff_details(user_id):
        profile = profiles.get(user_id)
        return {"department": profile.department if profile else None,
                "staff_id": profile.staff_id if profile else None}

    return {
        **result,
        "topics": [{**topic, **staff_details(topic["lecturer_user_id"])} for topic in result["topics"]],
        "approved_topics": [{
            "key": f"lecturer:{title.id}", "id": title.id, "source": "lecturer", "status": "approved",
            "title": title.title, "description": title.description or "",
            "expected_outcome": title.expected_outcome or "",
            "lecturer_user_id": title.lecturer_user_id,
            "lecturer_name": f"{lecturer.first_name} {lecturer.last_name}".strip(),
            "submitted_at": title.submitted_at, "approved_at": title.reviewed_at,
            **staff_details(title.lecturer_user_id),
        } for title, lecturer in approved],
    }


@router.get("/coordinator")
def review_dashboard(user: User = Depends(coordinator), db: Session = Depends(get_db)):
    lock_topic_registry(db)
    try:
        result = add_review_list_details(db, screen_topics(db))
        db.commit()
        return result
    except TopicReviewError as exc:
        db.rollback()
        return add_review_list_details(db, unavailable_snapshot(db, "lecturer", None, exc))


@router.get("/published/{topic_key}")
def published_details(topic_key: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    role = user.role.value if hasattr(user.role, "value") else user.role
    if role not in {"coordinator", "lecturer"}:
        raise HTTPException(403, "Only coordinators and lecturers can view comparison details.")
    topic = next((t for t in load_topics(db) if t["key"] == topic_key and
                  ((t["source"] == "lecturer" and t["status"] == "approved") or
                   (t["source"] == "student" and t["status"] == "Approved" and t["allocated"]))), None)
    if not topic:
        raise HTTPException(404, "Published project not found.")
    # Share project scope and supervisor, excluding another student's profile or identity.
    return {k: topic[k] for k in ("key", "title", "source", "description", "expected_outcome", "lecturer_name", "status")}


@router.get("/coordinator/proposals/{title_id}", response_model=FypTitleOut)
def submitted_title_details(title_id: int, user: User = Depends(coordinator), db: Session = Depends(get_db)):
    title = db.get(FypTitle, title_id)
    if not title or title.status == FypTitleStatus.draft:
        raise HTTPException(404, "Submitted FYP title not found.")
    details = FypTitleOut.model_validate(title)
    lecturer = title.lecturer
    details.lecturer_name = f"{lecturer.first_name or ''} {lecturer.last_name or ''}".strip() if lecturer else None
    profile = db.query(LecturerProfile).filter(LecturerProfile.user_id == title.lecturer_user_id).first()
    details.department = profile.department if profile else None
    details.allocated_count = db.query(StudentProjectAllocation).filter(
        StudentProjectAllocation.fyp_title_id == title_id,
        StudentProjectAllocation.is_active.is_(True),
    ).count()
    return details


@router.delete("/coordinator/proposals/{title_id}")
def delete_approved_title(title_id: int, user: User = Depends(coordinator), db: Session = Depends(get_db)):
    lock_policy_registry(db)
    lock_topic_registry(db)

    title = db.get(FypTitle, title_id, populate_existing=True)
    if title is None:
        raise HTTPException(404, "FYP title not found.")
    if title.status != FypTitleStatus.approved:
        raise HTTPException(409, "This title is no longer approved. Refresh the title list.")

    rankings = db.query(StudentFypRanking).filter_by(fyp_title_id=title_id)
    active_allocation = db.query(StudentProjectAllocation.id).filter_by(fyp_title_id=title_id, is_active=True).first()
    if active_allocation or rankings.filter_by(review_status="Approved").first():
        raise HTTPException(409, "Resolve the confirmed student assignments before deleting this title.")

    now = datetime.now(timezone.utc)
    reason = "Approved title removed by the FYP coordinator."
    digest = record_proposal_version(db, "lecturer", title)
    title.status = FypTitleStatus.rejected
    title.reviewed_at = now
    title.rejection_reason = reason
    title.allocated_count = 0
    for ranking in rankings.filter_by(review_status="Pending").all():
        ranking.review_status = "Rejected"
        ranking.reviewed_at = now
        ranking.decision_reason = reason
    db.add(TopicClearance(topic_key=f"lecturer:{title_id}", content_hash=digest,
                          decision="rejected", reason=reason, reviewer_user_id=user.id))
    db.commit()
    return {"message": "Title returned to the lecturer's Draft section as Rejected."}


@router.post("/coordinator/proposals/{topic_key}")
def review_proposal(topic_key: str, payload: ProposalDecision, user: User = Depends(coordinator), db: Session = Depends(get_db)):
    if not topic_key.startswith("lecturer:"):
        raise HTTPException(403, "Student-owned proposals are reviewed directly by their supervising lecturer.")
    lock_topic_registry(db)
    try:
        topic = next((t for t in load_topics(db) if t["key"] == topic_key), None)
        if not topic or topic["status"] != "pending" or topic["content_hash"] != payload.content_hash:
            raise TopicReviewError("This proposal changed or is no longer pending. Refresh before reviewing it.")
        reason = payload.reason.strip()
        if payload.decision != "approved" and len(reason) < 3:
            raise TopicReviewError("Please provide a rejection reason.")
        if payload.decision == "approved":
            assert_review_current(db, topic_key, payload.content_hash, payload.review_token, "lecturer")
        row = db.get(FypTitle, topic["id"])
        row.status = {"approved": FypTitleStatus.approved, "rejected": FypTitleStatus.rejected}[payload.decision]
        row.reviewed_at = datetime.now(timezone.utc)
        row.rejection_reason = None if payload.decision == "approved" else reason
        db.add(TopicClearance(topic_key=topic_key, content_hash=topic["content_hash"],
                              decision=payload.decision, reason=reason or "Approved after reviewing project scope.", reviewer_user_id=user.id))
        db.commit()
        return {"message": "Lecturer proposal published." if payload.decision == "approved" else "Proposal decision saved.", "decision": payload.decision}
    except TopicReviewError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc
