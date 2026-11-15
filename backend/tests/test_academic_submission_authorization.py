import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.academic_submission import AcademicProjectSubmission
from app.models.application import StudentOwnProposal
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import PanelAssignment, StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.academic_submissions import get_lecturer_submissions


class AcademicSubmissionAuthorizationTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def tearDown(self):
        self.engine.dispose()

    def test_visibility_uses_project_relationship_not_global_lecturer_role(self):
        with self.Session() as db:
            student_a = self.make_user(db, "Student", "A", "student-a@test.local", UserRole.student)
            student_b = self.make_user(db, "Student", "B", "student-b@test.local", UserRole.student)
            lecturer_a = self.make_user(db, "Lecturer", "A", "lecturer-a@test.local", UserRole.lecturer)
            lecturer_b = self.make_user(db, "Lecturer", "B", "lecturer-b@test.local", UserRole.lecturer)
            lecturer_c = self.make_user(db, "Lecturer", "C", "lecturer-c@test.local", UserRole.lecturer)
            lecturer_d = self.make_user(db, "Lecturer", "D", "lecturer-d@test.local", UserRole.lecturer)
            db.flush()

            db.add_all([
                StudentProfile(user_id=student_a.id, full_name="Student A", matric_number="A001"),
                StudentProfile(user_id=student_b.id, full_name="Student B", matric_number="B001"),
            ])
            proposal_a = StudentOwnProposal(
                student_id=student_a.id,
                lecturer_user_id=lecturer_a.id,
                title="Project A",
                status="Approved",
            )
            title_b = FypTitle(
                lecturer_user_id=lecturer_d.id,
                title="Project B",
                quota=1,
                allocated_count=1,
                status=FypTitleStatus.approved,
            )
            db.add_all([proposal_a, title_b])
            db.flush()

            project_a = StudentProjectAllocation(
                student_user_id=student_a.id,
                source_type="own_proposal",
                own_proposal_id=proposal_a.id,
                supervisor_user_id=lecturer_a.id,
                project_title=proposal_a.title,
                is_active=True,
            )
            project_b = StudentProjectAllocation(
                student_user_id=student_b.id,
                source_type="ranked_title",
                fyp_title_id=title_b.id,
                supervisor_user_id=lecturer_d.id,
                project_title=title_b.title,
                selected_rank=2,
                is_active=True,
            )
            db.add_all([project_a, project_b])
            db.flush()

            db.add_all([
                PanelAssignment(
                    project_allocation_id=project_a.id,
                    panel_one_user_id=lecturer_b.id,
                    panel_two_user_id=lecturer_c.id,
                    status="published",
                    allocation_method="automatic",
                    created_by_user_id=lecturer_d.id,
                ),
                PanelAssignment(
                    project_allocation_id=project_b.id,
                    panel_one_user_id=lecturer_a.id,
                    panel_two_user_id=lecturer_b.id,
                    status="published",
                    allocation_method="automatic",
                    created_by_user_id=lecturer_d.id,
                ),
            ])
            for project, student in ((project_a, student_a), (project_b, student_b)):
                for phase in (1, 2):
                    for submission_type in ("monitoring", "viva", "final_report"):
                        db.add(AcademicProjectSubmission(
                            project_allocation_id=project.id,
                            project_phase=phase,
                            submission_type=submission_type,
                            link_url=f"https://example.test/{project.id}/{phase}/{submission_type}",
                            submitted_by_user_id=student.id,
                        ))
            db.commit()

            visible = get_lecturer_submissions(db=db, current_user=lecturer_a)["submissions"]
            visible_roles = {
                (item["project_title"], item["project_phase"], item["submission_type"]):
                    (item["relationship"], item["can_evaluate"])
                for item in visible
            }
            self.assertEqual(visible_roles, {
                (title, phase, kind): (role, can_evaluate)
                for phase in (1, 2)
                for title, kind, role, can_evaluate in (
                    ("Project A", "monitoring", "Supervisor", False),
                    ("Project A", "viva", "Supervisor", False),
                    ("Project A", "final_report", "Supervisor", False),
                    ("Project B", "monitoring", "Panel 1", True),
                    ("Project B", "viva", "Panel 1", True),
                )
            })

            # A supervisor can open submissions before panels are assigned.
            db.query(PanelAssignment).filter_by(project_allocation_id=project_a.id).delete()
            db.query(PanelAssignment).filter_by(project_allocation_id=project_b.id).update({"status": "draft"})
            visible = get_lecturer_submissions(db=db, current_user=lecturer_a)["submissions"]
            self.assertEqual(len(visible), 6)
            self.assertTrue(all(row["relationship"] == "Supervisor" for row in visible))
            self.assertEqual(get_lecturer_submissions(db=db, current_user=lecturer_c)["submissions"], [])

    @staticmethod
    def make_user(db, first_name, last_name, email, role):
        user = User(
            first_name=first_name,
            last_name=last_name,
            email=email,
            password_hash="test",
            role=role,
            is_active=True,
        )
        db.add(user)
        return user


if __name__ == "__main__":
    unittest.main()
