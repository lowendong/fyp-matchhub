import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import PanelAssignment, StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.services.panel_allocation_engine import (
    generate_panel_assignments,
    publish_panel_assignments,
    update_panel_assignment,
    validate_panel_assignments,
)


class PanelAllocationEngineTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def tearDown(self):
        self.engine.dispose()

    def test_generate_override_validate_and_publish(self):
        with self.Session() as db:
            coordinator = User(
                first_name="FYP",
                last_name="Coordinator",
                email="coordinator@test.local",
                password_hash="test",
                role=UserRole.coordinator,
                is_active=True,
            )
            student = User(
                first_name="Test",
                last_name="Student",
                email="student@test.local",
                password_hash="test",
                role=UserRole.student,
                is_active=True,
            )
            lecturers = [
                User(
                    first_name=f"Lecturer {index}",
                    last_name="Test",
                    email=f"lecturer{index}@test.local",
                    password_hash="test",
                    role=UserRole.lecturer,
                    is_active=True,
                )
                for index in range(1, 4)
            ]
            db.add_all([coordinator, student, *lecturers])
            db.flush()
            for index, lecturer in enumerate(lecturers):
                db.add(
                    LecturerProfile(
                        user_id=lecturer.id,
                        full_name=f"Dr. Lecturer {index + 1}",
                        department="Department of Software Engineering",
                    )
                )
            db.add(StudentProfile(user_id=student.id, matric_number="TEST001"))
            title = FypTitle(
                lecturer_user_id=lecturers[0].id,
                title="Test Project",
                quota=1,
                allocated_count=1,
                status=FypTitleStatus.approved,
            )
            db.add(title)
            db.flush()
            project = StudentProjectAllocation(
                student_user_id=student.id,
                source_type="ranked_title",
                fyp_title_id=title.id,
                supervisor_user_id=lecturers[0].id,
                project_title=title.title,
                project_area="Software Engineering",
                selected_rank=4,
                is_active=True,
            )
            db.add(project)
            db.commit()

            generated = generate_panel_assignments(db, coordinator.id, random_seed=12345)
            assignment_row = generated["assignments"][0]
            panel_ids = {
                assignment_row["panel_one_user_id"],
                assignment_row["panel_two_user_id"],
            }
            self.assertEqual(len(panel_ids), 2)
            self.assertNotIn(lecturers[0].id, panel_ids)
            self.assertEqual(generated["issues"], [])

            assignment = db.query(PanelAssignment).one()
            update_panel_assignment(
                db,
                assignment,
                assignment.panel_two_user_id,
                assignment.panel_one_user_id,
            )
            self.assertEqual(db.query(PanelAssignment).one().status, "needs_review")

            validated = validate_panel_assignments(db, coordinator.id)
            self.assertEqual(validated["assignments"][0]["status"], "ready")

            published = publish_panel_assignments(db, coordinator.id)
            self.assertTrue(published["is_published"])
            self.assertEqual(published["assignments"][0]["status"], "published")

            published_assignment = db.query(PanelAssignment).one()
            original_panel_one = published_assignment.panel_one_user_id
            original_panel_two = published_assignment.panel_two_user_id
            edited = update_panel_assignment(
                db,
                published_assignment,
                original_panel_two,
                original_panel_one,
            )
            self.assertFalse(edited["is_published"])
            self.assertEqual(edited["assignments"][0]["status"], "needs_review")
            self.assertEqual(edited["assignments"][0]["allocation_method"], "manual")
            db.refresh(published_assignment)
            self.assertEqual(published_assignment.status, "published")
            self.assertEqual(published_assignment.panel_one_user_id, original_panel_one)
            self.assertEqual(published_assignment.panel_two_user_id, original_panel_two)

            validated = validate_panel_assignments(db, coordinator.id)
            self.assertFalse(validated["is_published"])
            self.assertEqual(validated["assignments"][0]["status"], "ready")
            published = publish_panel_assignments(db, coordinator.id)
            self.assertTrue(published["is_published"])
            self.assertEqual(published["assignments"][0]["panel_one_user_id"], original_panel_two)
            self.assertEqual(published["assignments"][0]["panel_two_user_id"], original_panel_one)


if __name__ == "__main__":
    unittest.main()
