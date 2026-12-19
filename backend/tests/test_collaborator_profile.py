"""Collaborator profiles use only isolated records and temporary photo storage."""
import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.collaborator_profile import CollaboratorProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user, issue_access_token, router as auth_router
from app.routers.collaborator_profile import router as profile_router


class CollaboratorProfileTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        self.ids = {}
        with self.Session() as db:
            for name, role in [("Partner", UserRole.collaborator), ("Other", UserRole.collaborator)] + [(role.value, role) for role in UserRole if role != UserRole.collaborator]:
                user = User(first_name=name, last_name="Test", email=f"{name.lower()}@example.com", role=role, password_hash="test", is_active=True)
                db.add(user); db.flush(); self.ids[name] = user.id
            db.commit()
        self.current_id = self.ids["Partner"]
        def database():
            with self.Session() as db:
                yield db
        def signed_in_user(db=Depends(get_db)):
            return db.get(User, self.current_id)
        self.app = FastAPI()
        self.app.include_router(auth_router, prefix="/api")
        self.app.include_router(profile_router, prefix="/api")
        self.app.dependency_overrides[get_db] = database
        self.app.dependency_overrides[get_current_user] = signed_in_user
        self.client = TestClient(self.app)
        self.photo_directory = TemporaryDirectory(prefix="fyp-collaborator-profile-")
        for module in ("app.services.staff_profile", "app.routers.student_profile"):
            patcher = patch(f"{module}.PROFILE_PICTURE_DIR", Path(self.photo_directory.name))
            patcher.start(); self.addCleanup(patcher.stop)
        self.path = "/api/collaborator/me/profile"

    def tearDown(self):
        self.client.close(); self.photo_directory.cleanup(); self.engine.dispose()

    @staticmethod
    def png_bytes(color="navy"):
        output = BytesIO()
        Image.new("RGB", (40, 40), color).save(output, format="PNG")
        return output.getvalue()

    def test_defaults_are_account_data_and_profile_creation_is_idempotent(self):
        first = self.client.get(self.path).json()
        self.assertEqual(first["full_name"], "Partner Test")
        self.assertEqual(first["email"], "partner@example.com")
        for field in ("organization", "job_title", "phone_number", "organization_address", "availability", "expertise"):
            self.assertIsNone(first[field])
        self.assertEqual(self.client.get(self.path).json()["id"], first["id"])

    def test_save_reload_name_sync_and_email_cannot_be_changed(self):
        values = dict(full_name="Dr Aisha Nur Rahman", organization="Community Farm", job_title="Project Advisor", phone_number="0123456789", organization_address="Kuala Lumpur", availability="Tuesday, 2 PM", expertise="Web applications\nCommunity research")
        response = self.client.put(self.path, json={**values, "email": "changed@example.test", "user_id": self.ids["Other"], "role": "admin"})
        self.assertEqual(response.status_code, 200)
        for key, value in values.items():
            self.assertEqual(response.json()[key], value)
            self.assertEqual(self.client.get(self.path).json()[key], value)
        self.assertEqual(response.json()["email"], "partner@example.com")
        user = self.client.get("/api/auth/me").json()
        self.assertEqual((user["first_name"], user["last_name"]), ("Dr", "Aisha Nur Rahman"))
        self.assertEqual(user["email"], "partner@example.com")
        self.assertEqual(user["role"], "collaborator")
        self.client.put(self.path, json={"phone_number": " 0999888777 "})
        self.assertEqual(self.client.get(self.path).json()["phone_number"], "0999888777")
        self.assertEqual(self.client.get(self.path).json()["organization"], values["organization"])
        self.current_id = self.ids["Other"]
        self.assertIsNone(self.client.get(self.path).json()["organization"])
        self.client.put(self.path, json={"organization": "Other organization"})
        self.current_id = self.ids["Partner"]
        self.assertEqual(self.client.get(self.path).json()["organization"], values["organization"])

    def test_invalid_values_are_rejected_without_overwriting_profile(self):
        for payload in ({"full_name": "Changed name"}, {"organization": None}, {"organization": ""}, {"organization": "  "}):
            with self.subTest(payload=payload):
                response = self.client.put(self.path, json=payload)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["detail"][0]["loc"], ["body", "organization"])
        self.client.put(self.path, json={"organization": "Saved organization"})
        for payload in ({"full_name": "  "}, {"full_name": None}, {"full_name": "x" * 161}, {"organization": "  "}, {"organization": "x" * 256}, {"phone_number": "x" * 51}, {"expertise": "x" * 5001}):
            with self.subTest(payload=list(payload)):
                self.assertEqual(self.client.put(self.path, json=payload).status_code, 422)
        self.assertEqual(self.client.get(self.path).json()["full_name"], "Partner Test")
        self.assertEqual(self.client.get(self.path).json()["organization"], "Saved organization")

    def test_role_and_auth_checks_apply_to_every_operation(self):
        operations = [("get", "", {}), ("put", "", {"json": {"organization": "Forbidden"}}), ("post", "/picture", {"files": {"file": ("photo.png", self.png_bytes(), "image/png")}}), ("delete", "/picture", {})]
        for name in ("student", "lecturer", "coordinator", "admin"):
            self.current_id = self.ids[name]
            for method, suffix, kwargs in operations:
                self.assertEqual(getattr(self.client, method)(self.path + suffix, **kwargs).status_code, 403)
        with self.Session() as db:
            self.assertEqual(db.query(CollaboratorProfile).count(), 0)
        self.app.dependency_overrides.pop(get_current_user)
        for method, suffix, kwargs in operations:
            self.assertEqual(getattr(self.client, method)(self.path + suffix, **kwargs).status_code, 401)

    def test_photo_lifecycle_and_invalid_upload_keeps_previous_photo(self):
        path = self.path + "/picture"
        first = self.client.post(path, files={"file": ("photo.png", self.png_bytes(), "image/png")})
        self.assertEqual(first.status_code, 200)
        url = first.json()["profile_picture_url"]
        self.assertEqual(self.client.get("/api" + url).status_code, 200)
        with self.Session() as db:
            first_path = Path(db.get(User, self.current_id).profile_picture_path)
            first_path.relative_to(Path(self.photo_directory.name).resolve())
        for filename, data, mime in [("bad.txt", b"Not an image", "text/plain"), ("bad.png", b"Not an image", "image/png"), ("empty.png", b"", "image/png"), ("large.png", b"x" * (5 * 1024 * 1024 + 1), "image/png")]:
            self.assertEqual(self.client.post(path, files={"file": (filename, data, mime)}).status_code, 400)
            self.assertEqual(self.client.get("/api/auth/me").json()["profile_picture_url"], url)
        next_photo = self.client.post(path, files={"file": ("next.png", self.png_bytes("green"), "image/png")}).json()
        self.assertNotEqual(next_photo["profile_picture_url"], url)
        self.assertFalse(first_path.exists())
        self.assertEqual(self.client.get("/api/auth/me").json()["profile_picture_url"], next_photo["profile_picture_url"])
        with self.Session() as db:
            next_path = Path(db.get(User, self.current_id).profile_picture_path)
        self.assertIsNone(self.client.delete(path).json()["profile_picture_url"])
        self.assertFalse(next_path.exists())
        self.assertEqual(self.client.get("/api" + next_photo["profile_picture_url"]).status_code, 404)

    def test_profile_photo_requires_sign_in_and_allows_another_account(self):
        response = self.client.post(
            self.path + "/picture",
            files={"file": ("photo.png", self.png_bytes(), "image/png")},
        )
        self.assertEqual(response.status_code, 200)
        url = "/api" + response.json()["profile_picture_url"]
        self.app.dependency_overrides.pop(get_current_user)
        self.assertEqual(self.client.get(url).status_code, 401)

        with self.Session() as db:
            other_account_token = issue_access_token(db.get(User, self.ids["Other"]))
        photo = self.client.get(url, headers={"Authorization": f"Bearer {other_account_token}"})
        self.assertEqual(photo.status_code, 200)
        self.assertEqual(photo.headers["content-type"], "image/jpeg")
        self.assertEqual(photo.headers["cache-control"], "private, no-store")


if __name__ == "__main__":
    unittest.main()
