import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException, Request

from app.models.user import User, UserRole
from app.routers.auth import login
from app.schemas.auth import UserLogin
from app.services.security import DUMMY_PASSWORD_HASH, hash_password


class LoginCredentialMessagesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.password_hash = hash_password("Correct123!")

    def setUp(self):
        self.db = Mock()
        self.request = Request({"type": "http", "client": ("127.0.0.1", 0)})
        self.user = User(id=1, first_name="Test", last_name="Student",
                         email="student@example.com", role=UserRole.student,
                         is_active=True, password_hash=self.password_hash)

    def attempt(self, email="student@example.com", password="Correct123!", role=UserRole.student):
        with patch("app.routers.auth.get_user_by_email", return_value=self.user), \
             patch("app.routers.auth.charge_auth_limit"), \
             patch("app.routers.auth.sync_user_name_from_saved_profile", return_value=False):
            return login(UserLogin(email=email, password=password, role=role), self.request, self.db)

    def assert_rejected(self, message, status_code=401, **credentials):
        with self.assertRaises(HTTPException) as error:
            self.attempt(**credentials)
        self.assertEqual(error.exception.status_code, status_code)
        self.assertEqual(error.exception.detail, message)
        self.db.commit.assert_not_called()

    def test_unknown_email_checks_only_the_dummy_hash(self):
        self.user = None
        with patch("app.routers.auth.verify_password") as verify:
            self.assert_rejected("Invalid email or password", email="unknown@example.com", password="Wrong123!")
            verify.assert_called_once_with("Wrong123!", DUMMY_PASSWORD_HASH)

    def test_registered_email_with_wrong_password(self):
        self.assert_rejected("Invalid email or password", password="Wrong123!")

    def test_registered_email_with_empty_password(self):
        self.assert_rejected("Invalid email or password", password="")

    def test_unknown_email_with_empty_password(self):
        self.user = None
        self.assert_rejected("Invalid email or password", email="unknown@example.com", password="")

    def test_valid_credentials_still_issue_token(self):
        result = self.attempt()
        self.assertTrue(result.access_token)
        self.assertEqual(result.user.email, "student@example.com")
        self.assertEqual(result.user.role, UserRole.student)

    def test_selected_role_is_still_checked(self):
        self.assert_rejected("Selected role does not match this account. Please choose the correct role.",
                             status_code=403, role=UserRole.lecturer)

    def test_inactive_account_is_still_rejected(self):
        self.user.is_active = False
        self.assert_rejected("This account has been deactivated", status_code=403)


if __name__ == "__main__":
    unittest.main()
