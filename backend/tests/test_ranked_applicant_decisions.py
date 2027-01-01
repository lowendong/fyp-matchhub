import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.academic_submission import AcademicProjectSubmission
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineEvent
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.user import User, UserRole
from app.routers.application import router
from app.routers.auth import get_current_user
from app.services.allocation_engine import fetch_allocation_data
from app.services.application_schema import ensure_ranking_review_schema
from app.services.deadline_policy import ASSIGNED_ELSEWHERE_REASON, has_assigned_title, policy_key, ranking_locked


class RankedApplicantDecisionsTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.lecturer = self.user("Lecturer", UserRole.lecturer)
        self.other_lecturer = self.user("Other", UserRole.lecturer)
        self.student = self.user("Applicant", UserRole.student)
        self.other_student = self.user("Waiting", UserRole.student)
        self.title = self.title_for(self.lecturer, "Campus AR guide")
        self.other_title = self.title_for(self.other_lecturer, "Library planner")
        self.ranking = self.rank(self.student, self.title, 1)
        self.other_choice = self.rank(self.student, self.other_title, 2)
        self.rank(self.other_student, self.title, 1)
        self.db.commit()
        # Decisions need a closed ranking window and an open review window.
        self.closed_ranking_deadline()
        self.review_deadline(datetime(2099, 1, 1, tzinfo=timezone.utc), opens=datetime(2020, 1, 2, tzinfo=timezone.utc))

        self.actor = self.lecturer
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = TestClient(app)
        scores = patch("app.routers.application.generate_allocation", return_value={"candidate_scores": []})
        scores.start()
        self.addCleanup(scores.stop)
        # Topic clearance is tested separately; retain real allocation and quota checks.
        clearance = patch("app.services.panel_allocation_engine.assert_allocation_allowed")
        clearance.start()
        self.addCleanup(clearance.stop)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        user = User(first_name=name, last_name="Test", email=f"{name}@test.local", password_hash="test", role=role)
        self.db.add(user)
        self.db.flush()
        return user

    def title_for(self, lecturer, title):
        project = FypTitle(lecturer_user_id=lecturer.id, title=title, status=FypTitleStatus.approved, quota=1)
        self.db.add(project)
        self.db.flush()
        return project

    def rank(self, student, title, position):
        ranking = StudentFypRanking(student_id=student.id, fyp_title_id=title.id, rank_position=position)
        self.db.add(ranking)
        self.db.flush()
        return ranking

    def decision_url(self, action, student=None, title=None):
        student = student or self.student
        title = title or self.title
        if action == "approve":
            return f"/api/applications/lecturer/titles/{title.id}/allocations/{student.id}"
        return f"/api/applications/lecturer/titles/{title.id}/applicants/{student.id}/reject"

    def applicants(self):
        response = self.client.get(f"/api/applications/lecturer/titles/{self.title.id}/applicants")
        self.assertEqual(response.status_code, 200)
        return {item["student_id"]: item for item in response.json()}

    def allocation(self, title, active=True):
        allocation = StudentProjectAllocation(
            student_user_id=self.student.id, supervisor_user_id=title.lecturer_user_id,
            source_type="ranked_title", fyp_title_id=title.id, project_title=title.title, is_active=active,
        )
        self.db.add(allocation)
        self.db.commit()
        return allocation

    def test_rejection_persists_keeps_preferences_and_excludes_only_rejected_pair(self):
        response = self.client.post(self.decision_url("reject"))
        self.assertEqual(response.status_code, 200)
        self.db.expire_all()
        self.assertEqual(self.ranking.review_status, "Rejected")
        self.assertEqual(self.ranking.decision_reason, "Rejected by supervisor.")
        self.assertIsNotNone(self.ranking.reviewed_at)
        self.assertEqual(self.other_choice.review_status, "Pending")
        self.assertEqual(self.db.query(StudentFypRanking).filter_by(student_id=self.student.id).count(), 2)
        self.assertEqual(self.applicants()[self.student.id]["review_status"], "Rejected")
        eligible = {(row["student_id"], row["fyp_title_id"]) for row in fetch_allocation_data(self.db)}
        self.assertNotIn((self.student.id, self.title.id), eligible)
        self.assertIn((self.student.id, self.other_title.id), eligible)
        self.assertIn((self.other_student.id, self.title.id), eligible)
        reviewed_at = self.ranking.reviewed_at
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 200)
        self.db.refresh(self.ranking)
        self.assertEqual(self.ranking.reviewed_at, reviewed_at)

    def test_approve_confirms_allocation_and_cannot_exceed_quota(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.db.refresh(self.ranking)
        self.assertEqual(self.ranking.review_status, "Approved")
        self.assertEqual(self.ranking.decision_reason, "Approved by supervisor.")
        self.assertIsNotNone(self.ranking.reviewed_at)
        row = self.applicants()[self.student.id]
        self.assertTrue(row["is_allocated"])
        self.assertFalse(row["is_allocated_elsewhere"])
        response = self.client.post(self.decision_url("approve", self.other_student))
        self.assertEqual(response.status_code, 409)
        self.assertIn("quota", response.json()["detail"])
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        # Rejection is still available when every project place is filled.
        self.assertEqual(self.client.post(self.decision_url("reject", self.other_student)).status_code, 200)

    def test_rejected_application_cannot_be_approved(self):
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 200)
        response = self.client.post(self.decision_url("approve"))
        self.assertEqual(response.status_code, 409)
        self.assertIn("rejected", response.json()["detail"])
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 0)

    def test_other_lecturers_allocation_is_visible_and_blocks_both_decisions(self):
        self.allocation(self.other_title)
        row = self.applicants()[self.student.id]
        self.assertFalse(row["is_allocated"])
        self.assertTrue(row["is_allocated_elsewhere"])
        self.assertEqual(row["allocated_supervisor_id"], self.other_lecturer.id)
        for action in ("approve", "reject"):
            with self.subTest(action=action):
                self.assertEqual(self.client.post(self.decision_url(action)).status_code, 409)
        self.db.refresh(self.ranking)
        self.assertEqual(self.ranking.review_status, "Rejected")
        self.assertEqual(self.ranking.decision_reason, ASSIGNED_ELSEWHERE_REASON)
        self.db.refresh(self.other_choice)
        self.assertEqual(self.other_choice.review_status, "Approved")

    def test_confirmed_current_project_cannot_be_rejected(self):
        self.allocation(self.title)
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 409)
        self.assertTrue(self.applicants()[self.student.id]["is_allocated"])

    def test_rejected_previous_round_for_same_allocated_title_is_not_assigned_elsewhere(self):
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 200)
        self.db.refresh(self.ranking)
        rejected_at = self.ranking.reviewed_at
        rejection_reason = self.ranking.decision_reason
        winning_ranking = StudentFypRanking(
            student_id=self.student.id, fyp_title_id=self.title.id,
            rank_position=1, application_round=2, review_status="Approved",
            decision_reason="Approved by supervising lecturer.",
        )
        self.db.add(winning_ranking)
        allocation = self.allocation(self.title)
        allocation.source_reference = "Round 2 · Ranked title · Choice 1 allocated"
        allocation.selected_rank = 1
        self.db.commit()

        response = self.client.get(f"/api/applications/lecturer/titles/{self.title.id}/applicants")
        self.assertEqual(response.status_code, 200, response.text)
        rows = {row["ranking_id"]: row for row in response.json()}
        historical = rows[self.ranking.id]
        self.assertEqual(historical["review_status"], "Rejected")
        self.assertEqual(historical["decision_reason"], rejection_reason)
        self.assertFalse(historical["is_allocated"])
        self.assertFalse(historical["is_allocated_elsewhere"])
        self.assertTrue(rows[winning_ranking.id]["is_allocated"])
        self.assertFalse(rows[winning_ranking.id]["is_allocated_elsewhere"])
        self.db.refresh(self.ranking)
        self.assertEqual(self.ranking.reviewed_at, rejected_at)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        self.db.refresh(allocation)
        self.assertEqual(allocation.fyp_title_id, self.title.id)
        self.assertTrue(allocation.is_active)

    def test_own_proposal_allocation_also_marks_student_unavailable(self):
        proposal = StudentOwnProposal(
            student_id=self.student.id, lecturer_user_id=self.other_lecturer.id, title="Own project", status="Approved",
        )
        self.db.add(proposal)
        self.db.flush()
        self.db.add(StudentProjectAllocation(
            student_user_id=self.student.id, supervisor_user_id=self.other_lecturer.id,
            source_type="own_proposal", own_proposal_id=proposal.id, project_title=proposal.title, is_active=True,
        ))
        self.db.commit()
        self.assertTrue(self.applicants()[self.student.id]["is_allocated_elsewhere"])
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 409)

    def test_inactive_allocation_does_not_grey_student(self):
        self.allocation(self.other_title, active=False)
        row = self.applicants()[self.student.id]
        self.assertFalse(row["is_allocated"])
        self.assertFalse(row["is_allocated_elsewhere"])
        self.assertIsNone(row["allocated_supervisor_id"])

    def test_only_title_owner_can_review_and_student_must_have_ranked_title(self):
        for actor in (self.student, self.other_lecturer):
            self.actor = actor
            for action in ("approve", "reject"):
                with self.subTest(actor=actor.id, action=action):
                    self.assertIn(self.client.post(self.decision_url(action)).status_code, (403, 404))
        self.actor = self.lecturer
        self.db.delete(self.ranking)
        self.db.commit()
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 404)

    def test_pending_project_cannot_be_reviewed(self):
        self.title.status = FypTitleStatus.pending
        self.db.commit()
        for action in ("approve", "reject"):
            self.assertEqual(self.client.post(self.decision_url(action)).status_code, 409)

    def test_applicant_profiles_and_documents_are_preserved(self):
        self.db.add(StudentProfile(user_id=self.student.id, full_name="Profile name", cgpa=3.7, technical_skills="React"))
        self.db.add(StudentDocument(
            student_user_id=self.student.id, original_filename="CV.pdf", stored_filename="CV.pdf",
            file_path="test/CV.pdf", size_bytes=1,
        ))
        self.db.commit()
        row = self.applicants()[self.student.id]
        self.assertEqual(row["student_name"], "Profile name")
        self.assertEqual(row["cgpa"], 3.7)
        self.assertEqual(row["technical_skills"], "React")
        self.assertIn("::CV.pdf", row["uploaded_documents"])
        self.assertEqual(len(self.applicants()), 2)

    def closed_ranking_deadline(self, application_round=1):
        self.db.add(DeadlineEvent(
            title="Student ranking", activity_id="student_ranking", application_round=application_round,
            policy_key=policy_key("student_ranking", 0, application_round),
            opens_at=datetime(2020, 1, 1, tzinfo=timezone.utc), closes_at=datetime(2020, 1, 2, tzinfo=timezone.utc),
        ))
        self.db.commit()

    def review_deadline(self, closes, *, opens=None, application_round=1, scope=None):
        # Replace the default window from setUp when a test needs its own times.
        self.db.query(DeadlineEvent).filter_by(
            policy_key=policy_key("lecturer_ranking_review", scope or 0, application_round),
        ).delete()
        event = DeadlineEvent(
            title="Lecturer review", activity_id="lecturer_ranking_review",
            application_round=application_round, academic_period_id=scope,
            policy_key=policy_key("lecturer_ranking_review", scope or 0, application_round),
            opens_at=opens or closes - timedelta(days=1), closes_at=closes,
        )
        self.db.add(event)
        self.db.commit()
        return event

    def test_remove_releases_place_and_restores_student_choices_for_reassignment(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        first = self.db.query(StudentProjectAllocation).one()
        first_id = first.id
        self.assertEqual(self.other_choice.review_status, "Rejected")
        response = self.client.delete(self.decision_url("approve"))
        self.assertEqual(response.status_code, 200, response.text)
        self.db.expire_all()
        self.assertFalse(first.is_active)
        self.assertEqual(self.title.allocated_count, 0)
        self.assertEqual(self.ranking.review_status, "Pending")
        self.assertIsNotNone(self.ranking.reviewed_at)
        self.assertEqual(self.ranking.decision_reason, "Approval removed by supervisor.")
        self.assertTrue(ranking_locked(self.db, 0), "Removal must not unlock student ranking edits")
        self.assertEqual(self.other_choice.review_status, "Pending")
        self.assertIsNone(self.other_choice.decision_reason)
        self.assertFalse(has_assigned_title(self.db, self.student.id))
        self.actor = self.student
        state = self.client.get("/api/applications/student/application-state")
        self.assertEqual(state.status_code, 200, state.text)
        self.assertFalse(state.json()["has_title"])
        self.assertIsNone(state.json()["confirmed_project"])
        self.actor = self.lecturer
        eligible = {(row["student_id"], row["fyp_title_id"]) for row in fetch_allocation_data(self.db)}
        self.assertIn((self.student.id, self.other_title.id), eligible)
        # The freed place can go to another student; the released student can
        # join another supervisor without overwriting their earlier project.
        self.assertEqual(self.client.post(self.decision_url("approve", self.other_student)).status_code, 201)
        self.actor = self.other_lecturer
        self.assertEqual(self.client.post(self.decision_url("approve", title=self.other_title)).status_code, 201)
        active = self.db.query(StudentProjectAllocation).filter_by(student_user_id=self.student.id, is_active=True).one()
        self.assertNotEqual(active.id, first_id)
        self.assertEqual(active.fyp_title_id, self.other_title.id)
        self.assertEqual(self.client.delete(self.decision_url("approve", title=self.other_title)).status_code, 200)
        self.assertEqual(self.client.post(self.decision_url("approve", title=self.other_title)).status_code, 201)
        self.assertEqual(self.db.query(StudentProjectAllocation).filter_by(student_user_id=self.student.id).count(), 3)
        self.assertEqual(self.db.query(StudentProjectAllocation).filter_by(student_user_id=self.student.id, is_active=True).count(), 1)

    def test_removal_keeps_linked_project_history(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        previous = self.db.query(StudentProjectAllocation).one()
        submission = AcademicProjectSubmission(project_allocation_id=previous.id, submission_type="monitoring",
            link_url="https://example.test/original-project", submitted_by_user_id=self.student.id)
        self.db.add(submission)
        self.db.commit()
        self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 200)
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.db.expire_all()
        current = self.db.query(StudentProjectAllocation).filter_by(is_active=True).one()
        self.assertNotEqual(current.id, previous.id)
        self.assertEqual(self.db.query(AcademicProjectSubmission).one().project_allocation_id, previous.id)
        self.assertFalse(previous.is_active)
        self.assertEqual(current.project_title, previous.project_title)

    def test_removal_only_restores_automatically_closed_choices_in_same_round(self):
        manual_title = self.title_for(self.lecturer, "Manually rejected")
        manual = self.rank(self.student, manual_title, 3)
        manual.review_status, manual.decision_reason = "Rejected", "Rejected by supervising lecturer."
        old_round = StudentFypRanking(student_id=self.student.id, fyp_title_id=self.other_title.id,
            application_round=2, rank_position=2, review_status="Rejected", decision_reason=ASSIGNED_ELSEWHERE_REASON)
        self.db.add(old_round)
        self.db.commit()
        self.assertEqual(self.client.post(self.decision_url("approve") + "?application_round=1").status_code, 201)
        self.other_choice.decision_reason = "Another application was approved and a FYP title has been assigned."
        self.db.commit()
        self.assertEqual(self.client.delete(self.decision_url("approve") + "?application_round=1").status_code, 200)
        self.db.expire_all()
        self.assertEqual(manual.review_status, "Rejected")
        self.assertEqual(old_round.review_status, "Rejected")
        self.assertEqual(self.other_choice.review_status, "Pending")

    def test_assignment_removal_stops_at_exact_review_deadline(self):
        cutoff = datetime(2030, 10, 7, 12, tzinfo=timezone.utc)
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.review_deadline(cutoff)
        with patch("app.services.deadline_policy.utc_now", return_value=cutoff):
            row = self.applicants()[self.student.id]
            self.assertFalse(row["unassign_policy"]["can_submit"])
            response = self.client.delete(self.decision_url("approve"))
        self.assertEqual(response.status_code, 409, response.text)
        self.assertIn("closing time", response.json()["detail"])
        self.db.expire_all()
        self.assertTrue(self.db.query(StudentProjectAllocation).one().is_active)
        self.assertEqual(self.ranking.review_status, "Approved")
        self.assertEqual(self.title.allocated_count, 1)

    def test_removal_is_available_before_cutoff_but_not_before_review_opens(self):
        cutoff = datetime(2030, 10, 7, 12, tzinfo=timezone.utc)
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.review_deadline(cutoff)
        with patch("app.services.deadline_policy.utc_now", return_value=cutoff - timedelta(days=2)):
            response = self.client.delete(self.decision_url("approve"))
        self.assertEqual(response.status_code, 409)
        self.assertIn("opening time", response.json()["detail"])
        with patch("app.services.deadline_policy.utc_now", return_value=cutoff - timedelta(microseconds=1)):
            self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 200)
        self.db.expire_all()
        self.assertFalse(self.db.query(StudentProjectAllocation).one().is_active)

    def test_removal_uses_students_scoped_review_deadline(self):
        now = datetime(2030, 10, 7, 12, tzinfo=timezone.utc)
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        period = AcademicPeriod(semester="2030", cohort="A", period_key="2030|A")
        self.db.add(period)
        self.db.flush()
        self.db.add(AcademicPeriodMembership(user_id=self.student.id, academic_period_id=period.id))
        self.db.commit()
        self.review_deadline(now)
        self.review_deadline(now + timedelta(hours=1), scope=period.id)
        with patch("app.services.deadline_policy.utc_now", return_value=now):
            self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 200)

    def test_removal_requires_title_owner_and_an_active_assignment(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.actor = self.student
        self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 403)
        self.actor = self.other_lecturer
        self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 404)
        self.actor = self.lecturer
        self.assertEqual(self.client.delete(self.decision_url("approve", self.other_student)).status_code, 404)
        self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 200)
        self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 404)

    def test_stale_removal_cannot_remove_a_new_assignment(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        original_id = self.db.query(StudentProjectAllocation).one().id
        url = self.decision_url("approve") + f"?application_round=1&allocation_id={original_id}"
        self.assertEqual(self.client.delete(url).status_code, 200)
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.assertEqual(self.client.delete(url).status_code, 409)
        self.assertTrue(self.db.query(StudentProjectAllocation).filter_by(is_active=True).one().id != original_id)

    def test_old_round_cannot_remove_current_round_assignment(self):
        self.ranking.review_status = "Rejected"
        winner = StudentFypRanking(student_id=self.student.id, fyp_title_id=self.title.id,
            rank_position=1, application_round=2, review_status="Pending")
        self.db.add(winner)
        self.db.commit()
        now = datetime(2030, 10, 7, 12, tzinfo=timezone.utc)
        self.closed_ranking_deadline(application_round=2)
        self.review_deadline(now + timedelta(days=1), application_round=2, opens=now - timedelta(days=1))
        with patch("app.services.deadline_policy.utc_now", return_value=now):
            self.assertEqual(self.client.post(self.decision_url("approve") + "?application_round=2").status_code, 201)
            self.assertEqual(self.client.delete(self.decision_url("approve") + "?application_round=1").status_code, 409)
            self.assertEqual(self.client.delete(self.decision_url("approve") + "?application_round=2").status_code, 200)
        self.db.expire_all()
        self.assertEqual(self.ranking.review_status, "Rejected")
        self.assertEqual(winner.review_status, "Pending")
        self.assertTrue(ranking_locked(self.db, 0, application_round=2))

    def scored(self, **scores):
        """Replace scoring with fixed allocation scores for this title."""
        students = {"student": self.student.id, "other_student": self.other_student.id}
        return patch("app.routers.application.generate_allocation", return_value={"candidate_scores": [
            {"student_id": students[name], "fyp_title_id": self.title.id, "application_round": 1,
             "allocation_score": score, "suitability_score": score} for name, score in scores.items()]})

    def test_approval_keeps_the_score_without_returning_the_student_to_scoring(self):
        self.title.quota = 2  # A full title has no places left, so nobody would be scored.
        self.db.commit()
        with self.scored(student=94, other_student=80):
            before = self.applicants()
            self.assertEqual((before[self.student.id]["allocation_score"], before[self.student.id]["approved_score"]), (94, None))
            self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        # The real scoring input holds only the student who is still waiting.
        scored_students = {row["student_id"] for row in fetch_allocation_data(self.db) if row["fyp_title_id"] == self.title.id}
        self.assertEqual(scored_students, {self.other_student.id})
        with self.scored(other_student=71):
            after = self.applicants()
        self.assertEqual((after[self.student.id]["allocation_score"], after[self.student.id]["approved_score"]), (None, 94))
        self.assertEqual((after[self.other_student.id]["allocation_score"], after[self.other_student.id]["approved_score"]), (71, None))

    def test_removing_approval_clears_the_saved_score_and_scores_the_student_again(self):
        with self.scored(student=94, other_student=80):
            self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
            self.assertEqual(self.client.delete(self.decision_url("approve")).status_code, 200)
        with self.scored(student=90, other_student=80):
            row = self.applicants()[self.student.id]
            self.assertEqual((row["allocation_score"], row["approved_score"]), (90, None))
            self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        self.db.refresh(self.ranking)
        self.assertEqual(self.ranking.approved_score, 90)

    def test_rejected_student_has_no_score_instead_of_zero(self):
        with self.scored(student=94, other_student=80):
            self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 200)
        with self.scored(other_student=80):
            row = self.applicants()[self.student.id]
        self.assertEqual((row["allocation_score"], row["approved_score"]), (None, None))

    def test_assigned_applicant_has_separate_removal_policy(self):
        self.assertEqual(self.client.post(self.decision_url("approve")).status_code, 201)
        row = self.applicants()[self.student.id]
        self.assertFalse(row["review_policy"]["can_submit"])
        self.assertTrue(row["unassign_policy"]["can_submit"])
        self.assertEqual(row["project_allocation_id"], self.db.query(StudentProjectAllocation).one().id)
        self.assertIsNone(self.applicants()[self.other_student.id]["unassign_policy"])


class RankingReviewSchemaTest(unittest.TestCase):
    def test_existing_rankings_are_preserved_and_startup_is_repeatable(self):
        engine = create_engine("sqlite+pysqlite:///:memory:")
        try:
            with engine.begin() as connection:
                connection.execute(text("CREATE TABLE student_fyp_rankings (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL, fyp_title_id INTEGER NOT NULL, rank_position INTEGER, UNIQUE(student_id, rank_position), UNIQUE(student_id, fyp_title_id))"))
                connection.execute(text("INSERT INTO student_fyp_rankings VALUES (1, 10, 20, 2)"))
            ensure_ranking_review_schema(engine)
            ensure_ranking_review_schema(engine)
            self.assertLessEqual({"reviewed_at", "approved_score"},
                                 {column["name"] for column in inspect(engine).get_columns("student_fyp_rankings")})
            with engine.connect() as connection:
                row = connection.execute(text("SELECT rank_position, review_status, reviewed_at FROM student_fyp_rankings")).one()
                self.assertEqual(tuple(row), (2, "Pending", None))
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
