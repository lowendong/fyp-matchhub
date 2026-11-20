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
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.routers.chatbot import router, _active_users
from app.services import document_ai
from app.services.chatbot import build_context, configuration_status, generate_answer


def settings(**changes):
    values = dict(chatbot_free_tier_confirmed=True, chatbot_gemini_api_key="test-secret", gemini_api_key="", gemini_model="gemini-3.5-flash-lite", chatbot_model="gemini-3.5-flash-lite", chatbot_timeout_seconds=40)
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

    @patch("app.services.chatbot.urlopen")
    def test_collaborator_can_chat_using_its_own_history_and_guide(self, network):
        network.return_value.__enter__.return_value.read.return_value = json.dumps({"candidates": [{
            "finishReason": "STOP", "content": {"parts": [{"text": "Open Progress Tracking to see your related projects."}]},
        }]}).encode()
        self.current = self.add_user("collaborator", UserRole.collaborator)
        self.assertTrue(self.client.get("/api/chatbot/status").json()["ready"])
        self.assertEqual(self.client.get("/api/chatbot/history").json(), [])

        question = "Where do I check my project progress?"
        response = self.client.post("/api/chatbot/ask", json={"question": question})
        self.assertEqual(response.status_code, 200, response.text)
        reply = response.json()
        self.assertIn("Progress Tracking", reply["answer"])
        self.assertEqual([source["path"] for source in reply["sources"]], [
            "/collaborator/progress", "/collaborator/template", "/collaborator/messages",
        ])
        payload = json.loads(network.call_args.args[0].data)
        self.assertIn("Universiti Malaya collaborators", payload["systemInstruction"]["parts"][0]["text"])
        self.assertEqual(len(payload["contents"]), 1)
        context = json.loads(payload["contents"][0]["parts"][0]["text"])
        self.assertEqual(context, {"current_records": {"role": "collaborator"}, "question": question})
        self.assertEqual(self.client.get("/api/chatbot/history").json(), [reply])

        account_reply = self.client.post("/api/chatbot/ask", json={"question": "What is my name?"}).json()
        self.assertEqual(account_reply["sources"], [{"label": "My profile", "path": "/collaborator/profile"}])
        self.assertEqual(account_reply["answer"], "Your saved name is collaborator Test.")
        self.assertEqual(network.call_count, 1)
        self.current = self.first
        self.assertEqual(self.client.get("/api/chatbot/history").json(), [])

    @patch("app.routers.chatbot.generate_answer", return_value="An FYP answer")
    def test_name_uses_signed_in_profile_or_account_and_stays_out_of_gemini_history(self, generate):
        profile = self.db.query(StudentProfile).filter_by(user_id=self.first.id).one()
        profile.full_name = "Saved Profile Name"
        self.db.commit()

        with patch("app.routers.chatbot.get_settings", return_value=settings(chatbot_free_tier_confirmed=False)):
            response = self.client.post("/api/chatbot/ask", json={"question": "what is my name"})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["answer"], "Your saved name is Saved Profile Name.")
            self.assertEqual(response.json()["model"], "account-record")
        generate.assert_not_called()

        response = self.client.post("/api/chatbot/ask", json={"question": "How do I rank?"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(generate.call_args.args[3], [])
        self.assertNotIn("Saved Profile Name", json.dumps(generate.call_args.args[2]))

        self.current = self.second
        response = self.client.post("/api/chatbot/ask", json={"question": "What's my full name?"})
        self.assertEqual(response.json()["answer"], "Your saved name is second Test.")

    @patch.object(document_ai.genai, "Client")
    def test_document_extraction_uses_the_confirmed_free_project_or_local_rules(self, client):
        for changes in ({"chatbot_free_tier_confirmed": False}, {"gemini_model": "paid-model"}, {"chatbot_gemini_api_key": ""}):
            config = settings(**changes)
            with patch.object(document_ai, "settings", config):
                document_ai.extract_with_gemini("Sample document")
        client.assert_not_called()

        config = settings(gemini_api_key="unconfirmed-other-key")
        client.return_value.models.generate_content.return_value.text = '{"full_name": "Test Student"}'
        with patch.object(document_ai, "settings", config):
            result = document_ai.extract_with_gemini("Sample document")
        self.assertEqual(result.full_name, "Test Student")
        client.assert_called_once_with(api_key=config.chatbot_gemini_api_key, vertexai=False)
        self.assertEqual(client.return_value.models.generate_content.call_args.kwargs["model"], "gemini-3.5-flash-lite")

    @patch("app.services.suitability_engine.get_sentence_model", return_value=None)
    @patch("app.services.chatbot.urlopen")
    def test_title_question_uses_available_department_titles_and_official_scores(self, network, _model):
        profile = self.db.query(StudentProfile).filter_by(user_id=self.first.id).one()
        profile.programme = "Software Engineering"
        other_lecturer = self.add_user("other-lecturer", UserRole.lecturer)
        self.db.add(LecturerProfile(user_id=other_lecturer.id, department="Information System"))
        java = FypTitle(lecturer_user_id=self.lecturer.id, title="Java Library Management System", required_skills="Java", status=FypTitleStatus.approved)
        python = FypTitle(lecturer_user_id=self.lecturer.id, title="Python Student Scheduling System", required_skills="Python", status=FypTitleStatus.approved, allocated_count=1)
        full = FypTitle(lecturer_user_id=self.lecturer.id, title="Full Python Project Listing", required_skills="Python", status=FypTitleStatus.approved)
        pending = FypTitle(lecturer_user_id=self.lecturer.id, title="Pending Python Project Listing", required_skills="Python", status=FypTitleStatus.pending)
        other = FypTitle(lecturer_user_id=other_lecturer.id, title="Other Department Python Project", required_skills="Python", status=FypTitleStatus.approved)
        self.db.add_all([java, python, full, pending, other])
        self.db.flush()
        self.db.add(StudentProjectAllocation(student_user_id=self.second.id, supervisor_user_id=self.lecturer.id,
                                             source_type="ranked_title", fyp_title_id=full.id, project_title=full.title))
        self.db.commit()
        choices = [
            {"project_id": full.id, "reason": "This must be ignored."},
            {"project_id": python.id, "reason": "It uses the Python skills in your profile."},
        ]
        network.return_value.__enter__.return_value.read.return_value = json.dumps({
            "candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(choices)}]}}],
        }).encode()

        response = self.client.post("/api/chatbot/ask", json={"question": "which is title fyp suitable for me"})

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["answer"], f"1. {python.title} (100%)\nIt uses the Python skills in your profile.")
        body = json.loads(network.call_args.args[0].data)
        records = json.loads(body["contents"][-1]["parts"][0]["text"])["current_records"]
        candidates = records["title_recommendations"]["candidates"]
        self.assertEqual([title["project_id"] for title in candidates], [python.id, java.id])
        self.assertEqual(candidates[0]["available_places"], 1)
        self.assertEqual(network.call_count, 1)

        response = self.client.post("/api/chatbot/ask", json={"question": "Which one is best for Java?"})
        self.assertEqual(response.status_code, 200, response.text)
        body = json.loads(network.call_args.args[0].data)
        self.assertEqual(body["generationConfig"]["responseMimeType"], "application/json")

    def test_title_recommendations_explain_missing_programme_or_empty_catalogue(self):
        question = "Recommend an FYP title"
        records, _ = build_context(self.db, self.first, question)
        self.assertIn("My Profile", records["title_recommendations"]["reason"])
        profile = self.db.query(StudentProfile).filter_by(user_id=self.first.id).one()
        profile.programme = "Software Engineering"
        records, _ = build_context(self.db, self.first, question)
        self.assertEqual(records["title_recommendations"]["candidates"], [])
        self.assertIn("no approved titles", records["title_recommendations"]["reason"])

    @patch("app.routers.chatbot.generate_answer", return_value="Choose five approved titles.")
    def test_success_persists_and_followup_uses_own_history(self, generate):
        response = self.client.post("/api/chatbot/ask", json={"question": " How do I rank? "})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["question"], "How do I rank?")
        self.assertNotIn("title_recommendations", generate.call_args.args[2])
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
