"""Separate submissions by Academic Project phase, keeping legacy records in phase 1."""
from sqlalchemy import CheckConstraint, Column, Integer, MetaData, Table, UniqueConstraint, inspect
from sqlalchemy.schema import CreateTable


TABLE = "academic_project_submissions"
LEGACY_UNIQUE = "uq_academic_submission_project_type"
PHASE_UNIQUE = "uq_academic_submission_phase_type"
PHASE_CHECK = "ck_academic_submission_phase"


def _upgrade_sqlite(engine):
    # Rebuild the table to replace its UNIQUE constraint. Keep IDs so all
    # draft and published evaluations still reference the original submissions.
    with engine.connect() as connection:
        foreign_keys = connection.exec_driver_sql("PRAGMA foreign_keys").scalar()
        connection.commit()
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        connection.commit()
        try:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            table = Table(TABLE, MetaData(), autoload_with=connection)
            if "project_phase" not in table.c:
                extras = connection.exec_driver_sql(
                    "SELECT name, sql FROM sqlite_master WHERE tbl_name=? "
                    "AND type IN ('index', 'trigger') AND sql IS NOT NULL", (TABLE,)
                ).all()
                for constraint in list(table.constraints):
                    if constraint.name == LEGACY_UNIQUE:
                        table.constraints.remove(constraint)
                quote = connection.dialect.identifier_preparer.quote
                columns = ", ".join(quote(column.name) for column in table.columns)
                table.name = "__academic_submission_phase_migration"
                table.append_column(Column("project_phase", Integer, nullable=False, server_default="1"))
                table.append_constraint(CheckConstraint("project_phase IN (1, 2)", name=PHASE_CHECK))
                table.append_constraint(UniqueConstraint(
                    "project_allocation_id", "project_phase", "submission_type", name=PHASE_UNIQUE
                ))
                connection.execute(CreateTable(table))
                connection.exec_driver_sql(f"INSERT INTO {table.name} ({columns}) SELECT {columns} FROM {TABLE}")
                connection.exec_driver_sql(f"DROP TABLE {TABLE}")
                connection.exec_driver_sql(f"ALTER TABLE {table.name} RENAME TO {TABLE}")
                for name, sql in extras:
                    if name != LEGACY_UNIQUE:
                        connection.exec_driver_sql(sql)
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.exec_driver_sql(f"PRAGMA foreign_keys={int(bool(foreign_keys))}")
            connection.commit()


def ensure_academic_submission_phase_schema(engine):
    if "project_phase" in {column["name"] for column in inspect(engine).get_columns(TABLE)}:
        return
    if engine.dialect.name == "sqlite":
        _upgrade_sqlite(engine)
    elif engine.dialect.name in {"mysql", "mariadb"}:
        with engine.begin() as connection:
            connection.exec_driver_sql(
                f"ALTER TABLE {TABLE} ADD COLUMN project_phase INTEGER NOT NULL DEFAULT 1, "
                f"ADD CONSTRAINT {PHASE_CHECK} CHECK (project_phase IN (1, 2)), "
                f"ADD UNIQUE INDEX {PHASE_UNIQUE} (project_allocation_id, project_phase, submission_type), "
                f"DROP INDEX {LEGACY_UNIQUE}"
            )
    else:
        raise RuntimeError("Academic Project submission migrations support SQLite and MySQL installations.")
