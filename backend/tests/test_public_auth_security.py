import secrets
import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import DEVELOPMENT_SECRET_KEY, Settings
from app.db import Base, get_db
from app.models.user import User, UserRole
from app.routers.auth import router
from app.seed import DEMO_USERS
from app.services.auth_limits import AUTH_LIMITS
from app.services.security import hash_password
from scripts.create_staff_user import main as create_staff_user


PASSWORD = "Existing-Test-Password!"


class PublicAuthSecurityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old_hash = hash_password(PASSWORD)

    def setUp(self):
        engine = create_engine(
            "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.session = sessionmaker(bind=engine)
        self.settings = Settings(
            _env_file=None,
            environment="production",
            secret_key=secrets.token_urlsafe(32),
            frontend_origin="https://demo.example.com",
            smtp_username="test@example.com",
            smtp_password="test-only",
        )
        for module in ("app.routers.auth", "app.services.security"):
            mock = patch(f"{module}.get_settings", return_value=self.settings)
            mock.start()
            self.addCleanup(mock.stop)

        def sessions():
            with self.session() as db:
                yield db

        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = sessions
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def add_existing(self, email, role, password_hash=None):
        with self.session() as db:
            row = User(
                first_name="Existing", last_name="Account", email=email, role=role,
                password_hash=password_hash or self.old_hash,
            )
            db.add(row)
            db.commit()
            return row.id

    def login(self, email, role=UserRole.student, password=PASSWORD):
        return self.client.post("/auth/login", json={"email": email, "role": role.value, "password": password})

    def registration(self, email, role):
        return self.client.post("/auth/register", json={
            "first_name": "New", "last_name": "Account", "email": email, "role": role.value, "password": PASSWORD,
        })

    def test_existing_password_and_account_id_are_preserved_for_every_role(self):
        for role in UserRole:
            with self.subTest(role=role):
                email = f"{role.value}@example.com"
                original_id = self.add_existing(email, role)
                result = self.login(email, role)
                self.assertEqual(result.status_code, 200, result.text)
                self.assertEqual(result.json()["user"]["id"], original_id)
                headers = {"Authorization": "Bearer " + result.json()["access_token"]}
                current = self.client.get("/auth/me", headers=headers)
                self.assertEqual(current.json()["role"], role.value)
                with self.session() as db:
                    self.assertEqual(db.get(User, original_id).password_hash, self.old_hash)

    def test_public_sign_up_allows_student_and_academic_roles_with_matching_login(self):
        expected_accounts = {}
        for role in (UserRole.student, UserRole.lecturer, UserRole.coordinator):
            with self.subTest(role=role):
                email = f"new-{role.value}@example.com"
                expected_accounts[email] = role
                result = self.registration(email, role)
                self.assertEqual(result.status_code, 201, result.text)
                self.assertEqual(result.json()["user"]["role"], role.value)
                login = self.login(email, role)
                self.assertEqual(login.status_code, 200, login.text)
                self.assertEqual(login.json()["user"]["id"], result.json()["user"]["id"])

        # A collaborator needs an approved email address, and "admin" is not a role.
        self.assertEqual(self.registration("collaborator@example.com", UserRole.collaborator).status_code, 403)
        self.assertEqual(self.client.post("/auth/register", json={
            "first_name": "New", "last_name": "Account", "email": "admin@example.com", "role": "admin", "password": PASSWORD,
        }).status_code, 422)
        with self.session() as db:
            self.assertEqual(dict(db.execute(select(User.email, User.role)).all()), expected_accounts)

    def test_a_password_from_the_previous_longer_signup_limit_still_works(self):
        email = "legacy@example.com"
        password = "Existing password " * 5
        old_hash = hash_password(password)
        self.add_existing(email, UserRole.lecturer, old_hash)
        self.assertEqual(self.login(email, UserRole.lecturer, password).status_code, 200)

    def test_imported_demo_password_is_blocked_without_overwriting_the_account(self):
        _, _, email, default_password, role = DEMO_USERS[-1]
        original_hash = hash_password(default_password)
        user_id = self.add_existing(email, role, original_hash)
        self.assertEqual(self.login(email, role, default_password).status_code, 401)
        with self.session() as db:
            user = db.get(User, user_id)
            self.assertEqual(user.password_hash, original_hash)
            self.assertTrue(user.is_active)
            user.password_hash = self.old_hash
            db.commit()
        self.assertEqual(self.login(email, role).status_code, 200)

    def test_rate_limit_persists_across_requests_and_resets_after_the_window(self):
        with patch.dict(AUTH_LIMITS, {"login": (2, 20, 600)}), patch("app.services.auth_limits.time", return_value=1000) as now:
            for _ in range(2):
                self.assertEqual(self.login("missing@example.com").status_code, 401)
            throttled = self.login("missing@example.com")
            self.assertEqual(throttled.status_code, 429)
            self.assertEqual(throttled.headers["Retry-After"], "600")
            now.return_value = 1600
            self.assertEqual(self.login("missing@example.com").status_code, 401)

    def test_hosted_password_reset_uses_https_delivery_without_smtp(self):
        email = "existing@example.com"
        self.add_existing(email, UserRole.student)
        self.settings.smtp_username = ""
        self.settings.smtp_password = ""
        self.settings.brevo_api_key = "mock-test-key"
        self.settings.brevo_from_email = "sender@example.com"
        endpoint = "https://api.brevo.com/v3/smtp/email"
        accepted = httpx.Response(201, request=httpx.Request("POST", endpoint))

        with (
            patch("app.services.email.get_settings", return_value=self.settings),
            patch("app.services.email.httpx.post", return_value=accepted) as post,
        ):
            known = self.client.post("/auth/request-password-reset", json={"email": email})
            unknown = self.client.post("/auth/request-password-reset", json={"email": "missing@example.com"})

        self.assertEqual(known.status_code, 200)
        self.assertEqual(known.json(), unknown.json())
        post.assert_called_once()
        self.assertEqual(post.call_args.args, (endpoint,))
        self.assertEqual(post.call_args.kwargs["json"]["to"], [{"email": email}])
        self.assertEqual(self.login(email).status_code, 200)

    def test_reset_response_is_generic_and_reset_invalidates_existing_session(self):
        email = "existing@example.com"
        self.add_existing(email, UserRole.student)
        issued = self.login(email).json()["access_token"]
        with patch("app.routers.auth.send_password_reset_code") as send:
            known = self.client.post("/auth/request-password-reset", json={"email": email})
            unknown = self.client.post("/auth/request-password-reset", json={"email": "missing@example.com"})
            self.assertEqual(known.status_code, 200)
            self.assertEqual(known.json(), unknown.json())
            send.assert_called_once()
            sent_to, code = send.call_args.args
            self.assertEqual(sent_to, email)

        new_password = "Replacement-Test-Password!"
        reset_input = {
            "email": email, "code": code, "new_password": new_password, "confirm_new_password": new_password,
        }
        self.assertEqual(self.client.post("/auth/reset-password", json=reset_input).status_code, 200)
        self.assertEqual(self.client.get("/auth/me", headers={"Authorization": f"Bearer {issued}"}).status_code, 401)
        self.assertEqual(self.client.post("/auth/reset-password", json=reset_input).status_code, 400)
        self.assertEqual(self.login(email).status_code, 401)
        self.assertEqual(self.login(email, password=new_password).status_code, 200)

    def test_production_rejects_the_default_key_and_an_http_frontend(self):
        with self.assertRaisesRegex(RuntimeError, "SECRET_KEY"):
            self.settings.model_copy(update={"secret_key": DEVELOPMENT_SECRET_KEY}).validate_deployment()
        with self.assertRaisesRegex(RuntimeError, "FRONTEND_ORIGIN"):
            self.settings.model_copy(update={"frontend_origin": "http://demo.example.com"}).validate_deployment()
        self.settings.validate_deployment()

    def test_private_staff_creation_preserves_existing_accounts(self):
        existing = self.add_existing("existing@example.com", UserRole.coordinator)
        arguments = [
            "create_staff_user", "new@example.com", "--role", "lecturer", "--first-name", "New", "--last-name", "Staff",
        ]
        with patch("scripts.create_staff_user.SessionLocal", self.session), \
             patch("scripts.create_staff_user.get_settings", return_value=self.settings), \
             patch("scripts.create_staff_user.getpass", return_value=PASSWORD), \
             patch("builtins.print"), patch("sys.argv", arguments):
            create_staff_user()
            arguments[1] = "existing@example.com"
            with patch("sys.stderr"), self.assertRaises(SystemExit):
                create_staff_user()
        self.assertEqual(self.login("new@example.com", UserRole.lecturer).status_code, 200)
        with self.session() as db:
            user = db.get(User, existing)
            self.assertEqual(user.role, UserRole.coordinator)
            self.assertEqual(user.password_hash, self.old_hash)
