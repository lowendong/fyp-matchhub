import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.routers.student_profile import router, reset_profile_ai_fields, update_profile_from_extraction
from app.services import suitability_engine as scoring
from app.services.allocation_engine import build_pair_scores
from app.services.profile_completion import missing_submission_profile_fields
from app.services.student_profile_schema import ensure_student_experience_schema
from app.services.suitability_engine import NO_PROJECT_EXPERIENCE


class ExperienceScoringTest(unittest.TestCase):
    def setUp(self):
        self.student = SimpleNamespace(
            programme="Software Engineering", technical_skills="Python",
            tools_proficiency="Git", completed_courses="Database", ai_summary="Student summary",
            project_experience="Built a student allocation system during an internship.",
        )
        self.project = SimpleNamespace(
            id=1, title="Title must not enter experience comparison",
            required_skills="Python", preferred_skills="Python", tools="Git",
            prerequisite_courses="Database", description="Collect student preferences.",
            expected_outcome="Allocate students to projects with available places.",
        )
        model = patch.object(scoring, "get_sentence_model", return_value=None)
        model.start()
        self.addCleanup(model.stop)

    def test_compares_only_experience_description_and_outcome(self):
        with patch.object(scoring, "calculate_semantic_similarity", return_value=70) as compare:
            result = scoring.calculate_suitability(self.student, self.project)
        compare.assert_called_once_with(
            "built a student allocation system during an internship.",
            "collect student preferences. allocate students to projects with available places.",
        )
        component = result["component_scores"]["semantic_context"]
        self.assertEqual(component["label"], "Project experience relevance")
        self.assertEqual(component["score"], 70)
        # Four category items and two context sections: (400 + 140) / 6.
        self.assertEqual(result["suitability_score"], 90)
        self.assertFalse(any("title must not" in line for line in result["explanation"]))

    def test_experience_does_not_change_category_scores(self):
        before = scoring.calculate_suitability(self.student, self.project)
        self.student.project_experience = "Research on wildlife habitats and conservation."
        after = scoring.calculate_suitability(self.student, self.project)
        for key in ["required_skill_match", "preferred_skill_match", "tool_match", "course_match"]:
            self.assertEqual(before[key], after[key])

    def test_missing_experience_is_excluded_instead_of_scored_zero(self):
        for value in [None, "", "   ", "N/A", "none"]:
            with self.subTest(value=value):
                self.student.project_experience = value
                with patch.object(scoring, "calculate_semantic_similarity") as compare:
                    result = scoring.calculate_suitability(self.student, self.project)
                compare.assert_not_called()
                component = result["component_scores"]["semantic_context"]
                self.assertIsNone(component["score"])
                self.assertFalse(component["assessed"])
                self.assertEqual(component["dynamic_weight"], 0)
                self.assertEqual(result["suitability_score"], 100)
                self.assertEqual(result["component_scores"]["required_skills"]["dynamic_weight"], 25)

    def test_title_and_requirements_cannot_replace_missing_context(self):
        self.project.description = ""
        self.project.expected_outcome = None
        result = scoring.calculate_suitability(self.student, self.project)
        self.assertIsNone(result["semantic_score"])
        self.assertEqual(result["suitability_score"], 100)

    def test_either_context_section_can_be_used(self):
        for field in ["description", "expected_outcome"]:
            with self.subTest(field=field):
                project = SimpleNamespace(**vars(self.project))
                setattr(project, field, None)
                result = scoring.calculate_suitability(self.student, project)
                self.assertTrue(result["component_scores"]["semantic_context"]["assessed"])

    def test_real_zero_relevance_keeps_its_weight(self):
        with patch.object(scoring, "calculate_semantic_similarity", return_value=0):
            result = scoring.calculate_suitability(self.student, self.project)
        component = result["component_scores"]["semantic_context"]
        self.assertTrue(component["assessed"])
        self.assertGreater(component["dynamic_weight"], 0)
        self.assertEqual(result["suitability_score"], 67)

    def test_explicit_no_experience_is_assessed_as_zero(self):
        self.student.project_experience = NO_PROJECT_EXPERIENCE
        with patch.object(scoring, "calculate_semantic_similarity") as compare:
            result = scoring.calculate_suitability(self.student, self.project)
        compare.assert_not_called()
        component = result["component_scores"]["semantic_context"]
        self.assertEqual(component["score"], 0)
        self.assertTrue(component["assessed"])

    def test_allocation_passes_experience_to_shared_scorer(self):
        row = dict(vars(self.student), **vars(self.project))
        row.update(student_id=2, fyp_title_id=1, project_title=self.project.title, rank_position=1)
        with patch("app.services.allocation_engine.calculate_pair_suitability",
                   wraps=scoring.calculate_suitability) as compare:
            build_pair_scores([row])
        self.assertEqual(compare.call_args.args[0].project_experience, self.student.project_experience)

    def test_batch_encodes_each_distinct_text_once_and_preserves_scores(self):
        projects = [self.project, SimpleNamespace(**vars(self.project))]
        projects[1].id = 2
        projects[1].description = "Evaluate an academic scheduling system."
        model = Mock()
        model.encode.side_effect = lambda texts: [[len(text), text.count("a") + 1, text.count("i") + 1] for text in texts]

        with patch.object(scoring, "get_sentence_model", return_value=model):
            expected = [scoring.calculate_suitability(self.student, project) for project in projects]
            model.encode.reset_mock()
            actual = scoring.calculate_suitability_batch(self.student, iter(projects))

        self.assertEqual(actual, expected)
        model.encode.assert_called_once()
        encoded_texts = model.encode.call_args.args[0]
        self.assertEqual(len(encoded_texts), len(set(encoded_texts)))


class ExperiencePersistenceTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:",
                                    connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.user = User(first_name="Experience", last_name="Test", email="experience@test.local",
                         password_hash="test", role=UserRole.student, is_active=True)
        self.db.add(self.user)
        self.db.commit()
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.user
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def test_profile_api_saves_reloads_and_clears_multiline_experience(self):
        experience = "Project: built an allocation system.\nInternship: evaluated student feedback."
        response = self.client.put("/student/me/profile", json={"project_experience": experience})
        self.assertEqual(response.status_code, 200, response.text)
        self.db.expire_all()
        self.assertEqual(self.client.get("/student/me/profile").json()["project_experience"], experience)
        self.client.put("/student/me/profile", json={"programme": "Software Engineering"})
        self.assertEqual(self.client.get("/student/me/profile").json()["project_experience"], experience)
        self.client.put("/student/me/profile", json={"project_experience": ""})
        self.assertEqual(self.client.get("/student/me/profile").json()["project_experience"], "")

    def test_profile_api_reports_missing_submission_fields(self):
        response = self.client.get("/student/me/profile")
        self.assertEqual(response.status_code, 200)
        self.assertIn("previous projects, internship tasks, or research experience",
                      response.json()["submission_missing_fields"])
        self.assertEqual(response.json()["submission_completion_percent"], 22)

    def test_profile_email_matches_login_account_and_repairs_existing_contact_email(self):
        profile = StudentProfile(user_id=self.user.id, email="old-contact@example.com")
        self.db.add(profile)
        self.db.commit()
        response = self.client.get("/student/me/profile")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email"], self.user.email)
        self.db.refresh(profile)
        self.assertEqual(profile.email, self.user.email)

    def test_profile_save_cannot_override_or_clear_registered_email(self):
        registered_email = self.user.email
        for attempted_email in ("different@example.com", None, "invalid"):
            with self.subTest(attempted_email=attempted_email):
                response = self.client.put("/student/me/profile", json={
                    "email": attempted_email, "matric_number": "23052865",
                })
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["email"], registered_email)
                self.assertEqual(response.json()["matric_number"], "23052865")
                self.db.refresh(self.user)
                self.assertEqual(self.user.email, registered_email)

    def test_document_upload_and_recalculation_cannot_replace_registered_email(self):
        registered_email = self.user.email
        with TemporaryDirectory(prefix="fyp-student-email-") as directory, \
                patch("app.routers.student_profile.UPLOAD_DIR", Path(directory)), \
                patch("app.routers.student_profile.extract_text_from_file", return_value="CV text"), \
                patch("app.routers.student_profile.extract_student_profile", return_value={
                    "email": "cv-contact@example.com", "technical_skills": "Python",
                }):
            documents = []
            for filename in ("first.txt", "second.txt"):
                response = self.client.post("/student/me/documents/extract",
                    files={"file": (filename, b"CV text", "text/plain")})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["profile"]["email"], registered_email)
                self.assertEqual(response.json()["profile"]["technical_skills"], "Python")
                documents.append(response.json()["document"]["id"])
            for document_id in documents:
                response = self.client.delete(f"/student/me/documents/{document_id}")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["profile"]["email"], registered_email)
        self.db.refresh(self.user)
        self.assertEqual(self.user.email, registered_email)

    def test_submitted_application_cannot_clear_required_profile_fields(self):
        complete = {
            "full_name": "Experience Test", "matric_number": "23052865",
            "programme": "Software Engineering", "cgpa": 3.25,
            "email": "experience@test.local", "technical_skills": "Python",
            "tools_proficiency": "Git", "completed_courses": "Database",
            "project_experience": NO_PROJECT_EXPERIENCE,
        }
        saved = self.client.put("/student/me/profile", json=complete)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["submission_completion_percent"], 100)
        with patch("app.routers.student_profile.has_submitted_application", return_value=True):
            response = self.client.put("/student/me/profile", json={"project_experience": ""})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get("/student/me/profile").json()["project_experience"],
                         NO_PROJECT_EXPERIENCE)


    def test_document_extraction_and_deletion_preserve_manual_experience(self):
        profile = StudentProfile(user_id=self.user.id, project_experience="My research experience")
        reset_profile_ai_fields(profile, self.user)
        update_profile_from_extraction(profile, {"technical_skills": "Python", "ai_summary": "Summary"})
        self.assertEqual(profile.project_experience, "My research experience")

    def test_existing_schema_upgrade_is_repeatable_and_preserves_data(self):
        old_engine = create_engine("sqlite+pysqlite:///:memory:")
        try:
            with old_engine.begin() as connection:
                connection.execute(text("CREATE TABLE student_profiles (id INTEGER PRIMARY KEY, full_name TEXT)"))
                connection.execute(text("INSERT INTO student_profiles VALUES (1, 'Existing Student')"))
            ensure_student_experience_schema(old_engine)
            ensure_student_experience_schema(old_engine)
            self.assertIn("project_experience", {column["name"] for column in inspect(old_engine).get_columns("student_profiles")})
            with old_engine.connect() as connection:
                row = connection.execute(text("SELECT full_name, project_experience FROM student_profiles")).one()
                self.assertEqual(tuple(row), ("Existing Student", None))
        finally:
            old_engine.dispose()


class ProfileCompletionTest(unittest.TestCase):
    def test_all_profile_fields_are_required_for_application(self):
        profile = SimpleNamespace(
            full_name="Student Name", matric_number="23052865",
            programme="Software Engineering", cgpa=3.25,
            email="student@example.com", technical_skills="Python",
            tools_proficiency="Git", completed_courses="Database",
            project_experience=NO_PROJECT_EXPERIENCE,
        )
        self.assertEqual(missing_submission_profile_fields(profile), [])
        profile.tools_proficiency = ""
        profile.project_experience = "N/A"
        self.assertEqual(missing_submission_profile_fields(profile), [
            "tools proficiency",
            "previous projects, internship tasks, or research experience",
        ])


if __name__ == "__main__":
    unittest.main()
