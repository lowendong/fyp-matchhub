"""Profile endpoint checks with an isolated database and temporary photo storage."""
import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.lecturer_profile import LecturerProfile
from app.models.user import User, UserRole
from app.routers.application import router as application_router
from app.routers.auth import get_current_user, router as auth_router
from app.routers.coordinator_profile import router as coordinator_router
from app.routers.lecturer_profile import router as lecturer_router


class StaffProfileTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        self.user_ids = {}
        with self.Session() as db:
            for name, role in (
                ("Coordinator", UserRole.coordinator),
                ("OtherCoordinator", UserRole.coordinator),
                ("Lecturer", UserRole.lecturer),
                ("Student", UserRole.student),
                ("Collaborator", UserRole.collaborator),
            ):
                user = User(
                    first_name=name, last_name="Test", role=role,
                    email=f"{name.lower()}@example.com", password_hash="test", is_active=True,
                )
                db.add(user)
                db.flush()
                self.user_ids[name] = user.id
            db.commit()
        self.current_user_id = self.user_ids["Coordinator"]

        def database():
            with self.Session() as db:
                yield db

        def signed_in_user(db=Depends(get_db)):
            return db.get(User, self.current_user_id)

        # Importing app.main would seed the real database, so only include these routers.
        self.app = FastAPI()
        for router in (auth_router, coordinator_router, lecturer_router, application_router):
            self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_db] = database
        self.app.dependency_overrides[get_current_user] = signed_in_user
        self.client = TestClient(self.app)
        self.photo_directory = TemporaryDirectory(prefix="fyp-staff-profile-")
        photo_root = Path(self.photo_directory.name)
        for module in ("app.services.staff_profile", "app.routers.student_profile"):
            patcher = patch(f"{module}.PROFILE_PICTURE_DIR", photo_root)
            patcher.start()
            self.addCleanup(patcher.stop)

    def tearDown(self):
        self.client.close()
        self.photo_directory.cleanup()
        self.engine.dispose()

    @staticmethod
    def png_bytes(color="navy"):
        output = BytesIO()
        Image.new("RGB", (40, 40), color).save(output, format="PNG")
        return output.getvalue()

    def test_coordinator_details_persist_and_name_reaches_auth_without_proposal_fields(self):
        path = "/api/coordinator/me/profile"
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["full_name"], "Coordinator Test")
        self.assertEqual(response.json()["email"], "coordinator@example.com")
        self.assertNotIn("preferred_scope", response.json())
        self.assertNotIn("expected_fyp_level", response.json())
        with self.Session() as db:
            profile = db.query(LecturerProfile).filter_by(user_id=self.current_user_id).one()
            profile.email = "saved-contact@example.com"
            db.commit()
        details = {
            "full_name": "Aisha Nur Rahman", "staff_id": "STAFF012",
            "phone_number": "0123456789", "department": "Software Engineering",
            "office_location": "Block A, Level 2", "consultation_hours": "Tuesday, 2 PM",
            "expertise_research_area": "Allocation systems, learning analytics",
        }
        response = self.client.put(path, json={
            **details, "email": "changed@example.com", "preferred_scope": "Should not be saved", "expected_fyp_level": "Hidden field",
        })
        self.assertEqual(response.status_code, 200)
        for field, value in details.items():
            self.assertEqual(response.json()[field], value)
            self.assertEqual(self.client.get(path).json()[field], value)
        auth_user = self.client.get("/api/auth/me").json()
        self.assertEqual(auth_user["first_name"], "Aisha")
        self.assertEqual(auth_user["last_name"], "Nur Rahman")
        self.assertEqual(auth_user["role"], "coordinator")
        self.assertEqual(response.json()["email"], "saved-contact@example.com")
        self.assertEqual(self.client.get(path).json()["email"], "saved-contact@example.com")
        self.assertEqual(auth_user["email"], "coordinator@example.com")
        with self.Session() as db:
            profile = db.query(LecturerProfile).filter_by(user_id=self.current_user_id).one()
            self.assertIsNone(profile.preferred_scope)
            self.assertIsNone(profile.expected_fyp_level)
        # A partial save must retain the other fields.
        self.client.put(path, json={"phone_number": "0999888777"})
        self.assertEqual(self.client.get(path).json()["office_location"], details["office_location"])

    def test_each_coordinator_has_their_own_profile_and_lecturer_keeps_proposal_fields(self):
        path = "/api/coordinator/me/profile"
        self.client.put(path, json={"office_location": "Coordinator A office"})
        self.current_user_id = self.user_ids["OtherCoordinator"]
        self.assertIsNone(self.client.get(path).json()["office_location"])
        self.client.put(path, json={"office_location": "Coordinator B office"})
        self.current_user_id = self.user_ids["Coordinator"]
        self.assertEqual(self.client.get(path).json()["office_location"], "Coordinator A office")
        self.current_user_id = self.user_ids["Lecturer"]
        path = "/api/lecturer/me/profile"
        self.assertTrue(self.client.get(path).json()["preferred_scope"])
        response = self.client.put(path, json={
            "full_name": "Dr Lecturer Updated", "preferred_scope": "Web systems", "expected_fyp_level": "AP1",
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["preferred_scope"], "Web systems")
        self.assertEqual(response.json()["expected_fyp_level"], "AP1")
        self.assertEqual(self.client.get("/api/auth/me").json()["last_name"], "Lecturer Updated")

    def test_coordinator_and_lecturer_endpoints_enforce_their_role_for_every_operation(self):
        operations = (
            ("get", "", {}), ("put", "", {"json": {"full_name": "Not allowed"}}),
            ("post", "/picture", {"files": {"file": ("photo.png", self.png_bytes(), "image/png")}}),
            ("delete", "/picture", {}),
        )
        for name in self.user_ids:
            self.current_user_id = self.user_ids[name]
            for role in ("coordinator", "lecturer"):
                if (role == "coordinator" and "Coordinator" in name) or name.lower() == role:
                    continue
                for method, suffix, kwargs in operations:
                    with self.subTest(user=name, role=role, operation=method):
                        response = getattr(self.client, method)(f"/api/{role}/me/profile{suffix}", **kwargs)
                        self.assertEqual(response.status_code, 403)
        self.app.dependency_overrides.pop(get_current_user)
        for role in ("coordinator", "lecturer"):
            for method, suffix, kwargs in operations:
                response = getattr(self.client, method)(f"/api/{role}/me/profile{suffix}", **kwargs)
                self.assertEqual(response.status_code, 401)

    def test_photo_upload_replacement_viewing_and_removal_for_both_staff_roles(self):
        for name in ("Coordinator", "Lecturer"):
            with self.subTest(role=name):
                self.current_user_id = self.user_ids[name]
                path = f"/api/{name.lower()}/me/profile/picture"
                response = self.client.post(path, files={"file": ("photo.png", self.png_bytes(), "image/png")})
                self.assertEqual(response.status_code, 200)
                first_url = response.json()["profile_picture_url"]
                self.assertTrue(first_url)
                with self.Session() as db:
                    first_path = Path(db.get(User, self.current_user_id).profile_picture_path)
                    self.assertTrue(first_path.is_file())
                    first_path.relative_to(Path(self.photo_directory.name).resolve())
                self.assertEqual(self.client.get(f"/api{first_url}").status_code, 200)
                response = self.client.post(path, files={"file": ("next.webp", self.png_bytes("green"), "image/webp")})
                self.assertEqual(response.status_code, 200)
                self.assertNotEqual(response.json()["profile_picture_url"], first_url)
                self.assertFalse(first_path.exists())
                with self.Session() as db:
                    second_path = Path(db.get(User, self.current_user_id).profile_picture_path)
                    self.assertTrue(second_path.is_file())
                self.assertEqual(self.client.get("/api/auth/me").json()["profile_picture_url"], response.json()["profile_picture_url"])
                response = self.client.delete(path)
                self.assertEqual(response.status_code, 200)
                self.assertIsNone(response.json()["profile_picture_url"])
                self.assertFalse(second_path.exists())
                self.assertEqual(self.client.get(f"/api/auth/users/{self.current_user_id}/profile-picture").status_code, 404)

    def test_student_supervisor_directory_uses_current_uploaded_lecturer_photo(self):
        lecturer_id = self.user_ids['Lecturer']
        path = '/api/lecturer/me/profile/picture'

        def supervisor_photo():
            self.current_user_id = self.user_ids['Student']
            response = self.client.get('/api/applications/student/own-proposals/lecturers')
            self.assertEqual(response.status_code, 200)
            lecturer = next(row for row in response.json() if row['id'] == lecturer_id)
            self.assertNotIn('profile_picture_path', lecturer)
            return lecturer['profile_picture_url']

        self.assertIsNone(supervisor_photo())
        previous_url = None
        for color in ('navy', 'green'):
            self.current_user_id = lecturer_id
            response = self.client.post(path, files={'file': ('photo.png', self.png_bytes(color), 'image/png')})
            self.assertEqual(response.status_code, 200)
            photo_url = response.json()['profile_picture_url']
            self.assertNotEqual(photo_url, previous_url)
            self.assertEqual(self.client.get('/api/auth/me').json()['profile_picture_url'], photo_url)
            self.assertEqual(supervisor_photo(), photo_url)
            self.assertEqual(self.client.get(f'/api{photo_url}').status_code, 200)
            previous_url = photo_url

        self.current_user_id = lecturer_id
        self.assertEqual(self.client.delete(path).status_code, 200)
        self.assertIsNone(supervisor_photo())

    def test_two_first_visits_at_once_share_one_profile(self):
        for name, role in (("Coordinator", "coordinator"), ("Lecturer", "lecturer")):
            with self.subTest(role=role):
                self.current_user_id = user_id = self.user_ids[name]
                saved_ids = []

                # The other request saves its profile just before this one does.
                def other_request_saves_first(session, *_):
                    if saved_ids or not any(isinstance(item, LecturerProfile) for item in session.new):
                        return
                    saved_ids.append(None)
                    with self.Session() as other_db:
                        other_profile = LecturerProfile(
                            user_id=user_id, full_name=f"{name} Test", email=f"{name.lower()}@example.com",
                        )
                        other_db.add(other_profile)
                        other_db.commit()
                        saved_ids[0] = other_profile.id

                event.listen(self.Session, "before_flush", other_request_saves_first)
                try:
                    response = self.client.get(f"/api/{role}/me/profile")
                finally:
                    event.remove(self.Session, "before_flush", other_request_saves_first)

                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["full_name"], f"{name} Test")
                with self.Session() as db:
                    profiles = db.query(LecturerProfile).filter(LecturerProfile.user_id == user_id).all()
                    self.assertEqual([profile.id for profile in profiles], saved_ids)

    def test_invalid_photo_does_not_replace_the_saved_image(self):
        path = "/api/coordinator/me/profile/picture"
        original = self.client.post(path, files={"file": ("photo.png", self.png_bytes(), "image/png")}).json()
        for filename, content, mime in (
            ("file.txt", b"Not an image", "text/plain"),
            ("empty.png", b"", "image/png"),
            ("bad.jpg", b"Not really an image", "image/jpeg"),
            ("large.png", b"x" * (5 * 1024 * 1024 + 1), "image/png"),
        ):
            with self.subTest(filename=filename):
                response = self.client.post(path, files={"file": (filename, content, mime)})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(self.client.get("/api/auth/me").json()["profile_picture_url"], original["profile_picture_url"])


if __name__ == "__main__":
    unittest.main()
