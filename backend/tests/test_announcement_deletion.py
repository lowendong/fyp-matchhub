"""Announcement deletion and audience filtering use an isolated database."""
import unittest

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.announcement import Announcement
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers import announcements
from app.routers.auth import get_current_user


class AnnouncementDeletionTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False}, poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        self.user_ids = {}
        with self.Session() as db:
            for role in UserRole:
                user = User(first_name=role.value, last_name="Test", role=role,
                            email=f"{role.value}@example.test", password_hash="test", is_active=True)
                db.add(user)
                db.flush()
                self.user_ids[role.value] = user.id
            db.add(StudentProfile(user_id=self.user_ids["student"], programme="Software Engineering"))
            db.commit()
        self.current_role = "coordinator"

        def database():
            with self.Session() as db:
                yield db

        def signed_in_user(db=Depends(get_db)):
            return db.get(User, self.user_ids[self.current_role])

        app = FastAPI()
        app.include_router(announcements.router, prefix="/api")
        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = signed_in_user
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def create(self, title, audience="All Department"):
        response = self.client.post("/api/announcements/coordinator", json={
            "title": title, "audience": audience, "message": "Announcement message.",
        })
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]

    def test_only_coordinators_can_delete_and_deleted_record_stays_absent(self):
        target = self.create("Delete this notice")
        retained = self.create("Keep this notice")
        for role in ("student", "lecturer", "collaborator", "admin"):
            self.current_role = role
            with self.subTest(role=role):
                self.assertEqual(self.client.delete(f"/api/announcements/coordinator/{target}").status_code, 403)
                with self.Session() as db:
                    self.assertIsNotNone(db.get(Announcement, target))

        self.current_role = "coordinator"
        response = self.client.delete(f"/api/announcements/coordinator/{target}")
        self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual(response.content, b"")
        with self.Session() as db:
            self.assertIsNone(db.get(Announcement, target))
            self.assertIsNotNone(db.get(Announcement, retained))
        self.assertEqual(self.client.delete(f"/api/announcements/coordinator/{target}").status_code, 404)
        self.assertEqual(self.client.delete("/api/announcements/coordinator/999999").status_code, 404)
        self.assertEqual({row["id"] for row in self.client.get("/api/announcements/coordinator").json()}, {retained})
        response = self.client.put(f"/api/announcements/coordinator/{target}", json={
            "title": "Cannot restore", "audience": "All Department", "message": "Deleted notice.",
        })
        self.assertEqual(response.status_code, 405)
        self.current_role = "student"
        self.assertEqual({row["id"] for row in self.client.get("/api/announcements/student").json()}, {retained})

    def test_all_department_and_legacy_final_year_audiences_reach_the_same_students(self):
        all_departments = self.create("All departments")
        legacy = self.create("Legacy notice", "Final Year Students")
        software = self.create("Software notice", "Software Engineering")
        artificial = self.create("AI notice", "Artificial Intelligence")
        for programme, department_notice in (("Software Engineering", software), ("Artificial Intelligence", artificial), (None, None)):
            with self.Session() as db:
                db.query(StudentProfile).filter_by(user_id=self.user_ids["student"]).first().programme = programme
                db.commit()
            self.current_role = "student"
            expected = {all_departments, legacy}
            if department_notice:
                expected.add(department_notice)
            self.assertEqual({row["id"] for row in self.client.get("/api/announcements/student").json()}, expected)
        self.current_role = "coordinator"
        self.assertEqual(self.client.delete(f"/api/announcements/coordinator/{legacy}").status_code, 204)
        self.current_role = "student"
        self.assertEqual({row["id"] for row in self.client.get("/api/announcements/student").json()}, {all_departments})

    def test_published_announcement_cannot_be_edited_through_the_api(self):
        record_id = self.create("Original title", "Final Year Students")
        for method in (self.client.put, self.client.patch):
            response = method(f"/api/announcements/coordinator/{record_id}", json={
                "title": "Updated title", "audience": "All Department", "message": "Updated message.",
            })
            self.assertEqual(response.status_code, 405, response.text)
        with self.Session() as db:
            self.assertEqual(db.query(Announcement).count(), 1)
        self.current_role = "student"
        record = self.client.get("/api/announcements/student").json()[0]
        self.assertEqual((record["title"], record["audience"], record["message"]),
                         ("Original title", "Final Year Students", "Announcement message."))


if __name__ == "__main__":
    unittest.main()
