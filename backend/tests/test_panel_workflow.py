import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import (
    PanelAllocationRun,
    PanelAssignment,
    PanelAssignmentRevision,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
    utc_now,
)
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.services.panel_allocation_engine import (
    PanelAllocationError,
    generate_panel_assignments,
    get_panel_allocation_state,
    publish_panel_assignments,
    validate_panel_assignments,
)


class PanelWorkflowTest(unittest.TestCase):
    """Coordinator workflows against isolated databases, including live revisions."""

    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        # Match the production SessionLocal setting: explicit flushes matter.
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        with self.Session() as db:
            coordinator = self.make_user("Coordinator", UserRole.coordinator)
            lecturers = [self.make_user(f"Lecturer{index}", UserRole.lecturer)
                         for index in range(6)]
            students = [self.make_user(f"Student{index}", UserRole.student)
                        for index in range(3)]
            db.add_all([coordinator, *lecturers, *students])
            db.flush()
            for lecturer in lecturers:
                db.add(LecturerProfile(
                    user_id=lecturer.id,
                    full_name=lecturer.first_name,
                    department="Department of Software Engineering",
                ))
                db.add(PanelLecturerSetting(
                    lecturer_user_id=lecturer.id, max_panel_load=6, is_available=True,
                ))
            projects = []
            for index, student in enumerate(students):
                db.add(StudentProfile(
                    user_id=student.id, matric_number=f"FLOW{index}",
                    programme="Multimedia" if index == 0 else None,
                ))
                title = FypTitle(
                    lecturer_user_id=lecturers[0].id,
                    title=f"Workflow project {index}",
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
                    selected_rank=1,
                    is_active=True,
                )
                db.add(project)
                projects.append(project)
            db.commit()
            self.coordinator_id = coordinator.id
            self.lecturer_ids = [item.id for item in lecturers]
            self.project_ids = [item.id for item in projects]

    def tearDown(self):
        self.engine.dispose()

    @staticmethod
    def make_user(name, role):
        return User(
            first_name=name,
            last_name="Test",
            email=f"{name.lower()}@workflow.test",
            password_hash="test",
            role=role,
            is_active=True,
        )

    def deactivate(self, db, *project_indices):
        for index in project_indices:
            db.get(StudentProjectAllocation, self.project_ids[index]).is_active = False

    def set_capacity(self, db, *lecturer_indices, capacity):
        for index in lecturer_indices:
            db.get(PanelLecturerSetting, self.lecturer_ids[index]).max_panel_load = capacity

    def conflict(self, db, project_index, *lecturer_indices):
        for index in lecturer_indices:
            db.add(PanelConflict(
                project_allocation_id=self.project_ids[project_index],
                lecturer_user_id=self.lecturer_ids[index],
                reason="Declared conflict for workflow regression",
                created_by_user_id=self.coordinator_id,
            ))

    def assignment(self, db, project_index, first, second, status="ready"):
        assignment = PanelAssignment(
            project_allocation_id=self.project_ids[project_index],
            panel_one_user_id=self.lecturer_ids[first],
            panel_two_user_id=self.lecturer_ids[second],
            status=status,
            allocation_method="manual",
            created_by_user_id=self.coordinator_id,
            validated_at=utc_now() if status in {"ready", "published"} else None,
            published_at=utc_now() if status == "published" else None,
        )
        db.add(assignment)
        db.flush()
        return assignment

    def edit(self, project_index, first, second, assignment_id=None):
        result = {
            "panel_one_user_id": self.lecturer_ids[first],
            "panel_two_user_id": self.lecturer_ids[second],
        }
        if assignment_id is None:
            result["project_allocation_id"] = self.project_ids[project_index]
        else:
            result["assignment_id"] = assignment_id
        return result

    def state_row(self, state, project_index):
        return next(row for row in state["assignments"]
                    if row["project_allocation_id"] == self.project_ids[project_index])

    def assert_pair(self, row, first, second):
        self.assertEqual(
            {row["panel_one_user_id"], row["panel_two_user_id"]},
            {self.lecturer_ids[first], self.lecturer_ids[second]},
        )

    def test_assignment_rows_use_student_programme_independently_of_project_area(self):
        with self.Session() as db:
            state = get_panel_allocation_state(db)
            self.assertEqual(self.state_row(state, 0)["student_programme"], "Multimedia")
            self.assertEqual(self.state_row(state, 0)["project_area"], "Software Engineering")
            self.assertIsNone(self.state_row(state, 1)["student_programme"])

    def test_generate_missing_preserves_published_revision_and_reserves_both_loads(self):
        with self.Session() as db:
            self.deactivate(db, 2)
            self.set_capacity(db, 0, 1, 2, 3, 4, 5, capacity=1)
            published = self.assignment(db, 0, 1, 2, status="published")
            published_id = published.id
            db.commit()
            validate_panel_assignments(db, self.coordinator_id,
                                       updates=[self.edit(0, 3, 2, published_id)])
            original_published_at = db.get(PanelAssignment, published_id).published_at
            revision = db.get(PanelAssignmentRevision, published_id)
            original_validated_at = revision.validated_at

            state = generate_panel_assignments(db, self.coordinator_id,
                                               random_seed=42, mode="missing")

            live = db.get(PanelAssignment, published_id)
            self.assertEqual(live.status, "published")
            self.assertEqual((live.panel_one_user_id, live.panel_two_user_id),
                             (self.lecturer_ids[1], self.lecturer_ids[2]))
            self.assertEqual(live.published_at, original_published_at)
            revision = db.get(PanelAssignmentRevision, published_id)
            self.assertEqual(revision.status, "ready")
            self.assertEqual(revision.validated_at, original_validated_at)
            self.assertEqual(revision.panel_one_user_id, self.lecturer_ids[3])
            self.assertEqual(self.state_row(state, 0)["id"], published_id)
            self.assert_pair(self.state_row(state, 1), 4, 5)
            self.assertEqual(self.state_row(state, 1)["status"], "ready")

            # Publishing the newcomer does not expose the older pending change.
            publish_panel_assignments(db, self.coordinator_id,
                                      assignment_ids=[self.state_row(state, 1)["id"]])
            self.assertEqual(db.get(PanelAssignment, published_id).panel_one_user_id,
                             self.lecturer_ids[1])
            self.assertIsNotNone(db.get(PanelAssignmentRevision, published_id))

    def test_rebalance_only_changes_unpublished_assignments(self):
        with self.Session() as db:
            self.deactivate(db, 2)
            published = self.assignment(db, 0, 1, 2, status="published")
            draft = self.assignment(db, 1, 3, 4)
            published_id = published.id
            db.commit()
            validate_panel_assignments(db, self.coordinator_id,
                                       updates=[self.edit(0, 3, 2, published_id)])
            published_at = db.get(PanelAssignment, published_id).published_at
            self.conflict(db, 1, 1, 2, 3)
            db.commit()

            state = generate_panel_assignments(db, self.coordinator_id,
                                               random_seed=52, mode="rebalance_unpublished")

            self.assertEqual(db.query(PanelAssignment).count(), 2)
            self.assertEqual(self.state_row(state, 0)["id"], published_id)
            self.assertEqual(db.get(PanelAssignment, published_id).published_at, published_at)
            self.assertEqual(db.get(PanelAssignment, published_id).panel_one_user_id,
                             self.lecturer_ids[1])
            self.assertEqual(db.get(PanelAssignmentRevision, published_id).panel_one_user_id,
                             self.lecturer_ids[3])
            self.assert_pair(self.state_row(state, 1), 4, 5)
            self.assertEqual(self.state_row(state, 1)["status"], "ready")

    def test_rebalance_ready_replaces_saved_pairs_and_preserves_live_panels(self):
        with self.Session() as db:
            published = self.assignment(db, 0, 1, 2, status="published")
            ready = self.assignment(db, 1, 4, 5)
            pending = self.assignment(db, 2, 3, 4, status="needs_review")
            published_id, ready_id, pending_id = published.id, ready.id, pending.id
            self.set_capacity(db, 1, capacity=1)
            db.commit()
            validate_panel_assignments(db, self.coordinator_id,
                                       updates=[self.edit(0, 3, 2, published_id)])
            pending = db.get(PanelAssignment, pending_id)
            pending.status = "needs_review"
            pending.validated_at = None
            published_at = db.get(PanelAssignment, published_id).published_at
            self.conflict(db, 0, 3, 4)
            self.conflict(db, 1, 2, 3, 5)
            db.commit()

            state = generate_panel_assignments(db, self.coordinator_id,
                                               random_seed=52, mode="rebalance_ready")

            self.assertEqual(state["generated_count"], 2)
            self.assert_pair(self.state_row(state, 0), 2, 5)
            self.assertTrue(self.state_row(state, 0)["has_pending_revision"])
            self.assert_pair(self.state_row(state, 1), 1, 4)
            self.assert_pair(self.state_row(state, 2), 3, 4)
            self.assertEqual(self.state_row(state, 2)["status"], "needs_review")
            live = get_panel_allocation_state(db, include_revisions=False)
            self.assert_pair(self.state_row(live, 0), 1, 2)
            self.assertEqual(self.state_row(live, 0)["status"], "published")
            self.assertEqual(db.get(PanelAssignment, published_id).published_at, published_at)

            state = publish_panel_assignments(db, self.coordinator_id,
                                              assignment_ids=[published_id, ready_id])
            self.assertEqual(state["published_count"], 2)
            self.assert_pair(self.state_row(state, 0), 2, 5)

    def test_rebalance_selected_reserves_unselected_saved_and_live_workload(self):
        with self.Session() as db:
            selected_id = self.assignment(db, 0, 1, 2).id
            other_id = self.assignment(db, 1, 3, 4).id
            published_id = self.assignment(db, 2, 1, 2, status="published").id
            db.commit()
            validate_panel_assignments(db, self.coordinator_id,
                                       updates=[self.edit(2, 1, 5, published_id)])
            self.set_capacity(db, 2, 3, capacity=1)
            self.conflict(db, 0, 1)
            db.commit()
            other_validated_at = db.get(PanelAssignment, other_id).validated_at
            revision_validated_at = db.get(PanelAssignmentRevision, published_id).validated_at

            state = generate_panel_assignments(db, self.coordinator_id, random_seed=52,
                                               mode="rebalance_ready", assignment_ids=[selected_id])

            self.assertEqual(state["generated_count"], 1)
            self.assert_pair(self.state_row(state, 0), 4, 5)
            self.assert_pair(self.state_row(state, 1), 3, 4)
            self.assert_pair(self.state_row(state, 2), 1, 5)
            self.assertEqual(db.get(PanelAssignment, other_id).validated_at, other_validated_at)
            self.assertEqual(db.get(PanelAssignmentRevision, published_id).validated_at, revision_validated_at)
            self.assert_pair(self.state_row(get_panel_allocation_state(db, include_revisions=False), 2), 1, 2)

    def test_rebalance_selected_rejects_stale_selection_without_updating_other_rows(self):
        with self.Session() as db:
            ready_id = self.assignment(db, 0, 1, 2).id
            published_id = self.assignment(db, 1, 3, 4, status="published").id
            db.commit()
            with self.assertRaisesRegex(PanelAllocationError, "Panel data changed"):
                generate_panel_assignments(db, self.coordinator_id, random_seed=52,
                                           mode="rebalance_ready", assignment_ids=[ready_id, published_id])

            self.assertEqual(db.query(PanelAllocationRun).count(), 0)
            state = get_panel_allocation_state(db)
            self.assert_pair(self.state_row(state, 0), 1, 2)
            self.assert_pair(self.state_row(state, 1), 3, 4)

    def test_manual_creation_and_scoped_publication_allow_other_unassigned_students(self):
        with self.Session() as db:
            state = validate_panel_assignments(db, self.coordinator_id,
                                               updates=[self.edit(0, 1, 2)])
            ready = self.state_row(state, 0)
            self.assertIsNotNone(ready["id"])
            self.assertEqual(ready["status"], "ready")
            self.assertEqual(ready["allocation_method"], "manual")
            self.assertEqual(self.state_row(state, 1)["status"], "unassigned")

            state = publish_panel_assignments(db, self.coordinator_id,
                                              assignment_ids=[ready["id"]])
            self.assertEqual(self.state_row(state, 0)["status"], "published")
            self.assertEqual(self.state_row(state, 1)["status"], "unassigned")
            self.assertEqual(state["published_count"], 1)
            self.assertFalse(state["is_published"])

    def test_default_publication_only_publishes_ready_assignments(self):
        with self.Session() as db:
            ready = self.assignment(db, 0, 1, 2)
            unreviewed = self.assignment(db, 1, 3, 4, status="needs_review")
            db.commit()

            state = publish_panel_assignments(db, self.coordinator_id)

            self.assertEqual(self.state_row(state, 0)["status"], "published")
            self.assertEqual(self.state_row(state, 1)["status"], "needs_review")
            self.assertEqual(self.state_row(state, 2)["status"], "unassigned")
            self.assertIsNone(db.get(PanelAssignment, unreviewed.id).published_at)
            self.assertIsNotNone(db.get(PanelAssignment, ready.id).published_at)

    def test_dependent_revisions_must_be_published_together(self):
        with self.Session() as db:
            self.set_capacity(db, 1, 3, capacity=1)
            first = self.assignment(db, 0, 1, 2, status="published")
            second = self.assignment(db, 1, 3, 2, status="published")
            first_id, second_id = first.id, second.id
            db.commit()
            validate_panel_assignments(db, self.coordinator_id, updates=[
                self.edit(0, 3, 2, first_id), self.edit(1, 1, 2, second_id),
            ])

            with self.assertRaises(PanelAllocationError):
                publish_panel_assignments(db, self.coordinator_id, assignment_ids=[first_id])

            self.assertEqual(db.get(PanelAssignment, first_id).panel_one_user_id,
                             self.lecturer_ids[1])
            self.assertEqual(db.get(PanelAssignment, second_id).panel_one_user_id,
                             self.lecturer_ids[3])
            self.assertEqual(db.query(PanelAssignmentRevision).count(), 2)
            state = publish_panel_assignments(db, self.coordinator_id,
                                              assignment_ids=[first_id, second_id])
            self.assert_pair(self.state_row(state, 0), 3, 2)
            self.assert_pair(self.state_row(state, 1), 1, 2)
            self.assertEqual(db.query(PanelAssignmentRevision).count(), 0)

    def test_selective_publication_retains_an_unselected_private_revision(self):
        with self.Session() as db:
            first = self.assignment(db, 0, 1, 2, status="published")
            second = self.assignment(db, 1, 1, 2, status="published")
            first_id, second_id = first.id, second.id
            db.commit()
            validate_panel_assignments(db, self.coordinator_id, updates=[
                self.edit(0, 3, 2, first_id), self.edit(1, 4, 2, second_id),
            ])

            publish_panel_assignments(db, self.coordinator_id, assignment_ids=[first_id])

            live = get_panel_allocation_state(db, include_revisions=False)
            proposed = get_panel_allocation_state(db)
            self.assert_pair(self.state_row(live, 0), 3, 2)
            self.assert_pair(self.state_row(live, 1), 1, 2)
            self.assert_pair(self.state_row(proposed, 1), 4, 2)
            self.assertEqual(self.state_row(proposed, 1)["status"], "ready")
            self.assertIsNotNone(db.get(PanelAssignmentRevision, second_id))
            self.assertIsNone(db.get(PanelAssignmentRevision, first_id))

    def test_joint_assignment_finds_feasible_pairs_when_round_one_would_block_round_two(self):
        with self.Session() as db:
            self.deactivate(db, 2)
            self.set_capacity(db, 1, 2, 3, 4, capacity=1)
            db.get(PanelLecturerSetting, self.lecturer_ids[5]).is_available = False
            self.conflict(db, 0, 3, 4)
            db.commit()

            # A separate first round would choose A for project 0 and B for
            # project 1, leaving project 0 unable to get its second member.
            def preference(project_id, lecturer_id, seed, round_no):
                if project_id == self.project_ids[0]:
                    return 0 if lecturer_id == self.lecturer_ids[1] else 40
                return 0 if lecturer_id == self.lecturer_ids[2] else 40

            with patch("app.services.panel_allocation_engine.stable_random_cost",
                       side_effect=preference):
                state = generate_panel_assignments(db, self.coordinator_id,
                                                   random_seed=11, mode="missing")

            self.assert_pair(self.state_row(state, 0), 1, 2)
            self.assert_pair(self.state_row(state, 1), 3, 4)
            self.assertEqual(state["issues"], [])

    def test_failed_generation_does_not_save_a_partial_batch_or_replace_existing_rows(self):
        with self.Session() as db:
            existing = self.assignment(db, 0, 1, 2, status="published")
            existing_id = existing.id
            # Project 1 is assignable, but project 2 has only one eligible member.
            self.conflict(db, 2, 2, 3, 4, 5)
            db.commit()

            with self.assertRaises(PanelAllocationError) as caught:
                generate_panel_assignments(db, self.coordinator_id,
                                           random_seed=14, mode="missing")

            self.assertIn("Workflow project 2", str(caught.exception))
            self.assertEqual(db.query(PanelAssignment).count(), 1)
            self.assertEqual(db.query(PanelAllocationRun).count(), 0)
            self.assertEqual(db.get(PanelAssignment, existing_id).status, "published")
            self.assertEqual(db.get(PanelAssignment, existing_id).panel_one_user_id,
                             self.lecturer_ids[1])

    def test_invalid_manual_creation_rolls_back_the_whole_batch(self):
        for case in ("supervisor", "duplicate", "unavailable", "inactive", "capacity", "conflict"):
            with self.subTest(case=case), self.Session() as db:
                invalid = self.edit(1, 3, 4)
                if case == "supervisor":
                    invalid = self.edit(1, 0, 4)
                elif case == "duplicate":
                    invalid = self.edit(1, 3, 3)
                elif case == "unavailable":
                    db.get(PanelLecturerSetting, self.lecturer_ids[3]).is_available = False
                elif case == "inactive":
                    db.get(User, self.lecturer_ids[3]).is_active = False
                elif case == "capacity":
                    self.set_capacity(db, 1, capacity=1)
                    invalid = self.edit(1, 1, 4)
                else:
                    self.conflict(db, 1, 3)
                db.flush()

                with self.assertRaises(PanelAllocationError):
                    validate_panel_assignments(db, self.coordinator_id,
                                               updates=[self.edit(0, 1, 2), invalid])

                self.assertEqual(db.query(PanelAssignment).count(), 0)
                self.assertEqual(db.query(PanelAssignmentRevision).count(), 0)


if __name__ == "__main__":
    unittest.main()
