"""The dashboard may only recommend titles that the student can still apply for."""
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.routers.suitability import router
from app.services.chatbot import title_recommendations


class DashboardRecommendationTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)
        with self.Session() as db:
            users = {name: User(first_name=name, last_name="Test", email=f"{name}@example.com", password_hash="unused", role=role)
                     for name, role in (("student", UserRole.student), ("classmate", UserRole.student),
                                        ("software", UserRole.lecturer), ("multimedia", UserRole.lecturer))}
            db.add_all(users.values())
            db.flush()
            self.student_id = users["student"].id
            db.add_all([
                StudentProfile(user_id=self.student_id, programme="Software Engineering", technical_skills="Python"),
                LecturerProfile(user_id=users["software"].id, department="Department of Software Engineering"),
                LecturerProfile(user_id=users["multimedia"].id, department="Department of Multimedia"),
            ])
            titles = {
                "other": FypTitle(lecturer_user_id=users["multimedia"].id, title="Multimedia Python Project", required_skills="Python"),
                "full": FypTitle(lecturer_user_id=users["software"].id, title="Full Python Project", required_skills="Python"),
                "pending": FypTitle(lecturer_user_id=users["software"].id, title="Pending Python Project", required_skills="Python"),
                "java": FypTitle(lecturer_user_id=users["software"].id, title="Open Java Project", required_skills="Java"),
                "python": FypTitle(lecturer_user_id=users["software"].id, title="Open Python Project", required_skills="Python"),
            }
            for name, title in titles.items():
                title.status = FypTitleStatus.pending if name == "pending" else FypTitleStatus.approved
            db.add_all(titles.values())
            db.flush()
            self.ids = {name: title.id for name, title in titles.items()}
            db.add(StudentProjectAllocation(student_user_id=users["classmate"].id, supervisor_user_id=users["software"].id,
                                            source_type="ranked_title", fyp_title_id=self.ids["full"], project_title="Full Python Project"))
            db.commit()
        app = FastAPI()
        app.include_router(router, prefix="/api")

        def database():
            with self.Session() as db:
                yield db

        def student():
            with self.Session() as db:
                return db.get(User, self.student_id)

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = student
        self.client = TestClient(app)
        model = patch("app.services.suitability_engine.get_sentence_model", return_value=None)
        model.start()
        self.addCleanup(model.stop)

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def recommended(self, limit=2):
        response = self.client.get("/api/suitability/student/projects", params={"summary_limit": limit})
        self.assertEqual(response.status_code, 200, response.text)
        return [row["project_id"] for row in response.json()]

    def test_full_pending_and_other_department_titles_are_not_recommended(self):
        # These score as high and come first by id, but must not take the student's two places.
        self.assertEqual(self.recommended(), [self.ids["python"], self.ids["java"]])
        self.assertEqual(self.recommended(limit=1), [self.ids["python"]])

    def test_dashboard_and_chatbot_recommend_the_same_titles(self):
        with self.Session() as db:
            profile = db.query(StudentProfile).filter_by(user_id=self.student_id).one()
            chatbot = [row["project_id"] for row in title_recommendations(db, profile)["candidates"]]
        self.assertEqual(self.recommended(limit=5), chatbot)

    def test_a_title_returns_when_a_place_becomes_free(self):
        with self.Session() as db:
            db.query(StudentProjectAllocation).update({"is_active": False})
            db.commit()
        self.assertEqual(self.recommended(), [self.ids["full"], self.ids["python"]])

    def test_nothing_is_recommended_without_a_programme(self):
        with self.Session() as db:
            db.query(StudentProfile).filter_by(user_id=self.student_id).update({"programme": " "})
            db.commit()
        self.assertEqual(self.recommended(), [])

    def test_the_projects_page_still_scores_every_approved_title(self):
        rows = self.client.get("/api/suitability/student/projects").json()
        self.assertEqual({row["project_id"] for row in rows}, {self.ids[name] for name in ("other", "full", "java", "python")})


if __name__ == "__main__":
    unittest.main()
