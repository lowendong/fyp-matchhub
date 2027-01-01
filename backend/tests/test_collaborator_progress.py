import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.academic_submission import AcademicProjectSubmission
from app.models.application import StudentOwnProposal
from app.models.collaborator_request import CollaboratorRequest
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.collaborator_progress import get_collaborator_project_progress, get_collaborator_project_details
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
            title_a.description = "Build a community project."
            title_a.expected_outcome = "An evaluated prototype."
            title_a.required_skills = "Python, Database Design"
            title_a.preferred_skills = "React"
            title_a.prerequisite_courses = "Software Engineering"
            title_a.tools = "VS Code"
            db.flush()
            project_a = self.make_project(db, student_a.id, supervisor.id, title_a)
            project_b = self.make_project(db, student_b.id, supervisor.id, title_b)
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
            first, second = result["projects"][0]["phases"]
            self.assertEqual((first["progress_percentage"], second["progress_percentage"]), (67, 0))
            self.assertEqual([item["is_submitted"] for item in first["milestones"]], [True, True, False])
            self.assertNotIn("link_url", first["milestones"][0])
            details = get_collaborator_project_details(project_a.id, db, collaborator)
            self.assertEqual(details["description"], title_a.description)
            self.assertEqual(details["expected_outcome"], title_a.expected_outcome)
            self.assertEqual(details["required_skills"], title_a.required_skills)
            self.assertEqual(details["preferred_skills"], title_a.preferred_skills)
            self.assertEqual(details["prerequisite_courses"], title_a.prerequisite_courses)
            self.assertEqual(details["tools"], title_a.tools)
            self.assertEqual(details["student_email"], student_a.email)
            self.assertEqual(details["supervisor_email"], supervisor.email)
            self.assertEqual(details["phases"], result["projects"][0]["phases"])
            for project_id, user in ((project_b.id, collaborator), (project_a.id, supervisor), (99999, collaborator)):
                with self.subTest(project_id=project_id, user=user.email), self.assertRaises(HTTPException) as error:
                    get_collaborator_project_details(project_id, db, user)
                self.assertEqual(error.exception.status_code, 404)

    def test_each_phase_has_its_own_progress_and_both_are_needed_to_complete(self):
        with self.Session() as db:
            collaborator = self.make_user(db, "Partner", "One", "partner@test.local", UserRole.collaborator)
            student = self.make_user(db, "Student", "A", "student@test.local", UserRole.student)
            supervisor = self.make_user(db, "Lecturer", "A", "lecturer@test.local", UserRole.lecturer)
            db.flush()
            title = self.make_title(db, supervisor.id, "Two phase project", "Partner")
            db.flush()
            allocation = self.make_project(db, student.id, supervisor.id, title)
            db.flush()
            db.add(CollaboratorRequest(project_allocation_id=allocation.id, student_user_id=student.id,
                                       name="Partner", email=collaborator.email, consent_confirmed=True, status="approved"))
            db.flush()
            sync_collaborator_assignments(db)
            db.commit()

            def submit(phase, *submission_types):
                db.add_all([AcademicProjectSubmission(
                    project_allocation_id=allocation.id, project_phase=phase, submission_type=submission_type,
                    link_url="https://example.test/file", submitted_by_user_id=student.id,
                ) for submission_type in submission_types])
                db.commit()

            def check(percentages, overall_status):
                result = get_collaborator_project_progress(db=db, current_user=collaborator)
                project = result["projects"][0]
                self.assertEqual([phase["label"] for phase in project["phases"]], ["Academic Project 1", "Academic Project 2"])
                self.assertEqual([phase["progress_percentage"] for phase in project["phases"]], percentages)
                self.assertEqual(project["overall_status"], overall_status)
                self.assertEqual(
                    {key: result["summary"][key] for key in ("not_started", "in_progress", "completed")},
                    {key: int(key == overall_status.lower().replace(" ", "_")) for key in ("not_started", "in_progress", "completed")},
                )

            check([0, 0], "Not started")
            submit(2, "monitoring")
            check([0, 33], "In progress")
            submit(1, "monitoring", "viva", "final_report")
            # Finishing only Academic Project 1 used to show the whole project as 100% Completed.
            check([100, 33], "In progress")
            submit(2, "viva", "final_report")
            check([100, 100], "Completed")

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
            with self.assertRaises(HTTPException) as context:
                get_collaborator_project_details(1, db, lecturer)
            self.assertEqual(context.exception.status_code, 403)

    def test_own_proposal_details_use_the_assigned_proposal(self):
        with self.Session() as db:
            collaborator = self.make_user(db, "Partner", "Own", "partner-own@test.local", UserRole.collaborator)
            student = self.make_user(db, "Student", "Own", "student-own@test.local", UserRole.student)
            supervisor = self.make_user(db, "Lecturer", "Own", "lecturer-own@test.local", UserRole.lecturer)
            db.flush()
            proposal = StudentOwnProposal(student_id=student.id, lecturer_user_id=supervisor.id,
                                          title="Own proposed project", status="Approved",
                                          description="Own proposal description.", expected_outcome="Own proposal deliverable.", tools="React, Python")
            db.add(proposal)
            db.flush()
            allocation = StudentProjectAllocation(student_user_id=student.id, supervisor_user_id=supervisor.id,
                                                   source_type="own_proposal", own_proposal_id=proposal.id,
                                                   project_title=proposal.title, project_area="Software Engineering")
            db.add(allocation)
            db.flush()
            db.add(CollaboratorRequest(project_allocation_id=allocation.id, student_user_id=student.id,
                                       name="Own Partner", email=collaborator.email, consent_confirmed=True, status="approved"))
            db.flush()
            sync_collaborator_assignments(db)
            db.commit()

            details = get_collaborator_project_details(allocation.id, db, collaborator)
            self.assertEqual(details["source_type"], "own_proposal")
            self.assertEqual(details["description"], proposal.description)
            self.assertEqual(details["expected_outcome"], proposal.expected_outcome)
            self.assertEqual(details["tools"], proposal.tools)
            self.assertIsNone(details["required_skills"])
            self.assertEqual(details["project_area"], "Software Engineering")
            self.assertEqual([phase["progress_percentage"] for phase in details["phases"]], [0, 0])

    def test_details_recheck_approval_email_and_active_allocation(self):
        with self.Session() as db:
            collaborator = self.make_user(db, "Partner", "One", "partner@test.local", UserRole.collaborator)
            student = self.make_user(db, "Student", "A", "student@test.local", UserRole.student)
            supervisor = self.make_user(db, "Lecturer", "A", "lecturer@test.local", UserRole.lecturer)
            db.flush()
            title = self.make_title(db, supervisor.id, "Restricted project", "Partner")
            db.flush()
            allocation = self.make_project(db, student.id, supervisor.id, title)
            db.flush()
            request = CollaboratorRequest(project_allocation_id=allocation.id, student_user_id=student.id,
                                          name="Partner", email=collaborator.email, consent_confirmed=True, status="approved")
            db.add(request)
            db.flush()
            sync_collaborator_assignments(db)
            db.commit()
            self.assertEqual(get_collaborator_project_details(allocation.id, db, collaborator)["project_title"], title.title)
            for request_status in ("pending", "rejected"):
                request.status = request_status
                db.commit()
                with self.subTest(status=request_status), self.assertRaises(HTTPException) as error:
                    get_collaborator_project_details(allocation.id, db, collaborator)
                self.assertEqual(error.exception.status_code, 404)
            request.status = "approved"
            request.email = "replacement@test.local"
            db.commit()
            with self.assertRaises(HTTPException) as error:
                get_collaborator_project_details(allocation.id, db, collaborator)
            self.assertEqual(error.exception.status_code, 404)
            request.email = collaborator.email
            allocation.is_active = False
            db.commit()
            with self.assertRaises(HTTPException) as error:
                get_collaborator_project_details(allocation.id, db, collaborator)
            self.assertEqual(error.exception.status_code, 404)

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
