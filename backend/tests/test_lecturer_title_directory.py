import unittest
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
from app.routers.fyp_titles import create_fyp_title, get_my_lecturer_titles, update_my_lecturer_title
from app.schemas.fyp_title import FypTitleCreate, FypTitleOut, FypTitleUpdate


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
