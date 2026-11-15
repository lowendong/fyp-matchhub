import unittest
from types import SimpleNamespace

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.academic_submission import AcademicProjectEvaluation, AcademicProjectSubmission
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import PanelAssignment, StudentProjectAllocation, utc_now
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.academic_submissions import (
    RUBRICS,
    get_lecturer_submissions,
    publish_lecturer_evaluation,
    rubric_for_evaluation,
    save_lecturer_evaluation_draft,
    student_submission_state,
)
from app.schemas.academic_submission import AcademicEvaluationUpsert


class AcademicEvaluationWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def tearDown(self):
        self.engine.dispose()

    @staticmethod
    def user(name, role):
        return User(
            first_name=name,
            last_name="Test",
            email=f"{name.lower()}@evaluation.test",
            password_hash="test",
            role=role,
            is_active=True,
        )

    def test_viva_uses_monitoring_dimensions_but_keeps_published_legacy_results(self):
        self.assertEqual(RUBRICS["viva"], RUBRICS["monitoring"])
        self.assertEqual(len(RUBRICS["viva"]), 9)
        self.assertEqual(RUBRICS["viva"][-1]["category"], "Soft Skills Dimensions")
        legacy_result = SimpleNamespace(status="published", criteria={"project_content": "Satisfactory"})
        self.assertEqual(rubric_for_evaluation("viva", legacy_result)[0]["code"], "project_content")

    def test_panel_draft_is_private_and_published_result_reaches_student(self):
        with self.Session() as db:
            student = self.user("Student", UserRole.student)
            supervisor = self.user("Supervisor", UserRole.lecturer)
            panel_one = self.user("PanelOne", UserRole.lecturer)
            panel_two = self.user("PanelTwo", UserRole.lecturer)
            outsider = self.user("Outsider", UserRole.lecturer)
            db.add_all([student, supervisor, panel_one, panel_two, outsider])
            db.flush()
            db.add(StudentProfile(user_id=student.id, full_name="Student Test", matric_number="EV001"))
            title = FypTitle(
                lecturer_user_id=supervisor.id,
                title="Evaluation Project",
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
                supervisor_user_id=supervisor.id,
                project_title=title.title,
                selected_rank=1,
                is_active=True,
            )
            db.add(project)
            db.flush()
            db.add(PanelAssignment(
                project_allocation_id=project.id,
                panel_one_user_id=panel_one.id,
                panel_two_user_id=panel_two.id,
                status="published",
                created_by_user_id=supervisor.id,
                validated_at=utc_now(),
                published_at=utc_now(),
            ))
            submissions = {}
            for submission_type in ("monitoring", "viva", "final_report"):
                submission = AcademicProjectSubmission(
                    project_allocation_id=project.id,
                    submission_type=submission_type,
                    link_url=f"https://example.test/{submission_type}",
                    submitted_by_user_id=student.id,
                )
                db.add(submission)
                submissions[submission_type] = submission
            db.commit()

            draft = save_lecturer_evaluation_draft(
                submissions["monitoring"].id,
                AcademicEvaluationUpsert(
                    overall_result="Satisfactory",
                    criteria={"objectives": "Satisfactory"},
                    feedback="Draft feedback",
                ),
                db=db,
                current_user=panel_one,
            )["evaluation"]
            self.assertEqual(draft["status"], "draft")
            self.assertIsNone(student_submission_state(db, project)["results"]["monitoring"]["panel_1"])

            with self.assertRaises(HTTPException) as incomplete:
                publish_lecturer_evaluation(
                    submissions["monitoring"].id,
                    AcademicEvaluationUpsert(overall_result="Satisfactory", criteria={"objectives": "Satisfactory"}),
                    db=db,
                    current_user=panel_one,
                )
            self.assertEqual(incomplete.exception.status_code, 409)

            ratings = {item["code"]: "Satisfactory" for item in RUBRICS["monitoring"]}
            published = publish_lecturer_evaluation(
                submissions["monitoring"].id,
                AcademicEvaluationUpsert(
                    overall_result="Satisfactory",
                    criteria=ratings,
                    feedback="Proceed to the next milestone.",
                ),
                db=db,
                current_user=panel_one,
            )["evaluation"]
            self.assertEqual(published["status"], "published")
            student_result = student_submission_state(db, project)["results"]["monitoring"]
            self.assertEqual(student_result["panel_1"]["overall_result"], "Satisfactory")
            self.assertIsNone(student_result["panel_2"])

            lecturer_rows = get_lecturer_submissions(db=db, current_user=panel_one)["submissions"]
            monitoring_row = next(row for row in lecturer_rows if row["submission_type"] == "monitoring")
            self.assertEqual(monitoring_row["evaluation"]["status"], "published")
            self.assertTrue(monitoring_row["can_evaluate"])
            supervisor_rows = get_lecturer_submissions(db=db, current_user=supervisor)["submissions"]
            supervisor_row = next(row for row in supervisor_rows if row["submission_type"] == "monitoring")
            self.assertEqual(supervisor_row["link_url"], submissions["monitoring"].link_url)
            self.assertFalse(supervisor_row["can_evaluate"])
            self.assertIsNone(supervisor_row["evaluation"])
            self.assertEqual(supervisor_row["rubric"], [])
            self.assertEqual(
                tuple(monitoring_row["rating_options"]),
                ("Satisfactory", "Unsatisfactory", "Not Applicable"),
            )
            self.assertEqual(
                tuple(monitoring_row["overall_result_options"]),
                ("Satisfactory", "Unsatisfactory", "Not Applicable"),
            )

            with self.assertRaises(HTTPException) as invalid_rating:
                save_lecturer_evaluation_draft(
                    submissions["viva"].id,
                    AcademicEvaluationUpsert(criteria={"project_content": "Good"}),
                    db=db,
                    current_user=panel_two,
                )
            self.assertEqual(invalid_rating.exception.status_code, 400)

            with self.assertRaises(HTTPException) as invalid_overall:
                save_lecturer_evaluation_draft(
                    submissions["viva"].id,
                    AcademicEvaluationUpsert(overall_result="Revision Required"),
                    db=db,
                    current_user=panel_two,
                )
            self.assertEqual(invalid_overall.exception.status_code, 400)

            with self.assertRaises(HTTPException) as old_viva_criterion:
                save_lecturer_evaluation_draft(
                    submissions["viva"].id,
                    AcademicEvaluationUpsert(criteria={"project_content": "Satisfactory"}),
                    db=db,
                    current_user=panel_two,
                )
            self.assertEqual(old_viva_criterion.exception.status_code, 400)

            viva_ratings = {item["code"]: "Satisfactory" for item in RUBRICS["viva"]}
            viva_result = publish_lecturer_evaluation(
                submissions["viva"].id,
                AcademicEvaluationUpsert(overall_result="Satisfactory", criteria=viva_ratings),
                db=db,
                current_user=panel_two,
            )["evaluation"]
            self.assertEqual(len(viva_result["criteria"]), 9)
            self.assertEqual(viva_result["criteria"][0]["label"], "Objectives")
            self.assertEqual(student_submission_state(db, project)["results"]["viva"]["panel_2"]["overall_result"], "Satisfactory")

            for unauthorized in (supervisor, outsider):
                with self.assertRaises(HTTPException) as denied:
                    save_lecturer_evaluation_draft(
                        submissions["monitoring"].id,
                        AcademicEvaluationUpsert(),
                        db=db,
                        current_user=unauthorized,
                    )
                self.assertEqual(denied.exception.status_code, 403)
            with self.assertRaises(HTTPException) as final_report_denied:
                save_lecturer_evaluation_draft(
                    submissions["final_report"].id,
                    AcademicEvaluationUpsert(),
                    db=db,
                    current_user=panel_one,
                )
            self.assertEqual(final_report_denied.exception.status_code, 403)
            self.assertEqual(db.query(AcademicProjectEvaluation).count(), 2)


if __name__ == "__main__":
    unittest.main()
