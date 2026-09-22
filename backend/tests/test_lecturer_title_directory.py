import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import StudentFypRanking
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.fyp_titles import get_my_lecturer_titles, update_my_lecturer_title
from app.schemas.fyp_title import FypTitleOut, FypTitleUpdate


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


if __name__ == "__main__":
    unittest.main()
