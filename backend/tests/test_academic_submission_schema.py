import unittest

from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError

from app.services.academic_submission_schema import ensure_academic_submission_phase_schema


class AcademicSubmissionSchemaTest(unittest.TestCase):
    def test_upgrade_keeps_legacy_submissions_and_evaluations(self):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        with engine.connect() as connection:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            connection.commit()
            with connection.begin():
                connection.exec_driver_sql("CREATE TABLE student_project_allocations (id INTEGER PRIMARY KEY)")
                connection.exec_driver_sql("INSERT INTO student_project_allocations VALUES (10)")
                connection.exec_driver_sql("""
                    CREATE TABLE academic_project_submissions (
                        id INTEGER PRIMARY KEY,
                        project_allocation_id INTEGER NOT NULL REFERENCES student_project_allocations(id),
                        submission_type VARCHAR(30) NOT NULL,
                        link_url VARCHAR(2048) NOT NULL,
                        CONSTRAINT uq_academic_submission_project_type UNIQUE (project_allocation_id, submission_type),
                        CONSTRAINT ck_academic_submission_type CHECK (submission_type IN ('monitoring', 'viva', 'final_report'))
                    )
                """)
                connection.exec_driver_sql("""
                    CREATE TABLE academic_project_evaluations (
                        id INTEGER PRIMARY KEY,
                        submission_id INTEGER NOT NULL REFERENCES academic_project_submissions(id) ON DELETE CASCADE
                    )
                """)
                connection.exec_driver_sql("CREATE INDEX ix_submission_type ON academic_project_submissions (submission_type)")
                connection.exec_driver_sql("INSERT INTO academic_project_submissions VALUES (42, 10, 'viva', 'https://example.test/old')")
                connection.exec_driver_sql("INSERT INTO academic_project_evaluations VALUES (123, 42)")

        ensure_academic_submission_phase_schema(engine)
        ensure_academic_submission_phase_schema(engine)
        with engine.begin() as connection:
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_keys").scalar(), 1)
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_key_check").all(), [])
            old_row = connection.exec_driver_sql("""
                SELECT project_phase, link_url FROM academic_project_submissions
                JOIN academic_project_evaluations ON submission_id = academic_project_submissions.id
                WHERE academic_project_evaluations.id = 123
            """).one()
            self.assertEqual(tuple(old_row), (1, "https://example.test/old"))
            self.assertIn("ix_submission_type", {
                row[1] for row in connection.exec_driver_sql("PRAGMA index_list(academic_project_submissions)")
            })
            insert = """
                INSERT INTO academic_project_submissions (project_allocation_id, submission_type, project_phase, link_url)
                VALUES (10, 'viva', ?, 'https://example.test/new')
            """
            connection.exec_driver_sql(insert, (2,))
            with self.assertRaises(IntegrityError):
                connection.exec_driver_sql(insert, (2,))
            with self.assertRaises(IntegrityError):
                connection.exec_driver_sql(insert, (3,))
