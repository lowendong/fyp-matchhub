from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.topic_review import TopicClearance
from app.models.user import User
from app.routers.auth import get_current_user
from app.services.topic_similarity import (
    TopicReviewError, assert_review_current, load_topics, lock_topic_registry,
    screen_topics, unavailable_snapshot,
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
    decision: Literal["approved", "rejected", "revision"]
    reason: str = Field(default="Approved after reviewing project scope.", max_length=4000)


@router.get("/coordinator")
def review_dashboard(user: User = Depends(coordinator), db: Session = Depends(get_db)):
    lock_topic_registry(db)
    try:
        result = screen_topics(db)
        db.commit()
        return result
    except TopicReviewError as exc:
        db.rollback()
        return unavailable_snapshot(db, "lecturer", None, exc)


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
            raise TopicReviewError("Please provide a rejection or revision reason.")
        if payload.decision == "approved":
            assert_review_current(db, topic_key, payload.content_hash, payload.review_token, "lecturer")
        row = db.get(FypTitle, topic["id"])
        row.status = {"approved": FypTitleStatus.approved, "rejected": FypTitleStatus.rejected,
                      "revision": FypTitleStatus.revision_requested}[payload.decision]
        row.reviewed_at = datetime.now(timezone.utc)
        row.rejection_reason = None if payload.decision == "approved" else reason
        db.add(TopicClearance(topic_key=topic_key, content_hash=topic["content_hash"],
                              decision=payload.decision, reason=reason or "Approved after reviewing project scope.", reviewer_user_id=user.id))
        db.commit()
        return {"message": "Lecturer proposal published." if payload.decision == "approved" else "Proposal decision saved.", "decision": payload.decision}
    except TopicReviewError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc
