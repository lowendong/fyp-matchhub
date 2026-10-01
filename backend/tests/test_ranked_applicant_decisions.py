import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.user import User, UserRole
from app.routers.application import router
from app.routers.auth import get_current_user
from app.services.allocation_engine import fetch_allocation_data
from app.services.application_schema import ensure_ranking_review_schema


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
        self.assertEqual(self.ranking.review_status, "Pending")

    def test_confirmed_current_project_cannot_be_rejected(self):
        self.allocation(self.title)
        self.assertEqual(self.client.post(self.decision_url("reject")).status_code, 409)
        self.assertTrue(self.applicants()[self.student.id]["is_allocated"])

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


class RankingReviewSchemaTest(unittest.TestCase):
    def test_existing_rankings_are_preserved_and_startup_is_repeatable(self):
        engine = create_engine("sqlite+pysqlite:///:memory:")
        try:
            with engine.begin() as connection:
                connection.execute(text("CREATE TABLE student_fyp_rankings (id INTEGER PRIMARY KEY, rank_position INTEGER)"))
                connection.execute(text("INSERT INTO student_fyp_rankings VALUES (1, 2)"))
            ensure_ranking_review_schema(engine)
            ensure_ranking_review_schema(engine)
            self.assertIn("reviewed_at", {column["name"] for column in inspect(engine).get_columns("student_fyp_rankings")})
            with engine.connect() as connection:
                row = connection.execute(text("SELECT rank_position, review_status, reviewed_at FROM student_fyp_rankings")).one()
                self.assertEqual(tuple(row), (2, "Pending", None))
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
