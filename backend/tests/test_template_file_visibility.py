"""Template audience combinations use an isolated database and temporary files."""
import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from botocore.response import StreamingBody
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.template_file import TemplateFile
from app.models.user import User, UserRole
from app.routers import template_files
from app.routers.auth import get_current_user
from app.services import upload_storage


class TemplateFileVisibilityTest(unittest.TestCase):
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
            for role in UserRole:
                user = User(
                    first_name=role.value, last_name="Test", role=role,
                    email=f"{role.value}@example.com", password_hash="test", is_active=True,
                )
                db.add(user)
                db.flush()
                self.user_ids[role.value] = user.id
            db.commit()
        self.current_role = "coordinator"

        def database():
            with self.Session() as db:
                yield db

        def signed_in_user(db=Depends(get_db)):
            return db.get(User, self.user_ids[self.current_role])

        app = FastAPI()
        app.include_router(template_files.router, prefix="/api")
        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = signed_in_user
        self.client = TestClient(app)
        self.upload_directory = TemporaryDirectory(prefix="fyp-template-audiences-")
        self.storage_patch = patch.object(template_files, "UPLOAD_DIR", Path(self.upload_directory.name))
        self.storage_patch.start()

    def tearDown(self):
        self.client.close()
        self.storage_patch.stop()
        self.upload_directory.cleanup()
        self.engine.dispose()

    def upload(self, visibility):
        return self.client.post(
            "/api/template-files",
            data={"title": "FYP guide", "visibility": visibility},
            files={"file": ("guide.txt", b"FYP template content", "text/plain")},
        )

    def test_all_seven_combinations_limit_list_view_and_download_to_selected_roles(self):
        audiences = [
            "Students", "Lecturers", "Collaborators", "Students & Lecturers",
            "Students & Collaborators", "Lecturers & Collaborators",
            "Students & Lecturers & Collaborators",
        ]
        records = {}
        for visibility in audiences:
            with self.subTest(upload=visibility):
                response = self.upload(visibility)
                self.assertEqual(response.status_code, 201, response.text)
                self.assertEqual(response.json()["visibility"], visibility)
                records[visibility] = response.json()["id"]

        for role, audience in {
            "student": "Students", "lecturer": "Lecturers",
            "collaborator": "Collaborators", "coordinator": None,
        }.items():
            self.current_role = role
            expected = {
                file_id for visibility, file_id in records.items()
                if audience is None or audience in visibility.split(" & ")
            }
            response = self.client.get("/api/template-files")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual({record["id"] for record in response.json()}, expected)
            for file_id in records.values():
                for action in ("view", "download"):
                    with self.subTest(role=role, file=file_id, action=action):
                        response = self.client.get(f"/api/template-files/{file_id}/{action}")
                        self.assertEqual(response.status_code, 200 if file_id in expected else 403)
                        if file_id in expected:
                            self.assertEqual(response.content, b"FYP template content")

    def test_invalid_audiences_do_not_save_files(self):
        for visibility in ("", "Admin", "Students & Admin", "Students & Students", "Students, Lecturers"):
            with self.subTest(visibility=visibility):
                self.assertIn(self.upload(visibility).status_code, (400, 422))
        with self.Session() as db:
            self.assertEqual(db.query(TemplateFile).count(), 0)
        self.assertEqual(list(Path(self.upload_directory.name).iterdir()), [])

    def test_only_coordinators_upload_and_admins_cannot_read(self):
        response = self.upload("Students & Lecturers & Collaborators")
        self.assertEqual(response.status_code, 201, response.text)
        file_id = response.json()["id"]
        for role in ("student", "lecturer", "collaborator", "admin"):
            self.current_role = role
            with self.subTest(role=role):
                self.assertEqual(self.upload("Students").status_code, 403)
        self.assertEqual(self.client.get("/api/template-files").status_code, 403)
        for action in ("view", "download"):
            self.assertEqual(self.client.get(f"/api/template-files/{file_id}/{action}").status_code, 403)

    def test_coordinator_deletion_removes_storage_and_all_role_access(self):
        file_id = self.upload("Students & Lecturers & Collaborators").json()["id"]
        retained_id = self.upload("Students").json()["id"]
        with self.Session() as db:
            file_path = Path(db.get(TemplateFile, file_id).file_path)
            retained_path = Path(db.get(TemplateFile, retained_id).file_path)

        for role in ("student", "lecturer", "collaborator", "admin"):
            self.current_role = role
            self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 403)
            self.assertTrue(file_path.is_file())

        self.current_role = "coordinator"
        response = self.client.delete(f"/api/template-files/{file_id}")
        self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual(response.content, b"")
        self.assertFalse(file_path.exists())
        self.assertTrue(retained_path.is_file())
        with self.Session() as db:
            self.assertIsNone(db.get(TemplateFile, file_id))
            self.assertIsNotNone(db.get(TemplateFile, retained_id))
        self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 404)

        for role in ("student", "lecturer", "collaborator", "coordinator"):
            self.current_role = role
            self.assertNotIn(file_id, {record["id"] for record in self.client.get("/api/template-files").json()})
            for action in ("view", "download"):
                self.assertEqual(self.client.get(f"/api/template-files/{file_id}/{action}").status_code, 404)

    def test_delete_removes_missing_file_record_and_retries_storage_failure(self):
        file_id = self.upload("Students").json()["id"]
        with self.Session() as db:
            file_path = Path(db.get(TemplateFile, file_id).file_path)
        with patch.object(Path, "unlink", side_effect=PermissionError("File is locked")):
            self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 500)
        self.assertTrue(file_path.is_file())
        with self.Session() as db:
            self.assertIsNotNone(db.get(TemplateFile, file_id))
        file_path.unlink()
        self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 204)

    def test_delete_does_not_remove_files_outside_template_storage(self):
        file_id = self.upload("Students").json()["id"]
        with TemporaryDirectory(prefix="fyp-unrelated-") as directory:
            unrelated_path = Path(directory) / "unrelated.txt"
            unrelated_path.write_text("Keep this file", encoding="utf-8")
            with self.Session() as db:
                db.get(TemplateFile, file_id).file_path = str(unrelated_path)
                db.commit()
            self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 500)
            self.assertEqual(unrelated_path.read_text(encoding="utf-8"), "Keep this file")
            with self.Session() as db:
                self.assertIsNotNone(db.get(TemplateFile, file_id))

    def test_private_bucket_preserves_audiences_and_accepts_existing_windows_paths(self):
        local_folder = Path(self.upload_directory.name) / "uploads" / "coordinator_files"
        with (
            patch.object(template_files, "UPLOAD_DIR", local_folder),
            patch.object(upload_storage, "get_settings", return_value=SimpleNamespace(upload_bucket="test-private")),
            patch.object(upload_storage, "bucket_client") as bucket_client,
        ):
            bucket = bucket_client.return_value
            response = self.upload("Students")
            self.assertEqual(response.status_code, 201, response.text)
            file_id = response.json()["id"]
            with self.Session() as db:
                file = db.get(TemplateFile, file_id)
                key = file.file_path
                self.assertTrue(key.startswith("uploads/coordinator_files/"))
                file.file_path = "C:\\old-backend\\" + key.replace("/", "\\")
                db.commit()
            content = b"FYP template content"
            bucket.put_object.assert_called_once_with(
                Bucket="test-private", Key=key, Body=content, ContentType="text/plain",
            )
            self.assertFalse(local_folder.exists())

            self.current_role = "collaborator"
            self.assertEqual(self.client.get(f"/api/template-files/{file_id}/download").status_code, 403)
            bucket.get_object.assert_not_called()

            self.current_role = "student"
            body = BytesIO(content)
            bucket.get_object.return_value = {"Body": StreamingBody(body, len(content)), "ContentLength": len(content)}
            response = self.client.get(f"/api/template-files/{file_id}/download")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.content, content)
            self.assertTrue(body.closed)
            bucket.get_object.assert_called_once_with(Bucket="test-private", Key=key)

            self.current_role = "coordinator"
            self.assertEqual(self.client.delete(f"/api/template-files/{file_id}").status_code, 204)
            bucket.delete_object.assert_called_once_with(Bucket="test-private", Key=key)


if __name__ == "__main__":
    unittest.main()
