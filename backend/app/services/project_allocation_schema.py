"""Keep historical allocations while enforcing one active project per student."""
from sqlalchemy import Column, Computed, Integer, MetaData, Table, UniqueConstraint, inspect, text
from sqlalchemy.schema import CreateTable


TABLE = "student_project_allocations"
HISTORY_INDEX = "ix_project_allocation_student_history"
ACTIVE_INDEX = "uq_project_allocation_active_student"


def _sqlite_history_schema(engine):
    # Rebuilding also handles old table-level UNIQUE constraints. IDs and every
    # dependent submission, panel and collaborator record remain unchanged.
    with engine.connect() as connection:
        foreign_keys = connection.exec_driver_sql("PRAGMA foreign_keys").scalar()
        connection.commit()
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        connection.commit()
        try:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            inspector = inspect(connection)
            table = Table(TABLE, MetaData(), autoload_with=connection)
            legacy_indexes = {item["name"] for item in inspector.get_indexes(TABLE)
                              if item.get("unique") and item["column_names"] == ["student_user_id"]}
            extras = connection.execute(text(
                "SELECT name, sql FROM sqlite_master WHERE tbl_name=:table "
                "AND type IN ('index', 'trigger') AND sql IS NOT NULL"
            ), {"table": TABLE}).all()
            for constraint in list(table.constraints):
                if isinstance(constraint, UniqueConstraint) and [column.name for column in constraint.columns] == ["student_user_id"]:
                    table.constraints.remove(constraint)
            if "active_student_user_id" not in table.c:
                table.append_column(Column("active_student_user_id", Integer,
                    Computed("CASE WHEN is_active = 1 THEN student_user_id ELSE NULL END", persisted=False)))
            quote = connection.dialect.identifier_preparer.quote
            temporary = "__allocation_history_migration"
            table.name = temporary
            connection.execute(CreateTable(table))
            columns = ", ".join(quote(column.name) for column in table.columns if column.computed is None)
            connection.exec_driver_sql(f"INSERT INTO {quote(temporary)} ({columns}) SELECT {columns} FROM {quote(TABLE)}")
            connection.exec_driver_sql(f"DROP TABLE {quote(TABLE)}")
            connection.exec_driver_sql(f"ALTER TABLE {quote(temporary)} RENAME TO {quote(TABLE)}")
            for name, sql in extras:
                if name not in legacy_indexes:
                    connection.exec_driver_sql(sql)
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.exec_driver_sql(f"PRAGMA foreign_keys={int(bool(foreign_keys))}")
            connection.commit()


def ensure_project_allocation_history_schema(engine):
    inspector = inspect(engine)
    if TABLE not in inspector.get_table_names():
        return
    indexes = inspector.get_indexes(TABLE)
    constraints = inspector.get_unique_constraints(TABLE)
    uniques = constraints + [item for item in indexes if item.get("unique")]
    legacy = {item["name"] for item in uniques if item["column_names"] == ["student_user_id"]}
    dialect = engine.dialect.name
    if dialect == "sqlite" and any(item["column_names"] == ["student_user_id"] for item in constraints):
        _sqlite_history_schema(engine)
    elif dialect not in {"sqlite", "mysql", "mariadb"}:
        raise RuntimeError("Project-allocation migrations support SQLite and MySQL installations.")
    quote = engine.dialect.identifier_preparer.quote
    with engine.begin() as connection:
        inspector = inspect(connection)
        names = {item["name"] for item in inspector.get_indexes(TABLE)}
        # MySQL needs a replacement student index before its old FK index goes.
        if HISTORY_INDEX not in names:
            connection.exec_driver_sql(f"CREATE INDEX {quote(HISTORY_INDEX)} ON {quote(TABLE)} (student_user_id)")
        if "active_student_user_id" not in {item["name"] for item in inspector.get_columns(TABLE)}:
            connection.exec_driver_sql(
                f"ALTER TABLE {quote(TABLE)} ADD COLUMN active_student_user_id INTEGER "
                "GENERATED ALWAYS AS (CASE WHEN is_active = 1 THEN student_user_id ELSE NULL END) VIRTUAL"
            )
        if ACTIVE_INDEX not in names:
            connection.exec_driver_sql(f"CREATE UNIQUE INDEX {quote(ACTIVE_INDEX)} ON {quote(TABLE)} (active_student_user_id)")
        for name in legacy:
            if name not in names:
                continue
            if dialect == "sqlite":
                connection.exec_driver_sql(f"DROP INDEX {quote(name)}")
            else:
                connection.exec_driver_sql(f"ALTER TABLE {quote(TABLE)} DROP INDEX {quote(name)}")
