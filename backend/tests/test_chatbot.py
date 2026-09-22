import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.chatbot import ChatbotTurn
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.routers.chatbot import router, _active_users
from app.services.chatbot import build_context, configuration_status, generate_answer


def settings(**changes):
    values = dict(chatbot_free_tier_confirmed=True, chatbot_gemini_api_key="test-secret", gemini_api_key="", chatbot_model="gemini-3.5-flash-lite", chatbot_timeout_seconds=40)
    return SimpleNamespace(**(values | changes))


class ChatbotTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.first = self.add_user("first", UserRole.student)
        self.second = self.add_user("second", UserRole.student)
        self.lecturer = self.add_user("lecturer", UserRole.lecturer)
        self.current = self.first
        self.db.add_all([
            StudentProfile(user_id=self.first.id, technical_skills="Python", email="private@example.com", matric_number="PRIVATE-ID", extracted_text_preview="PRIVATE DOCUMENT"),
            StudentProfile(user_id=self.second.id, technical_skills="OTHER STUDENT SECRET"),
            ChatbotTurn(user_id=self.second.id, question="Other question", answer="Other answer", sources=[], model="test"),
        ])
        self.db.commit()
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_db] = lambda: self.db
        self.app.dependency_overrides[get_current_user] = lambda: self.current
        self.client = TestClient(self.app)
        self.config = patch("app.routers.chatbot.get_settings", return_value=settings())
        self.config.start()

    def add_user(self, name, role):
        user = User(first_name=name, last_name="Test", email=name + "@example.com", password_hash="unused", role=role, is_active=True)
        self.db.add(user)
        self.db.commit()
        return user

    def tearDown(self):
        self.config.stop()
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def test_authentication_and_student_role(self):
        self.current = self.lecturer
        for path in ("status", "history"):
            self.assertEqual(self.client.get("/api/chatbot/" + path).status_code, 403)
        self.assertEqual(self.client.post("/api/chatbot/ask", json={"question": "Hello"}).status_code, 403)
        del self.app.dependency_overrides[get_current_user]
        self.assertEqual(self.client.get("/api/chatbot/history").status_code, 401)
        self.assertEqual(self.client.post("/api/chatbot/ask", json={"question": "Hello"}).status_code, 401)

    def test_question_validation_and_no_identity_override(self):
        for body in ({"question": "  "}, {"question": "x" * 2001}, {"question": "hello", "student_id": self.second.id}, {"question": "hello", "history": []}):
            self.assertEqual(self.client.post("/api/chatbot/ask", json=body).status_code, 422)

    def test_private_context_and_history_isolation(self):
        records, _ = build_context(self.db, self.first)
        text = json.dumps(records)
        self.assertIn("Python", text)
        for secret in ("OTHER STUDENT SECRET", "private@example.com", "PRIVATE-ID", "PRIVATE DOCUMENT"):
            self.assertNotIn(secret, text)
        self.assertEqual(self.client.get("/api/chatbot/history").json(), [])

    @patch("app.routers.chatbot.generate_answer", return_value="Choose five approved titles.")
    def test_success_persists_and_followup_uses_own_history(self, generate):
        response = self.client.post("/api/chatbot/ask", json={"question": " How do I rank? "})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["question"], "How do I rank?")
        self.assertEqual(generate.call_args.args[3], [])
        response = self.client.post("/api/chatbot/ask", json={"question": "And then?"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([t.question for t in generate.call_args.args[3]], ["How do I rank?"])
        self.assertEqual(len(self.client.get("/api/chatbot/history").json()), 2)
        self.current = self.second
        self.assertEqual([t["question"] for t in self.client.get("/api/chatbot/history").json()], ["Other question"])

    @patch("app.routers.chatbot.generate_answer", side_effect=HTTPException(429, "Quota reached"))
    def test_provider_failure_does_not_save_partial_turn(self, generate):
        self.assertEqual(self.client.post("/api/chatbot/ask", json={"question": "Hello"}).status_code, 429)
        self.assertEqual(self.client.get("/api/chatbot/history").json(), [])
        self.assertNotIn(self.first.id, _active_users)

    def test_parallel_question_is_rejected(self):
        _active_users.add(self.first.id)
        try:
            self.assertEqual(self.client.post("/api/chatbot/ask", json={"question": "Hello"}).status_code, 429)
        finally:
            _active_users.discard(self.first.id)

    def test_default_configuration_blocks_api(self):
        with patch("app.services.chatbot.urlopen") as network:
            for config in (settings(chatbot_free_tier_confirmed=False), settings(chatbot_gemini_api_key=""), settings(chatbot_model="paid-model")):
                self.assertFalse(configuration_status(config)["ready"])
                with self.assertRaises(HTTPException):
                    generate_answer(config, "hello", {}, [])
            network.assert_not_called()

    @patch("app.services.chatbot.urlopen")
    def test_gemini_payload_and_response(self, network):
        network.return_value.__enter__.return_value.read.return_value = json.dumps({"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "Answer"}]}}]}).encode()
        answer = generate_answer(settings(), "Question", {"programme": "Computing"}, [])
        self.assertEqual(answer, "Answer")
        request = network.call_args.args[0]
        self.assertNotIn("test-secret", request.full_url)
        body = json.loads(request.data)
        self.assertNotIn("tools", body)
        self.assertEqual(body["generationConfig"]["maxOutputTokens"], 1000)
        self.assertIn("Question", body["contents"][-1]["parts"][0]["text"])
        self.assertEqual(network.call_count, 1)

    def test_provider_errors_are_sanitized_without_retry(self):
        for error, code in ((HTTPError("url", 429, "secret", {}, None), 429), (HTTPError("url", 403, "secret", {}, None), 503), (URLError("secret"), 503), (TimeoutError("secret"), 503)):
            with patch("app.services.chatbot.urlopen", side_effect=error) as network:
                with self.assertRaises(HTTPException) as result:
                    generate_answer(settings(), "Hello", {}, [])
                self.assertEqual(result.exception.status_code, code)
                self.assertNotIn("secret", result.exception.detail)
                self.assertEqual(network.call_count, 1)

    def test_empty_blocked_truncated_and_malformed_responses(self):
        responses = [{}, [], {"candidates": [{"finishReason": "SAFETY"}]}, {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": "Partial"}]}}]}, {"candidates": [{"finishReason": "STOP", "content": {"parts": []}}]}]
        for response in responses:
            with patch("app.services.chatbot.urlopen") as network:
                network.return_value.__enter__.return_value.read.return_value = json.dumps(response).encode()
                with self.assertRaises(HTTPException) as error:
                    generate_answer(settings(), "Hello", {}, [])
                self.assertEqual(error.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
