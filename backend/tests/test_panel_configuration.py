"""Coordinator settings and API payloads use isolated in-memory fixtures."""
import unittest

from fastapi import HTTPException
from pydantic import ValidationError

from app.models.panel_assignment import PanelAssignment, PanelConflict, PanelLecturerSetting
from app.models.user import User
from app.routers.panels import (
    create_panel_conflict,
    delete_panel_conflict,
    publish_all_assignments,
    update_lecturer_panel_setting,
)
from app.schemas.panel_assignment import (
    PanelConflictCreate,
    PanelGenerateRequest,
    PanelLecturerSettingUpdate,
    PanelPublishRequest,
    PanelValidationUpdate,
)
from tests import test_panel_assignment_revisions as fixtures
from app.services.panel_allocation_engine import validate_panel_assignments


class PanelConfigurationTest(unittest.TestCase):
    setUp = fixtures.PublishedPanelRevisionTest.setUp
    tearDown = fixtures.PublishedPanelRevisionTest.tearDown
    make_user = staticmethod(fixtures.PublishedPanelRevisionTest.make_user)

    def test_safe_capacity_and_availability_changes_after_publication(self):
        with self.Session() as db:
            coordinator = db.get(User, self.coordinator_id)
            state = update_lecturer_panel_setting(
                self.lecturer_ids[1], PanelLecturerSettingUpdate(max_panel_load=8), db, coordinator,
            )
            lecturer = next(row for row in state["lecturers"] if row["user_id"] == self.lecturer_ids[1])
            self.assertEqual(lecturer["max_panel_load"], 8)
            self.assertEqual(lecturer["published_count"], 2)
            state = update_lecturer_panel_setting(
                self.lecturer_ids[4], PanelLecturerSettingUpdate(is_available=False, max_panel_load=0), db, coordinator,
            )
            lecturer = next(row for row in state["lecturers"] if row["user_id"] == self.lecturer_ids[4])
            self.assertFalse(lecturer["is_available"])
            self.assertEqual(lecturer["max_panel_load"], 0)
            self.assertTrue(state["is_published"])

    def test_settings_cannot_invalidate_existing_panels_and_are_rolled_back(self):
        for update in ({"max_panel_load": 1}, {"is_available": False}):
            with self.subTest(update=update), self.Session() as db:
                with self.assertRaises(HTTPException) as caught:
                    update_lecturer_panel_setting(
                        self.lecturer_ids[1], PanelLecturerSettingUpdate(**update), db,
                        db.get(User, self.coordinator_id),
                    )
                self.assertEqual(caught.exception.status_code, 409)
                setting = db.get(PanelLecturerSetting, self.lecturer_ids[1])
                self.assertEqual(setting.max_panel_load, 6)
                self.assertTrue(setting.is_available)

    def test_conflicts_can_be_managed_after_publication_without_invalidating_panels(self):
        with self.Session() as db:
            coordinator = db.get(User, self.coordinator_id)
            payload = PanelConflictCreate(
                project_allocation_id=self.project_ids[0], lecturer_user_id=self.lecturer_ids[4],
                reason="Declared project conflict",
            )
            state = create_panel_conflict(payload, db, coordinator)
            self.assertEqual(len(state["conflicts"]), 1)
            self.assertTrue(state["is_published"])
            conflict_id = state["conflicts"][0]["id"]
            repeated = create_panel_conflict(payload, db, coordinator)
            self.assertEqual(len(repeated["conflicts"]), 1)
            self.assertEqual(repeated["conflicts"][0]["id"], conflict_id)
            state = delete_panel_conflict(conflict_id, db, coordinator)
            self.assertEqual(state["conflicts"], [])
            self.assertEqual(db.query(PanelConflict).count(), 0)

            with self.assertRaises(HTTPException) as caught:
                create_panel_conflict(PanelConflictCreate(
                    project_allocation_id=self.project_ids[0], lecturer_user_id=self.lecturer_ids[1],
                ), db, coordinator)
            self.assertEqual(caught.exception.status_code, 409)
            self.assertEqual(db.query(PanelConflict).count(), 0)

    def test_configuration_requires_coordinator(self):
        with self.Session() as db:
            for user_id in (self.student_ids[0], self.lecturer_ids[0]):
                with self.subTest(user_id=user_id), self.assertRaises(HTTPException) as caught:
                    update_lecturer_panel_setting(
                        self.lecturer_ids[4], PanelLecturerSettingUpdate(max_panel_load=8),
                        db, db.get(User, user_id),
                    )
                self.assertEqual(caught.exception.status_code, 403)

    def test_publish_rejects_a_changed_preview_without_replacing_live_panels(self):
        with self.Session() as db:
            assignment_id = self.assignment_ids[0]
            validate_panel_assignments(db, self.coordinator_id, updates=[{
                "assignment_id": assignment_id,
                "panel_one_user_id": self.lecturer_ids[3],
                "panel_two_user_id": self.lecturer_ids[2],
            }])
            expected = {
                "assignment_id": assignment_id,
                "panel_one_user_id": self.lecturer_ids[4],
                "panel_two_user_id": self.lecturer_ids[2],
            }
            coordinator = db.get(User, self.coordinator_id)
            with self.assertRaises(HTTPException) as caught:
                publish_all_assignments(PanelPublishRequest(
                    assignment_ids=[assignment_id], expected_assignments=[expected],
                ), db, coordinator)
            self.assertEqual(caught.exception.status_code, 409)
            self.assertEqual(caught.exception.detail, "Panel data changed. Refresh and try again.")
            self.assertEqual(db.get(PanelAssignment, assignment_id).panel_one_user_id, self.lecturer_ids[1])

            expected["panel_one_user_id"] = self.lecturer_ids[3]
            result = publish_all_assignments(PanelPublishRequest(
                assignment_ids=[assignment_id], expected_assignments=[expected],
            ), db, coordinator)
            self.assertEqual(result["published_count"], 1)
            self.assertEqual(db.get(PanelAssignment, assignment_id).panel_one_user_id, self.lecturer_ids[3])


class PanelPayloadTest(unittest.TestCase):
    def test_validation_requires_exactly_one_target(self):
        panels = {"panel_one_user_id": 2, "panel_two_user_id": 3}
        for target in ({}, {"assignment_id": 1, "project_allocation_id": 1}, {"project_allocation_id": 0}):
            with self.subTest(target=target), self.assertRaises(ValidationError):
                PanelValidationUpdate(**panels, **target)
        for target in ({"assignment_id": 1}, {"project_allocation_id": 1}):
            self.assertEqual(PanelValidationUpdate(**panels, **target).model_dump(exclude_none=True),
                             {**panels, **target})

    def test_publish_rejects_empty_duplicate_and_invalid_ids(self):
        for ids in ([], [1, 1], [0], [-1]):
            with self.subTest(ids=ids), self.assertRaises(ValidationError):
                PanelPublishRequest(assignment_ids=ids)
        self.assertIsNone(PanelPublishRequest().assignment_ids)
        self.assertEqual(PanelPublishRequest(assignment_ids=[1, 2]).assignment_ids, [1, 2])

    def test_settings_and_generation_modes_are_bounded(self):
        for values in ({}, {"is_available": None}, {"max_panel_load": None}, {"max_panel_load": -1}, {"max_panel_load": 501}):
            with self.subTest(values=values), self.assertRaises(ValidationError):
                PanelLecturerSettingUpdate(**values)
        self.assertEqual(PanelGenerateRequest().mode, "missing")
        with self.assertRaises(ValidationError):
            PanelGenerateRequest(mode="replace_published")

    def test_preview_must_cover_the_selected_batch(self):
        expected = {"assignment_id": 1, "panel_one_user_id": 2, "panel_two_user_id": 3}
        for selected in (None, [2], [1, 2]):
            with self.subTest(selected=selected), self.assertRaises(ValidationError):
                PanelPublishRequest(assignment_ids=selected, expected_assignments=[expected])


if __name__ == "__main__":
    unittest.main()
