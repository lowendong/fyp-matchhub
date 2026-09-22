import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.academic_submission import AcademicProjectSubmission
from app.models.collaborator_request import CollaboratorRequest
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.collaborator_progress import get_collaborator_project_progress
from app.services.collaborator_tracking import sync_collaborator_assignments


class CollaboratorProgressTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def tearDown(self):
        self.engine.dispose()

    def test_only_linked_project_is_visible_with_real_progress(self):
        with self.Session() as db:
            collaborator = self.make_user(db, "Partner", "One", "partner.one@test.local", UserRole.collaborator)
            self.make_user(db, "Partner", "Two", "partner.two@test.local", UserRole.collaborator)
            student_a = self.make_user(db, "Student", "A", "student-a@test.local", UserRole.student)
            student_b = self.make_user(db, "Student", "B", "student-b@test.local", UserRole.student)
            supervisor = self.make_user(db, "Lecturer", "A", "lecturer-a@test.local", UserRole.lecturer)
            db.flush()
            db.add_all([
                StudentProfile(user_id=student_a.id, full_name="Student A", matric_number="A001"),
                StudentProfile(user_id=student_b.id, full_name="Student B", matric_number="B001"),
            ])
            title_a = self.make_title(db, supervisor.id, "Visible project", "Partner One")
            title_b = self.make_title(db, supervisor.id, "Hidden project", "Partner Two")
            db.flush()
            project_a = self.make_project(db, student_a.id, supervisor.id, title_a)
            self.make_project(db, student_b.id, supervisor.id, title_b)
            db.flush()
            for submission_type in ("monitoring", "viva"):
                db.add(AcademicProjectSubmission(
                    project_allocation_id=project_a.id,
                    submission_type=submission_type,
                    link_url=f"https://example.test/{submission_type}",
                    submitted_by_user_id=student_a.id,
                ))
            db.add(CollaboratorRequest(
                project_allocation_id=project_a.id, student_user_id=student_a.id,
                name="Partner One", email=collaborator.email, consent_confirmed=True,
                status="approved",
            ))
            db.flush()
            sync_collaborator_assignments(db)
            db.commit()

            result = get_collaborator_project_progress(db=db, current_user=collaborator)

            self.assertEqual(result["summary"]["total_projects"], 1)
            self.assertEqual(result["summary"]["in_progress"], 1)
            self.assertEqual(result["projects"][0]["project_title"], "Visible project")
            self.assertEqual(result["projects"][0]["progress_percentage"], 67)
            self.assertEqual(
                [item["is_submitted"] for item in result["projects"][0]["milestones"]],
                [True, True, False],
            )
            self.assertNotIn("link_url", result["projects"][0]["milestones"][0])

    def test_partial_name_does_not_create_access(self):
        with self.Session() as db:
            collaborator = self.make_user(db, "Partner", "One", "partner.one@test.local", UserRole.collaborator)
            student = self.make_user(db, "Student", "A", "student-a@test.local", UserRole.student)
            supervisor = self.make_user(db, "Lecturer", "A", "lecturer-a@test.local", UserRole.lecturer)
            db.flush()
            title = self.make_title(db, supervisor.id, "No partial matching", "Partner")
            db.flush()
            self.make_project(db, student.id, supervisor.id, title)
            db.flush()
            self.assertEqual(sync_collaborator_assignments(db), 0)
            result = get_collaborator_project_progress(db=db, current_user=collaborator)
            self.assertEqual(result["projects"], [])

    def test_non_collaborator_is_forbidden(self):
        with self.Session() as db:
            lecturer = self.make_user(db, "Student", "A", "student@test.local", UserRole.student)
            db.flush()
            with self.assertRaises(HTTPException) as context:
                get_collaborator_project_progress(db=db, current_user=lecturer)
            self.assertEqual(context.exception.status_code, 403)

    @staticmethod
    def make_user(db, first_name, last_name, email, role):
        user = User(first_name=first_name, last_name=last_name, email=email, password_hash="test", role=role, is_active=True)
        db.add(user)
        return user

    @staticmethod
    def make_title(db, lecturer_id, title, collaborator):
        row = FypTitle(
            lecturer_user_id=lecturer_id,
            title=title,
            potential_collaborator=collaborator,
            quota=1,
            allocated_count=1,
            status=FypTitleStatus.approved,
        )
        db.add(row)
        return row

    @staticmethod
    def make_project(db, student_id, supervisor_id, title):
        row = StudentProjectAllocation(
            student_user_id=student_id,
            source_type="ranked_title",
            fyp_title_id=title.id,
            supervisor_user_id=supervisor_id,
            project_title=title.title,
            selected_rank=1,
            is_active=True,
        )
        db.add(row)
        return row


if __name__ == "__main__":
    unittest.main()
