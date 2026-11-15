import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.academic_submission import AcademicProjectSubmission
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import (
    PanelAssignment,
    PanelAssignmentRevision,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
    utc_now,
)
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.academic_submissions import get_lecturer_submissions
from app.routers.panels import (
    get_my_published_panels,
    get_student_project_information,
    override_panel_assignment,
    validate_all_assignments,
)
from app.schemas.panel_assignment import PanelAssignmentUpdate, PanelValidateRequest
from app.services.panel_allocation_engine import (
    PanelAllocationError,
    get_panel_allocation_state,
    publish_panel_assignments,
    validate_panel_assignments,
)


class PublishedPanelRevisionTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)
        with self.Session() as db:
            coordinator = self.make_user("Coordinator", UserRole.coordinator)
            students = [self.make_user(f"Student{index}", UserRole.student) for index in range(2)]
            lecturers = [self.make_user(f"Lecturer{index}", UserRole.lecturer) for index in range(5)]
            db.add_all([coordinator, *students, *lecturers])
            db.flush()
            for lecturer in lecturers:
                db.add(LecturerProfile(
                    user_id=lecturer.id,
                    full_name=lecturer.first_name,
                    department="Department of Software Engineering",
                ))
                db.add(PanelLecturerSetting(lecturer_user_id=lecturer.id, max_panel_load=6))
            projects = []
            assignments = []
            for index, student in enumerate(students):
                db.add(StudentProfile(user_id=student.id, matric_number=f"REV00{index}"))
                title = FypTitle(
                    lecturer_user_id=lecturers[0].id,
                    title=f"Revision project {index}",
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
                db.flush()
                projects.append(project)
                assignment = PanelAssignment(
                    project_allocation_id=project.id,
                    panel_one_user_id=lecturers[1].id,
                    panel_two_user_id=lecturers[2].id,
                    status="published",
                    created_by_user_id=coordinator.id,
                    validated_at=utc_now(),
                    published_at=utc_now(),
                )
                db.add(assignment)
                assignments.append(assignment)
                for kind in ("monitoring", "viva", "final_report"):
                    db.add(AcademicProjectSubmission(
                        project_allocation_id=project.id,
                        submission_type=kind,
                        link_url=f"https://example.test/{student.id}/{kind}",
                        submitted_by_user_id=student.id,
                    ))
            db.commit()
            self.coordinator_id = coordinator.id
            self.student_ids = [student.id for student in students]
            self.lecturer_ids = [lecturer.id for lecturer in lecturers]
            self.project_ids = [project.id for project in projects]
            self.assignment_ids = [assignment.id for assignment in assignments]

    def tearDown(self):
        self.engine.dispose()

    @staticmethod
    def make_user(name, role):
        return User(
            first_name=name,
            last_name="Test",
            email=f"{name.lower()}@revision.test",
            password_hash="test",
            role=role,
            is_active=True,
        )

    def edit(self, project_index, panel_one_index, panel_two_index=2):
        return {
            "assignment_id": self.assignment_ids[project_index],
            "panel_one_user_id": self.lecturer_ids[panel_one_index],
            "panel_two_user_id": self.lecturer_ids[panel_two_index],
        }

    def state_row(self, state, project_index=0):
        return next(row for row in state["assignments"]
                    if row["project_allocation_id"] == self.project_ids[project_index])

    def visible_submission_types(self, db, lecturer_index, project_index=0):
        result = get_lecturer_submissions(
            db=db, current_user=db.get(User, self.lecturer_ids[lecturer_index]),
        )
        return {row["submission_type"] for row in result["submissions"]
                if row["project_allocation_id"] == self.project_ids[project_index]}

    def assert_live_panels(self, db, panel_one_index, panel_two_index=2, project_index=0):
        expected = (self.lecturer_ids[panel_one_index], self.lecturer_ids[panel_two_index])
        assignment = db.get(PanelAssignment, self.assignment_ids[project_index])
        self.assertEqual(assignment.status, "published")
        self.assertEqual((assignment.panel_one_user_id, assignment.panel_two_user_id), expected)
        student = db.get(User, self.student_ids[project_index])
        project = get_student_project_information(db=db, current_user=student)["project"]
        self.assertEqual((project["panel_one_user_id"], project["panel_two_user_id"]), expected)
        live = self.state_row(get_panel_allocation_state(db, include_revisions=False), project_index)
        self.assertEqual((live["panel_one_user_id"], live["panel_two_user_id"]), expected)

    def test_validated_replacement_is_private_until_publish_and_survives_reload(self):
        with self.Session() as db:
            original_published_at = db.get(PanelAssignment, self.assignment_ids[0]).published_at
            state = validate_all_assignments(
                payload=PanelValidateRequest(assignments=[self.edit(0, 3)]),
                db=db,
                current_user=db.get(User, self.coordinator_id),
            )
            self.assertFalse(state["is_published"])
            self.assertEqual(self.state_row(state)["status"], "ready")
            self.assertEqual(self.state_row(state)["panel_one_user_id"], self.lecturer_ids[3])
            self.assertEqual(db.query(PanelAssignmentRevision).one().status, "ready")
            self.assert_live_panels(db, 1)
            self.assertEqual(db.get(PanelAssignment, self.assignment_ids[0]).published_at, original_published_at)

        with self.Session() as db:
            self.assertEqual(self.state_row(get_panel_allocation_state(db))["status"], "ready")
            self.assert_live_panels(db, 1)
            self.assertEqual(self.visible_submission_types(db, 1), {"monitoring", "viva"})
            self.assertEqual(self.visible_submission_types(db, 3), set())
            self.assertEqual(self.visible_submission_types(db, 0), {"monitoring", "viva", "final_report"})
            lecturer_view = get_my_published_panels(db=db, current_user=db.get(User, self.lecturer_ids[3]))
            self.assertEqual(lecturer_view["assignments"], [])

            published = publish_panel_assignments(db, self.coordinator_id)
            self.assertTrue(published["is_published"])
            self.assertEqual(db.query(PanelAssignmentRevision).count(), 0)
            self.assert_live_panels(db, 3)
            self.assertEqual(self.visible_submission_types(db, 1), set())
            self.assertEqual(self.visible_submission_types(db, 3), {"monitoring", "viva"})
            self.assertEqual(self.visible_submission_types(db, 0), {"monitoring", "viva", "final_report"})
            lecturer_view = get_my_published_panels(db=db, current_user=db.get(User, self.lecturer_ids[3]))
            self.assertEqual({row["project_allocation_id"] for row in lecturer_view["assignments"]},
                             {self.project_ids[0]})

    def test_put_requires_validation_and_later_published_edits_repeat_the_same_flow(self):
        with self.Session() as db:
            staged = override_panel_assignment(
                assignment_id=self.assignment_ids[0],
                payload=PanelAssignmentUpdate(**{key: value for key, value in self.edit(0, 3).items()
                                                 if key != "assignment_id"}),
                db=db, current_user=db.get(User, self.coordinator_id),
            )
            self.assertEqual(self.state_row(staged)["status"], "needs_review")
            with self.assertRaises(PanelAllocationError):
                publish_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 1)
            self.assertEqual(db.query(PanelAssignmentRevision).one().status, "needs_review")
            validate_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 1)
            publish_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 3)

            validate_panel_assignments(db, self.coordinator_id, updates=[self.edit(0, 4)])
            self.assert_live_panels(db, 3)
            self.assertEqual(self.visible_submission_types(db, 4), set())
            publish_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 4)
            self.assertEqual(self.visible_submission_types(db, 3), set())
            self.assertEqual(self.visible_submission_types(db, 4), {"monitoring", "viva"})

    def test_invalid_batch_rolls_back_all_candidate_edits(self):
        for case in ("supervisor", "duplicate", "unavailable", "capacity", "conflict", "missing_assignment"):
            with self.subTest(case=case), self.Session() as db:
                invalid = self.edit(1, 1)
                if case == "supervisor":
                    invalid = self.edit(1, 0)
                elif case == "duplicate":
                    invalid = self.edit(1, 1, 1)
                elif case == "unavailable":
                    db.get(PanelLecturerSetting, self.lecturer_ids[4]).is_available = False
                    invalid = self.edit(1, 4)
                elif case == "capacity":
                    db.get(PanelLecturerSetting, self.lecturer_ids[3]).max_panel_load = 1
                    invalid = self.edit(1, 3)
                elif case == "conflict":
                    db.add(PanelConflict(
                        project_allocation_id=self.project_ids[1],
                        lecturer_user_id=self.lecturer_ids[3],
                        reason="Test declared conflict",
                        created_by_user_id=self.coordinator_id,
                    ))
                    invalid = self.edit(1, 3)
                else:
                    invalid["assignment_id"] = max(self.assignment_ids) + 1000
                db.flush()

                with self.assertRaises(PanelAllocationError):
                    validate_panel_assignments(db, self.coordinator_id, updates=[self.edit(0, 3), invalid])
                self.assertEqual(db.query(PanelAssignmentRevision).count(), 0)
                self.assert_live_panels(db, 1, project_index=0)
                self.assert_live_panels(db, 1, project_index=1)

    def test_failed_batch_preserves_previously_validated_revision(self):
        with self.Session() as db:
            validate_panel_assignments(db, self.coordinator_id, updates=[self.edit(0, 3)])
            with self.assertRaises(PanelAllocationError):
                validate_panel_assignments(db, self.coordinator_id,
                                           updates=[self.edit(0, 4), self.edit(1, 0)])
            revision = db.query(PanelAssignmentRevision).one()
            self.assertEqual(revision.panel_one_user_id, self.lecturer_ids[3])
            self.assertEqual(revision.status, "ready")
            self.assert_live_panels(db, 1)
            publish_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 3)

    def test_capacity_is_checked_on_entire_candidate_batch(self):
        with self.Session() as db:
            db.get(PanelAssignment, self.assignment_ids[1]).panel_one_user_id = self.lecturer_ids[3]
            for index in (1, 3):
                db.get(PanelLecturerSetting, self.lecturer_ids[index]).max_panel_load = 1
            db.commit()
            state = validate_panel_assignments(db, self.coordinator_id,
                                               updates=[self.edit(0, 3), self.edit(1, 1)])
            self.assertEqual(state["issues"], [])
            self.assert_live_panels(db, 1, project_index=0)
            self.assert_live_panels(db, 3, project_index=1)
            publish_panel_assignments(db, self.coordinator_id)
            self.assert_live_panels(db, 3, project_index=0)
            self.assert_live_panels(db, 1, project_index=1)

    def test_validation_endpoint_rejects_non_coordinators(self):
        with self.Session() as db:
            for user_id in (self.student_ids[0], self.lecturer_ids[1]):
                with self.subTest(user_id=user_id), self.assertRaises(HTTPException) as caught:
                    validate_all_assignments(
                        payload=PanelValidateRequest(assignments=[self.edit(0, 3)]),
                        db=db, current_user=db.get(User, user_id),
                    )
                self.assertEqual(caught.exception.status_code, 403)
            self.assertEqual(db.query(PanelAssignmentRevision).count(), 0)
            self.assert_live_panels(db, 1)


if __name__ == "__main__":
    unittest.main()
