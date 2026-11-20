import unittest
from datetime import timedelta
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import StudentFypRanking
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.fyp_titles import (
    create_fyp_title, delete_my_lecturer_title, get_my_lecturer_titles, get_submitted_titles_for_review,
    return_my_lecturer_title_to_draft, update_my_lecturer_title,
)
from app.schemas.fyp_title import FypTitleCreate, FypTitleOut, FypTitleUpdate
from app.services.topic_similarity import load_topics, review_token


class LecturerTitleDirectoryTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        self.lecturer = self.user("Lecturer", "Example", UserRole.lecturer)
        self.assigned_student = self.user("Assigned", "Fallback", UserRole.student)
        self.other_applicant = self.user("Other", "Applicant", UserRole.student)
        self.title = FypTitle(
            lecturer_user_id=self.lecturer.id,
            title="Ranked project",
            quota=1,
            allocated_count=1,
            status=FypTitleStatus.approved,
            similarity_score=0,
            duplicate_risk="Low",
        )
        self.db.add(self.title)
        self.db.flush()

        self.db.add_all(
            [
                StudentFypRanking(
                    student_id=self.assigned_student.id,
                    fyp_title_id=self.title.id,
                    rank_position=1,
                ),
                StudentFypRanking(
                    student_id=self.other_applicant.id,
                    fyp_title_id=self.title.id,
                    rank_position=2,
                ),
                StudentProfile(
                    user_id=self.assigned_student.id,
                    full_name="Assigned Profile Name",
                ),
                StudentProjectAllocation(
                    student_user_id=self.assigned_student.id,
                    supervisor_user_id=self.lecturer.id,
                    source_type="ranked_title",
                    fyp_title_id=self.title.id,
                    project_title=self.title.title,
                    selected_rank=1,
                    is_active=True,
                ),
            ]
        )
        self.db.commit()

    def user(self, first_name, last_name, role):
        user = User(
            first_name=first_name,
            last_name=last_name,
            email=f"{first_name.lower()}-{last_name.lower()}@example.com",
            password_hash="test",
            role=role,
            is_active=True,
        )
        self.db.add(user)
        self.db.flush()
        return user

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_lecturer_directory_includes_live_applicants_and_assignee_names(self):
        rows = get_my_lecturer_titles(self.lecturer, self.db)

        self.assertEqual(len(rows), 1)
        row = FypTitleOut(**rows[0]).model_dump()
        self.assertEqual(row["applicant_count"], 2)
        self.assertEqual(row["allocated_count"], 1)
        self.assertEqual(row["student_names"], ["Assigned Profile Name"])

    def test_submitted_titles_cannot_be_edited(self):
        for title_status in (FypTitleStatus.pending, FypTitleStatus.approved):
            self.title.status = title_status
            self.db.commit()
            with self.assertRaises(HTTPException) as raised:
                update_my_lecturer_title(
                    self.title.id,
                    FypTitleUpdate(title="Changed after submission"),
                    self.lecturer,
                    self.db,
                )
            self.assertEqual(raised.exception.status_code, 400)
            self.assertEqual(self.title.title, "Ranked project")

    def complete_title_details(self):
        return {
            "title": "Campus booking system",
            "potential_collaborator": "Faculty administration",
            "required_skills": "Web development",
            "preferred_skills": "UI design",
            "prerequisite_courses": "Database design",
            "tools": "FastAPI",
            "description": "Manage campus room bookings.",
            "expected_outcome": "A working booking prototype.",
            "quota": 2,
        }

    def test_incomplete_submission_returns_field_errors_without_creating_a_title(self):
        payload = FypTitleCreate(title="ppp", description="   ", submit=True)
        with self.assertRaises(HTTPException) as raised:
            create_fyp_title(payload, self.lecturer, self.db)
        self.assertEqual(raised.exception.status_code, 422)
        fields = {error["loc"][-1] for error in raised.exception.detail}
        self.assertEqual(fields, {
            "potential_collaborator", "required_skills", "preferred_skills", "prerequisite_courses",
            "tools", "description", "expected_outcome",
        })
        self.assertEqual(self.db.query(FypTitle).count(), 1)

    def test_submission_requires_every_text_field_to_have_non_whitespace_content(self):
        details = self.complete_title_details()
        for field in details.keys() - {"quota"}:
            with self.subTest(field=field), self.assertRaises(HTTPException) as raised:
                create_fyp_title(FypTitleCreate(**{**details, field: " \n "}, submit=True), self.lecturer, self.db)
            self.assertEqual(raised.exception.status_code, 422)
            self.assertEqual(raised.exception.detail[0]["loc"], ["body", field])
        self.assertEqual(self.db.query(FypTitle).count(), 1)

    def test_partial_draft_can_be_saved_but_cannot_be_submitted(self):
        draft = create_fyp_title(FypTitleCreate(title="Unfinished project"), self.lecturer, self.db)
        self.assertEqual(draft.status, "draft")
        self.assertIsNone(draft.description)
        with patch("app.routers.fyp_titles.enforce_activity"), self.assertRaises(HTTPException) as raised:
            update_my_lecturer_title(draft.id, FypTitleUpdate(title="Changed project", submit=True), self.lecturer, self.db)
        self.assertEqual(raised.exception.status_code, 422)
        saved = self.db.get(FypTitle, draft.id)
        self.assertEqual(saved.status, FypTitleStatus.draft)
        self.assertEqual(saved.title, "Unfinished project")
        self.assertIsNone(saved.submitted_at)

    def test_complete_create_and_saved_draft_can_be_submitted(self):
        details = self.complete_title_details()
        with patch("app.routers.fyp_titles.enforce_activity"):
            submitted = create_fyp_title(FypTitleCreate(**details, submit=True), self.lecturer, self.db)
            self.assertEqual(submitted.status, "pending")
            self.assertIsNotNone(submitted.submitted_at)
            draft = create_fyp_title(FypTitleCreate(**details), self.lecturer, self.db)
            # Submit-only requests use the complete content already saved in the draft.
            updated = update_my_lecturer_title(draft.id, FypTitleUpdate(submit=True), self.lecturer, self.db)
            self.assertEqual(updated.status, "pending")
            self.assertEqual(updated.description, details["description"])
            self.assertIsNotNone(updated.submitted_at)

    def test_pending_title_returns_to_draft_and_can_be_edited_and_resubmitted(self):
        details = self.complete_title_details()
        submitted = create_fyp_title(FypTitleCreate(**details, submit=True), self.lecturer, self.db)
        coordinator = self.user("Coordinator", "Example", UserRole.coordinator)
        original = next(topic for topic in load_topics(self.db) if topic["key"] == f"lecturer:{submitted.id}")

        draft = return_my_lecturer_title_to_draft(submitted.id, self.lecturer, self.db)
        self.assertEqual(draft.id, submitted.id)
        self.assertEqual(draft.status, "draft")
        self.assertIsNone(draft.submitted_at)
        for name, value in details.items():
            self.assertEqual(getattr(draft, name), value)
        self.assertEqual(get_submitted_titles_for_review(coordinator, self.db), [])
        repeated = return_my_lecturer_title_to_draft(submitted.id, self.lecturer, self.db)
        self.assertEqual(repeated.model_dump(), draft.model_dump())

        update_my_lecturer_title(draft.id, FypTitleUpdate(tools="Python and React"), self.lecturer, self.db)
        with patch("app.routers.fyp_titles.datetime") as clock:
            clock.now.return_value = submitted.submitted_at + timedelta(minutes=1)
            resubmitted = update_my_lecturer_title(draft.id, FypTitleUpdate(submit=True), self.lecturer, self.db)
        self.assertEqual(resubmitted.status, "pending")
        self.assertEqual(resubmitted.tools, "Python and React")
        self.assertEqual([row["id"] for row in get_submitted_titles_for_review(coordinator, self.db)], [draft.id])
        latest = next(topic for topic in load_topics(self.db) if topic["key"] == original["key"])
        self.assertEqual(latest["content_hash"], original["content_hash"])
        self.assertNotEqual(review_token(latest, []), review_token(original, []))

    def test_return_to_draft_requires_ownership_and_a_pending_title(self):
        other_lecturer = self.user("Another", "Lecturer", UserRole.lecturer)
        pending = create_fyp_title(FypTitleCreate(**self.complete_title_details(), submit=True), self.lecturer, self.db)
        for title_id, actor, code in ((pending.id, other_lecturer, 404), (self.title.id, self.lecturer, 409)):
            with self.subTest(title_id=title_id), self.assertRaises(HTTPException) as raised:
                return_my_lecturer_title_to_draft(title_id, actor, self.db)
            self.assertEqual(raised.exception.status_code, code)
            self.db.rollback()
        with self.assertRaises(HTTPException) as raised:
            delete_my_lecturer_title(pending.id, self.lecturer, self.db)
        self.assertEqual(raised.exception.status_code, 409)
        self.assertEqual(self.db.get(FypTitle, pending.id).status, FypTitleStatus.pending)

    def test_submitting_a_draft_cannot_clear_required_details_or_quota(self):
        draft = create_fyp_title(FypTitleCreate(**self.complete_title_details()), self.lecturer, self.db)
        for field in ("expected_outcome", "quota"):
            with self.subTest(field=field), patch("app.routers.fyp_titles.enforce_activity"), self.assertRaises(HTTPException) as raised:
                update_my_lecturer_title(draft.id, FypTitleUpdate(**{field: None}, submit=True), self.lecturer, self.db)
            self.assertEqual(raised.exception.status_code, 422)
            self.assertEqual(raised.exception.detail[0]["loc"], ["body", field])
        self.assertEqual(self.db.get(FypTitle, draft.id).status, FypTitleStatus.draft)
        self.assertEqual(self.db.get(FypTitle, draft.id).quota, 2)


if __name__ == "__main__":
    unittest.main()
