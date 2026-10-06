"""Upgrade old allocation uniqueness without deleting project history."""
import unittest

from sqlalchemy import create_engine, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateTable
from sqlalchemy.dialects import mysql

from app.db import Base
from app.models.academic_submission import AcademicProjectSubmission
from app.models.fyp_title import FypTitle
from app.models.user import User
from app.models.panel_assignment import StudentProjectAllocation
from app.services.project_allocation_schema import ensure_project_allocation_history_schema


class ProjectAllocationHistorySchemaTest(unittest.TestCase):
    def migration_case(self, table_unique):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        with engine.connect() as connection:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            connection.commit()
            with connection.begin():
                connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
                connection.exec_driver_sql("INSERT INTO users VALUES (10)")
                connection.exec_driver_sql(
                    "CREATE TABLE student_project_allocations (\n id INTEGER PRIMARY KEY,\n "
                    "student_user_id INTEGER NOT NULL REFERENCES users(id),\n is_active BOOLEAN NOT NULL,\n "
                    "project_title TEXT NOT NULL,\n CHECK(is_active IN (0,1))"
                    + (",\n UNIQUE(student_user_id)" if table_unique else "") + "\n)"
                )
                if not table_unique:
                    connection.exec_driver_sql("CREATE UNIQUE INDEX ix_student_project_allocations_student_user_id ON student_project_allocations(student_user_id)")
                connection.exec_driver_sql("CREATE INDEX existing_title_index ON student_project_allocations(project_title)")
                connection.exec_driver_sql("CREATE TABLE submissions (id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES student_project_allocations(id) ON DELETE CASCADE)")
                connection.exec_driver_sql("CREATE TABLE audit (project_id INTEGER)")
                connection.exec_driver_sql("CREATE TRIGGER allocation_audit AFTER UPDATE ON student_project_allocations BEGIN INSERT INTO audit VALUES (NEW.id); END")
                connection.exec_driver_sql("INSERT INTO student_project_allocations VALUES (41,10,1,'Original')")
                connection.exec_driver_sql("INSERT INTO submissions VALUES (91,41)")
        ensure_project_allocation_history_schema(engine)
        ensure_project_allocation_history_schema(engine)
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_keys").scalar(), 1)
            self.assertEqual(tuple(connection.exec_driver_sql("SELECT * FROM submissions").one()), (91, 41))
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_key_check").all(), [])
            self.assertEqual(connection.exec_driver_sql("SELECT project_title FROM student_project_allocations WHERE id=41").scalar(), "Original")
            indexes = {item["name"] for item in inspect(connection).get_indexes("student_project_allocations")}
            self.assertTrue({"existing_title_index", "ix_project_allocation_student_history", "uq_project_allocation_active_student"}.issubset(indexes))
            with self.assertRaises(IntegrityError):
                connection.exec_driver_sql("INSERT INTO student_project_allocations(id,student_user_id,is_active,project_title) VALUES (42,10,1,'Second active')")
            connection.rollback()
            connection.exec_driver_sql("UPDATE student_project_allocations SET is_active=0 WHERE id=41")
            connection.exec_driver_sql("INSERT INTO student_project_allocations(id,student_user_id,is_active,project_title) VALUES (42,10,1,'New project')")
            connection.exec_driver_sql("INSERT INTO student_project_allocations(id,student_user_id,is_active,project_title) VALUES (43,10,0,'Historical project')")
            self.assertEqual(connection.exec_driver_sql("SELECT count(*) FROM student_project_allocations").scalar(), 3)
            self.assertEqual(connection.exec_driver_sql("SELECT project_id FROM submissions").scalar(), 41)
            self.assertEqual(connection.exec_driver_sql("SELECT project_id FROM audit").scalar(), 41)
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_key_check").all(), [])
            connection.commit()
        ensure_project_allocation_history_schema(engine)

    def test_legacy_unique_index_preserves_records_and_allows_reassignment(self):
        self.migration_case(False)

    def test_legacy_table_constraint_preserves_records_and_allows_reassignment(self):
        self.migration_case(True)

    def test_new_model_generates_mysql_active_unique_guard(self):
        sql = str(CreateTable(StudentProjectAllocation.__table__).compile(dialect=mysql.dialect()))
        self.assertIn("GENERATED ALWAYS AS (CASE WHEN is_active = 1 THEN student_user_id ELSE NULL END) VIRTUAL", sql)
        self.assertNotIn("UNIQUE (student_user_id)", sql)

    def test_real_allocation_schema_can_upgrade_existing_projects(self):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        # Simulate the previous ORM schema, including all original checks/FKs.
        with engine.begin() as connection:
            connection.exec_driver_sql("DROP INDEX uq_project_allocation_active_student")
            connection.exec_driver_sql("DROP INDEX ix_project_allocation_student_history")
            connection.exec_driver_sql("ALTER TABLE student_project_allocations DROP COLUMN active_student_user_id")
            connection.exec_driver_sql("CREATE UNIQUE INDEX ix_student_project_allocations_student_user_id ON student_project_allocations(student_user_id)")
            connection.execute(User.__table__.insert(), [
                {"id": 1, "first_name": "Student", "last_name": "One", "email": "student@example.test", "password_hash": "test", "role": "student"},
                {"id": 2, "first_name": "Lecturer", "last_name": "One", "email": "lecturer@example.test", "password_hash": "test", "role": "lecturer"},
            ])
            connection.execute(FypTitle.__table__.insert().values(id=3, lecturer_user_id=2, title="Legacy project", status="approved", quota=1, allocated_count=1))
            connection.execute(StudentProjectAllocation.__table__.insert().values(id=4, student_user_id=1,
                supervisor_user_id=2, source_type="ranked_title", fyp_title_id=3, project_title="Legacy project", is_active=True))
            connection.execute(AcademicProjectSubmission.__table__.insert().values(id=5, project_allocation_id=4,
                submission_type="monitoring", link_url="https://example.test/legacy", submitted_by_user_id=1))
        ensure_project_allocation_history_schema(engine)
        ensure_project_allocation_history_schema(engine)
        with engine.begin() as connection:
            connection.exec_driver_sql("UPDATE student_project_allocations SET is_active=0 WHERE id=4")
            connection.exec_driver_sql("INSERT INTO student_project_allocations(student_user_id,supervisor_user_id,source_type,fyp_title_id,project_title,is_active,allocated_at,updated_at) VALUES (1,2,'ranked_title',3,'New assignment',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            self.assertEqual(connection.exec_driver_sql("SELECT project_allocation_id FROM academic_project_submissions").scalar(), 4)
            self.assertEqual(connection.exec_driver_sql("SELECT count(*) FROM student_project_allocations").scalar(), 2)
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_key_check").all(), [])
