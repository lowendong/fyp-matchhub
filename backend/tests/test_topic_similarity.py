import json
import math
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base
from app.models.application import StudentOwnProposal
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.topic_review import TopicClearance, TopicEmbedding, TopicPairReview, TopicProposalVersion, TopicReviewGuard
from app.models.user import User, UserRole
from app.routers.application import review_own_proposal, submit_my_own_proposal, get_lecturer_own_proposals
from app.routers.topic_review import ProposalDecision, coordinator, review_dashboard, review_proposal, published_details
from app.schemas.application import OwnProposalCreateRequest, OwnProposalReviewRequest
from app.services.topic_review_schema import ensure_topic_status_schema
from app.services.panel_allocation_engine import PanelAllocationError, create_ranked_project_allocation
from app.services.topic_similarity import (
    TopicReviewError, assert_allocation_allowed, encode_proposals, load_topics,
    lock_topic_registry, model_version, screen_topics,
)


class TopicSimilarityTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        self.db = self.Session()
        self.coordinator = self.user("Coordinator", UserRole.coordinator)
        self.lecturer = self.user("Lecturer", UserRole.lecturer)
        self.student = self.user("Student", UserRole.student)
        self.db.add(TopicReviewGuard(id=1, revision=0))
        self.db.commit()
        self.settings = patch("app.services.topic_similarity.get_settings", return_value=SimpleNamespace(
            topic_similarity_model="test-model", topic_similarity_threshold=.50,
            topic_similarity_threshold_validated=False))
        self.settings.start()

    def tearDown(self):
        self.settings.stop()
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        user = User(first_name=name, last_name="Test", email=f"{name.lower()}@test.local", role=role,
                    password_hash="test", is_active=True)
        self.db.add(user)
        self.db.flush()
        return user

    def title(self, name, vector, quota=1):
        title = FypTitle(title=name, description="Project problem and scope", expected_outcome="Working prototype",
                         lecturer_user_id=self.lecturer.id, quota=quota, status=FypTitleStatus.pending)
        self.db.add(title)
        self.db.flush()
        self.cache(f"lecturer:{title.id}", vector)
        return title

    def proposal(self, name, vector, student=None, lecturer=None):
        row = StudentOwnProposal(title=name, description="Project problem and scope", expected_outcome="Working prototype",
                                 student_id=(student or self.student).id, lecturer_user_id=(lecturer or self.lecturer).id, status="Submitted")
        self.db.add(row)
        self.db.flush()
        self.cache(f"student:{row.id}", vector)
        return row

    def cache(self, key, vector):
        topic = next(t for t in load_topics(self.db) if t["key"] == key)
        vector = np.asarray(vector, dtype=float)
        vector /= np.linalg.norm(vector)
        self.db.merge(TopicEmbedding(topic_key=key, content_hash=topic["content_hash"],
                                    model_version=model_version(), embedding_json=json.dumps(vector.tolist())))
        self.db.flush()

    def current(self, key):
        source = key.split(":")[0]
        topic = screen_topics(self.db, source, topic_key=key)["topics"][0]
        self.db.commit()
        return topic

    def approve(self, key, snapshot=None):
        topic = snapshot or self.current(key)
        if key.startswith("lecturer:"):
            return review_proposal(key, ProposalDecision(content_hash=topic["content_hash"], review_token=topic["review_token"], decision="approved"), self.coordinator, self.db)
        row = self.db.get(StudentOwnProposal, topic["id"])
        lecturer = self.db.get(User, row.lecturer_user_id)
        return review_own_proposal(row.id, OwnProposalReviewRequest(status="Approved", content_hash=topic["content_hash"], review_token=topic["review_token"]), self.db, lecturer)

    def test_pending_lecturers_only_compare_published_lecturers_and_order_oldest_first(self):
        from datetime import datetime
        a = self.title("A", [1, 0]); a.status = FypTitleStatus.approved
        b = self.title("B", [1, 0]); b.submitted_at = datetime(2026, 9, 12)
        c = self.title("C", [1, 0]); c.submitted_at = datetime(2026, 9, 10)
        d = self.title("Draft", [1, 0]); d.status = FypTitleStatus.draft
        self.db.commit()
        result = screen_topics(self.db)
        self.assertEqual([t["title"] for t in result["topics"]], ["C", "B"])
        self.assertEqual([[m["title"] for m in t["matches"]] for t in result["topics"]], [["A"], ["A"]])
        self.assertNotIn("groups", result)

    def test_review_dashboard_includes_departments_and_separate_approved_titles(self):
        from datetime import datetime
        self.db.add(LecturerProfile(user_id=self.lecturer.id, department="Department of Software Engineering", staff_id="SE012"))
        other = self.user("AI Lecturer", UserRole.lecturer)
        self.db.add(LecturerProfile(user_id=other.id, department="Artificial Intelligence", staff_id="AI003"))
        pending = self.title("SE pending", [1, 0])
        published = self.title("AI approved", [1, 0])
        published.lecturer_user_id = other.id
        published.status = FypTitleStatus.approved
        published.reviewed_at = datetime(2026, 9, 29, 17, 47)
        self.title("Draft", [1, 0]).status = FypTitleStatus.draft
        self.title("Rejected", [1, 0]).status = FypTitleStatus.rejected
        self.db.commit()
        result = review_dashboard(self.coordinator, self.db)
        self.assertEqual([topic["key"] for topic in result["topics"]], [f"lecturer:{pending.id}"])
        self.assertEqual(result["topics"][0]["department"], "Department of Software Engineering")
        self.assertEqual(result["topics"][0]["staff_id"], "SE012")
        self.assertEqual([topic["title"] for topic in result["approved_topics"]], ["AI approved"])
        self.assertEqual(result["approved_topics"][0]["department"], "Artificial Intelligence")
        self.assertEqual(result["approved_topics"][0]["approved_at"], published.reviewed_at)
        self.approve(f"lecturer:{pending.id}", result["topics"][0])
        refreshed = review_dashboard(self.coordinator, self.db)
        self.assertEqual(refreshed["topics"], [])
        self.assertEqual({topic["title"] for topic in refreshed["approved_topics"]}, {"AI approved", "SE pending"})

    def test_approved_list_remains_available_when_screening_is_offline_or_department_is_missing(self):
        pending = self.title("Pending without profile", [1, 0])
        self.title("Published without profile", [1, 0]).status = FypTitleStatus.approved
        self.db.query(TopicEmbedding).delete()
        self.db.commit()
        with patch("app.services.topic_similarity.encode_proposals", side_effect=TopicReviewError("Model offline")):
            result = review_dashboard(self.coordinator, self.db)
        self.assertFalse(result["screening_available"])
        self.assertEqual(result["topics"][0]["key"], f"lecturer:{pending.id}")
        self.assertIsNone(result["topics"][0]["department"])
        self.assertIsNone(result["topics"][0]["review_token"])
        self.assertEqual(result["approved_topics"][0]["title"], "Published without profile")
        self.assertIsNone(result["approved_topics"][0]["department"])

    def test_all_matches_above_strict_threshold_no_top_k(self):
        candidate = self.title("Candidate", [1, 0])
        for index in range(8):
            self.title(f"Published {index}", [1, 0]).status = FypTitleStatus.approved
        boundary = self.title("Exactly 50 percent", [1, 0]); boundary.status = FypTitleStatus.approved
        # Store an exact boundary score; normalising sqrt(3) can round above .5.
        cached = self.db.query(TopicEmbedding).filter(TopicEmbedding.topic_key == f"lecturer:{boundary.id}").one()
        cached.embedding_json = json.dumps([.5, math.sqrt(3)/2])
        self.title("Unrelated", [0, 1]).status = FypTitleStatus.approved
        result = self.current(f"lecturer:{candidate.id}")
        self.assertEqual(len(result["matches"]), 8)
        self.assertTrue(all(m["score"] > .5 for m in result["matches"]))

    def test_coordinator_project_details_returns_full_saved_submission_and_active_quota(self):
        from app.db import get_db
        from app.routers.auth import get_current_user
        from app.routers.topic_review import router
        title = self.title("Full lecturer submission", [1, 0], quota=4)
        title.required_skills = "Python, SQL"
        title.preferred_skills = "React; Data Analysis"
        title.potential_collaborator = "UM Digital Library"
        title.prerequisite_courses = "Database; Software Engineering"
        title.tools = "MySQL\nFastAPI"
        title.allocated_count = 99  # The response must use current active allocations.
        self.db.add(LecturerProfile(user_id=self.lecturer.id, department="Artificial Intelligence"))
        inactive_student = self.user("Former Student", UserRole.student)
        for student, active in [(self.student, True), (inactive_student, False)]:
            self.db.add(StudentProjectAllocation(student_user_id=student.id, source_type="ranked_title",
                fyp_title_id=title.id, supervisor_user_id=self.lecturer.id, project_title=title.title, is_active=active))
        self.db.commit()
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.coordinator
        with patch("app.services.topic_similarity.encode_proposals", side_effect=AssertionError("Details must not require screening")), TestClient(app) as client:
            for status in [FypTitleStatus.pending, FypTitleStatus.approved, FypTitleStatus.rejected, FypTitleStatus.revision_requested]:
                title.status = status
                self.db.commit()
                response = client.get(f"/api/topic-review/coordinator/proposals/{title.id}")
                self.assertEqual(response.status_code, 200, response.text)
                details = response.json()
                self.assertEqual(details["status"], status.value)
                for field in ["title", "required_skills", "preferred_skills", "potential_collaborator", "tools", "prerequisite_courses", "description", "expected_outcome", "quota"]:
                    self.assertEqual(details[field], getattr(title, field))
                self.assertEqual(details["department"], "Artificial Intelligence")
                self.assertEqual(details["lecturer_name"], "Lecturer Test")
                self.assertEqual(details["allocated_count"], 1)
                self.assertEqual(details["student_names"], [])
                self.assertNotIn("review_token", details)
                self.assertEqual(title.allocated_count, 99, "Viewing details must not change the saved title.")
        self.assertEqual(self.db.query(TopicClearance).count(), 0)

    def test_coordinator_project_details_blocks_other_roles_drafts_and_missing_titles(self):
        from app.db import get_db
        from app.routers.auth import get_current_user
        from app.routers.topic_review import router
        title = self.title("Submitted", [1, 0])
        draft = self.title("Private draft", [1, 0])
        draft.status = FypTitleStatus.draft
        self.db.commit()
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: self.db
        with TestClient(app) as client:
            for user in [self.lecturer, self.student, self.user("Collaborator", UserRole.collaborator)]:
                app.dependency_overrides[get_current_user] = lambda: user
                self.assertEqual(client.get(f"/api/topic-review/coordinator/proposals/{title.id}").status_code, 403)
            app.dependency_overrides[get_current_user] = lambda: self.coordinator
            self.assertEqual(client.get(f"/api/topic-review/coordinator/proposals/{draft.id}").status_code, 404)
            self.assertEqual(client.get("/api/topic-review/coordinator/proposals/999999").status_code, 404)

    def test_approval_publishes_despite_advisory_match_without_pair_decisions(self):
        self.title("Published", [1, 0]).status = FypTitleStatus.approved
        candidate = self.title("Candidate", [1, 0]); self.db.commit()
        self.approve(f"lecturer:{candidate.id}")
        self.assertEqual(candidate.status, FypTitleStatus.approved)
        self.assertEqual(self.db.query(TopicPairReview).count(), 0)
        self.assertEqual(self.db.query(TopicClearance).count(), 1)

    def test_publication_invalidates_previous_review_and_refresh_adds_match(self):
        a=self.title("A", [1, 0]); b=self.title("B", [1, 0]); self.db.commit()
        old=self.current(f"lecturer:{b.id}")
        self.assertEqual(old["matches"], [])
        self.approve(f"lecturer:{a.id}")
        with self.assertRaises(HTTPException) as caught:
            self.approve(f"lecturer:{b.id}", old)
        self.assertEqual(caught.exception.status_code, 409)
        self.assertEqual(b.status, FypTitleStatus.pending)
        fresh=self.current(f"lecturer:{b.id}")
        self.assertEqual([m["title"] for m in fresh["matches"]], ["A"])
        self.approve(f"lecturer:{b.id}", fresh)

    def test_student_lecturer_approval_directly_allocates_and_cross_lecturer_check(self):
        other = self.user("OtherLecturer", UserRole.lecturer)
        other_student = self.user("OtherStudent", UserRole.student)
        a = self.proposal("Student A", [1, 0])
        b = self.proposal("Student B", [1, 0], other_student, other)
        self.title("Published lecturer", [1, 0]).status=FypTitleStatus.approved
        self.db.commit()
        old=self.current(f"student:{b.id}")
        self.approve(f"student:{a.id}")
        self.assertEqual(a.status, "Approved")
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        with self.assertRaises(HTTPException): self.approve(f"student:{b.id}", old)
        fresh=self.current(f"student:{b.id}")
        self.assertEqual({m["title"] for m in fresh["matches"]}, {"Student A", "Published lecturer"})
        self.approve(f"student:{b.id}", fresh)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 2)

    def test_pending_and_unallocated_student_proposals_are_not_references(self):
        a=self.proposal("Pending A", [1, 0])
        b=self.proposal("Approved but unallocated", [1, 0], self.user("OtherStudent", UserRole.student)); b.status="Approved"
        self.db.commit()
        self.assertEqual(self.current(f"student:{a.id}")["matches"], [])
        self.assertEqual(screen_topics(self.db)["topics"], [])

    def test_lecturer_inbox_scope_and_published_details_authorization(self):
        a=self.proposal("A", [1, 0])
        self.proposal("Other lecturer pending", [1, 0], self.user("OtherStudent", UserRole.student), self.user("OtherLecturer", UserRole.lecturer))
        published=self.title("Published", [1, 0]); published.status=FypTitleStatus.approved
        self.db.commit()
        inbox=get_lecturer_own_proposals(self.db, self.lecturer)
        self.assertEqual([row["title"] for row in inbox], ["A"])
        self.assertEqual(inbox[0]["similarity_review"]["matches"][0]["title"], "Published")
        detail=published_details(f"lecturer:{published.id}", self.lecturer, self.db)
        self.assertEqual(detail["expected_outcome"], "Working prototype")
        self.assertNotIn("student_id", detail)
        with self.assertRaises(HTTPException): published_details(f"student:{a.id}", self.lecturer, self.db)
        with self.assertRaises(HTTPException): published_details(f"lecturer:{published.id}", self.student, self.db)

    def test_coordinator_cannot_review_student_and_other_lecturer_cannot_approve(self):
        a=self.proposal("A", [1, 0]); self.db.commit()
        current=self.current(f"student:{a.id}")
        with self.assertRaises(HTTPException) as caught:
            review_proposal(current["key"], ProposalDecision(content_hash=current["content_hash"], decision="approved"), self.coordinator, self.db)
        self.assertEqual(caught.exception.status_code, 403)
        other=self.user("OtherLecturer", UserRole.lecturer); self.db.commit()
        with self.assertRaises(HTTPException) as caught:
            review_own_proposal(a.id, OwnProposalReviewRequest(status="Approved", content_hash=current["content_hash"], review_token=current["review_token"]), self.db, other)
        self.assertEqual(caught.exception.status_code, 404)
        self.db.rollback()

    def test_coordinator_revision_action_is_rejected_without_changing_the_title(self):
        from app.db import get_db
        from app.routers.auth import get_current_user
        from app.routers.topic_review import router

        title = self.title("Pending proposal", [1, 0])
        self.db.commit()
        current = self.current(f"lecturer:{title.id}")
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.coordinator
        with TestClient(app) as client:
            response = client.post(f"/api/topic-review/coordinator/proposals/lecturer:{title.id}", json={
                "content_hash": current["content_hash"], "review_token": current["review_token"],
                "decision": "revision", "reason": "Request a revision",
            })
        self.assertEqual(response.status_code, 422, response.text)
        self.assertTrue(any(error["loc"][-1] == "decision" for error in response.json()["detail"]))
        self.db.refresh(title)
        self.assertEqual(title.status, FypTitleStatus.pending)
        self.assertEqual(self.db.query(TopicClearance).count(), 0)

    def test_coordinator_can_reject_pending_titles_without_a_reason(self):
        from app.db import get_db
        from app.routers.auth import get_current_user
        from app.routers.fyp_titles import router as title_router
        from app.routers.topic_review import router as topic_router

        app = FastAPI()
        app.include_router(topic_router, prefix="/api")
        app.include_router(title_router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.coordinator
        with TestClient(app) as client:
            for label, fields in (("omitted", {}), ("blank", {"reason": "  "}), ("null", {"reason": None})):
                with self.subTest(reason=label):
                    title = self.title(f"Pending title with {label} reason", [1, 0])
                    self.db.commit()
                    key = f"lecturer:{title.id}"
                    topic = self.current(key)
                    response = client.post(f"/api/topic-review/coordinator/proposals/{key}", json={
                        "content_hash": topic["content_hash"], "decision": "rejected", **fields,
                    })
                    self.assertEqual(response.status_code, 200, response.text)
                    self.assertEqual(response.json()["decision"], "rejected")
                    self.db.refresh(title)
                    self.assertEqual(title.status, FypTitleStatus.rejected)
                    self.assertIsNone(title.rejection_reason)
                    audit = self.db.query(TopicClearance).filter_by(topic_key=key).one()
                    self.assertEqual((audit.decision, audit.reason, audit.reviewer_user_id),
                                     ("rejected", "", self.coordinator.id))

            legacy = self.title("Pending title for legacy rejection", [1, 0])
            self.db.commit()
            response = client.post(f"/api/fyp-titles/coordinator/{legacy.id}/reject")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["status"], "rejected")
            self.assertIsNone(response.json()["rejection_reason"])

    def test_missing_or_changed_content_token_prevents_approval(self):
        a=self.title("A", [1, 0]); self.db.commit()
        old=self.current(f"lecturer:{a.id}")
        a.expected_outcome="Changed contribution"; self.db.flush(); self.cache(f"lecturer:{a.id}", [1, 0]); self.db.commit()
        with self.assertRaises(HTTPException): self.approve(f"lecturer:{a.id}", old)
        self.assertEqual(a.status, FypTitleStatus.pending)
        fresh=self.current(f"lecturer:{a.id}"); fresh["review_token"]=None
        with self.assertRaises(HTTPException): self.approve(f"lecturer:{a.id}", fresh)
        self.assertEqual(self.db.query(TopicProposalVersion).count(), 2)

    def test_model_failure_shows_unavailable_and_blocks_approval_but_allows_reject(self):
        a=self.title("A", [1, 0]); self.db.query(TopicEmbedding).delete(); self.db.commit()
        with patch("app.services.topic_similarity.encode_proposals", side_effect=TopicReviewError("Model offline")):
            result=review_dashboard(self.coordinator, self.db)
            self.assertFalse(result["screening_available"])
            self.assertIsNone(result["topics"][0]["review_token"])
            with self.assertRaises(HTTPException): self.approve(f"lecturer:{a.id}", result["topics"][0])
            review_proposal(f"lecturer:{a.id}", ProposalDecision(content_hash=result["topics"][0]["content_hash"], decision="rejected", reason="Scope unsuitable"), self.coordinator, self.db)
        self.assertEqual(a.status, FypTitleStatus.rejected)

    def test_missing_expected_outcome_blocks_approval(self):
        a=self.title("A", [1, 0]); a.expected_outcome=None; self.db.flush(); self.cache(f"lecturer:{a.id}", [1, 0]); self.db.commit()
        with self.assertRaises(HTTPException): self.approve(f"lecturer:{a.id}")

    def test_ranked_title_accepts_students_until_its_quota_is_full(self):
        a=self.title("A", [1, 0], quota=2); a.status=FypTitleStatus.approved; self.db.commit()
        create_ranked_project_allocation(self.db, self.student, a, 1); self.db.commit()
        other=self.user("OtherStudent", UserRole.student); self.db.commit()
        create_ranked_project_allocation(self.db, other, a, 1); self.db.commit()
        third=self.user("ThirdStudent", UserRole.student); self.db.commit()
        with self.assertRaises(PanelAllocationError): create_ranked_project_allocation(self.db, third, a, 1)
        self.db.rollback()
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 2)
        self.assertEqual(self.db.query(TopicClearance).count(), 0)

    def test_unapproved_cannot_allocate_and_student_cannot_have_two_projects(self):
        a=self.title("A", [1, 0]); self.db.commit()
        with self.assertRaises(PanelAllocationError): create_ranked_project_allocation(self.db, self.student, a, 1)
        self.db.rollback()
        a.status=FypTitleStatus.approved; self.db.commit()
        create_ranked_project_allocation(self.db, self.student, a, 1); self.db.commit()
        b=self.proposal("Own", [0, 1]); self.db.commit()
        with self.assertRaises(HTTPException): self.approve(f"student:{b.id}")
        self.assertEqual(b.status, "Submitted")
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)

    def test_concurrent_student_approvals_force_second_review_refresh(self):
        with tempfile.TemporaryDirectory() as directory:
            engine=create_engine(f"sqlite:///{Path(directory)/'approvals.db'}", connect_args={"timeout":10})
            Base.metadata.create_all(engine); sessions=sessionmaker(bind=engine, autoflush=False)
            with sessions() as db:
                db.add(TopicReviewGuard(id=1,revision=0))
                lecturers=[User(first_name=f"L{i}",last_name="T",email=f"l{i}@parallel.test",role=UserRole.lecturer,password_hash="test") for i in range(2)]
                students=[User(first_name=f"S{i}",last_name="T",email=f"s{i}@parallel.test",role=UserRole.student,password_hash="test") for i in range(2)]
                db.add_all(lecturers+students); db.flush()
                rows=[StudentOwnProposal(student_id=students[i].id,lecturer_user_id=lecturers[i].id,title=f"Topic{i}",description="Scope",expected_outcome="Prototype",status="Submitted") for i in range(2)]
                db.add_all(rows); db.flush()
                for topic in load_topics(db): db.add(TopicEmbedding(topic_key=topic["key"],content_hash=topic["content_hash"],model_version=model_version(),embedding_json="[1.0,0.0]"))
                db.flush(); snapshots=screen_topics(db,"student")["topics"]
                arguments=[(rows[i].id,lecturers[i].id,snapshots[i]) for i in range(2)]; db.commit()
            barrier=threading.Barrier(2)
            def approve(argument):
                row_id, lecturer_id, topic=argument
                with sessions() as db:
                    lecturer=db.get(User,lecturer_id); barrier.wait(timeout=5)
                    try:
                        review_own_proposal(row_id,OwnProposalReviewRequest(status="Approved",content_hash=topic["content_hash"],review_token=topic["review_token"]),db,lecturer)
                        return "approved"
                    except HTTPException as exc:
                        db.rollback(); self.assertEqual(exc.status_code,409); return "refresh"
            try:
                with ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(approve,arguments))
                self.assertEqual(sorted(results),["approved","refresh"])
                with sessions() as db: self.assertEqual(db.query(StudentProjectAllocation).count(),1)
            finally: engine.dispose()

    def test_http_coordinator_and_lecturer_payloads_and_legacy_approval(self):
        from app.db import get_db
        from app.routers.auth import get_current_user
        from app.routers.topic_review import router as topic_router
        from app.routers.application import router as application_router
        from app.routers.fyp_titles import router as title_router
        a=self.title("HTTP lecturer topic",[1,0])
        b=self.proposal("HTTP student topic",[1,0]); self.db.commit()
        app=FastAPI(); app.include_router(topic_router,prefix="/api"); app.include_router(application_router,prefix="/api"); app.include_router(title_router,prefix="/api")
        app.dependency_overrides[get_db]=lambda:self.db
        app.dependency_overrides[get_current_user]=lambda:self.coordinator
        with TestClient(app) as client:
            response=client.get("/api/topic-review/coordinator"); self.assertEqual(response.status_code,200)
            topic=response.json()["topics"][0]
            payload={"content_hash":topic["content_hash"],"review_token":topic["review_token"],"decision":"approved"}
            # Legacy approval cannot bypass screening and accepts the same typed review.
            response=client.post(f"/api/fyp-titles/coordinator/{a.id}/approve")
            self.assertEqual(response.status_code,409); self.db.rollback()
            response=client.post(f"/api/fyp-titles/coordinator/{a.id}/approve",json=payload)
            self.assertEqual(response.status_code,200,response.text)
            app.dependency_overrides[get_current_user]=lambda:self.lecturer
            response=client.get("/api/applications/lecturer/own-proposals")
            self.assertEqual(response.status_code,200,response.text)
            review=response.json()[0]["similarity_review"]
            self.assertEqual(review["matches"][0]["title"],"HTTP lecturer topic")
            response=client.patch(f"/api/applications/lecturer/own-proposals/{b.id}",json={"status":"Approved","content_hash":review["content_hash"],"review_token":review["review_token"]})
            self.assertEqual(response.status_code,200,response.text); self.assertEqual(response.json()["status"],"Approved")
            response=client.get(f"/api/topic-review/published/student:{b.id}")
            self.assertEqual(response.status_code,200); self.assertNotIn("student_id",response.json())
            self.assertEqual(self.db.query(StudentProjectAllocation).count(),1)

    def test_mysql_status_extension_preserves_existing_values_and_default(self):
        engine = MagicMock()
        engine.dialect.name = "mysql"
        status = {"name": "status", "type": SimpleNamespace(enums=["draft", "pending", "approved", "rejected"]), "nullable": False, "default": "draft"}
        with patch("app.services.topic_review_schema.inspect") as inspect:
            inspect.return_value.get_columns.return_value = [status]
            ensure_topic_status_schema(engine)
        sql = str(engine.begin.return_value.__enter__.return_value.execute.call_args.args[0])
        self.assertIn("'draft','pending','approved','rejected','revision_requested'", sql)
        self.assertIn("NOT NULL DEFAULT 'draft'", sql)

    def test_mysql_status_extension_is_idempotent(self):
        engine = MagicMock()
        engine.dialect.name = "mysql"
        with patch("app.services.topic_review_schema.inspect") as inspect:
            inspect.return_value.get_columns.return_value = [{"name": "status", "type": SimpleNamespace(enums=["draft", "revision_requested"])}]
            ensure_topic_status_schema(engine)
        engine.begin.assert_not_called()

    def test_long_combined_text_keeps_final_outcome_in_chunks(self):
        observed = []
        class Tokenizer:
            def num_special_tokens_to_add(self, pair=False): return 2
            def encode(self, text, add_special_tokens=False, **kwargs): return text.split()
            def decode(self, tokens, skip_special_tokens=True): return " ".join(tokens)
        class Model:
            tokenizer = Tokenizer()
            max_seq_length = 5
            def encode(self, chunks, **kwargs):
                observed.extend(chunks)
                return np.array([[1., index + 1.] for index, _ in enumerate(chunks)])
        with patch("app.services.topic_similarity.get_topic_model", return_value=Model()):
            vector = encode_proposals(["Title A Description B C D Expected outcome final-contribution"])
        self.assertIn("final-contribution", " ".join(observed))
        self.assertAlmostEqual(float(np.linalg.norm(vector[0])), 1.)

    def test_concurrent_allocation_requests_respect_available_quota(self):
        with tempfile.TemporaryDirectory() as directory:
            engine = create_engine(f"sqlite:///{Path(directory) / 'concurrency.db'}", connect_args={"timeout": 10})
            Base.metadata.create_all(engine)
            sessions = sessionmaker(bind=engine, autoflush=False)
            with sessions() as db:
                lecturer = User(first_name="L", last_name="T", email="l@concurrent.test", role=UserRole.lecturer, password_hash="test")
                students = [User(first_name=f"S{i}", last_name="T", email=f"s{i}@concurrent.test", role=UserRole.student, password_hash="test") for i in range(2)]
                db.add_all([lecturer, *students, TopicReviewGuard(id=1, revision=0)])
                db.flush()
                title = FypTitle(lecturer_user_id=lecturer.id, title="Concurrent project", description="Scope", expected_outcome="Prototype", quota=2, status=FypTitleStatus.approved)
                db.add(title)
                db.flush()
                topic = load_topics(db)[0]
                db.add_all([TopicClearance(topic_key=topic["key"], content_hash=topic["content_hash"], decision="approved", reason="Reviewed", reviewer_user_id=lecturer.id),
                            TopicEmbedding(topic_key=topic["key"], content_hash=topic["content_hash"], model_version=model_version(), embedding_json="[1.0,0.0]")])
                title_id, student_ids = title.id, [s.id for s in students]
                db.commit()
            barrier = threading.Barrier(2)
            def allocate(student_id):
                with sessions() as db:
                    student, title = db.get(User, student_id), db.get(FypTitle, title_id)
                    barrier.wait(timeout=5)
                    try:
                        create_ranked_project_allocation(db, student, title, 1)
                        db.commit()
                        return "allocated"
                    except PanelAllocationError:
                        db.rollback()
                        return "blocked"
            try:
                with ThreadPoolExecutor(max_workers=2) as pool:
                    results = list(pool.map(allocate, student_ids))
                self.assertEqual(sorted(results), ["allocated", "allocated"])
                with sessions() as db:
                    self.assertEqual(db.query(StudentProjectAllocation).count(), 2)
            finally:
                engine.dispose()


if __name__ == "__main__":
    unittest.main()
