from sqlalchemy import MetaData, Table, UniqueConstraint, inspect, text
from sqlalchemy.schema import CreateTable


ROUND_UNIQUES = {
    "student_fyp_rankings": [
        (("student_id", "rank_position"), "uq_student_round_rank_position"),
        (("student_id", "fyp_title_id"), "uq_student_round_rank_title"),
    ],
    "student_own_proposals": [
        (("student_id", "lecturer_user_id"), "uq_student_round_own_proposal_lecturer"),
    ],
}


def _round_columns(columns):
    return (columns[0], "application_round", *columns[1:])


def _sqlite_round_constraints(engine, table_name, definitions):
    """Rebuild in one transaction, retaining IDs, foreign keys, indexes and triggers.

    SQLite cannot remove a table-level UNIQUE constraint with ALTER TABLE.
    Foreign keys are temporarily disabled on this connection only so allocations
    referencing proposal IDs survive replacing the parent table.
    """
    with engine.connect() as connection:
        foreign_keys = connection.exec_driver_sql("PRAGMA foreign_keys").scalar()
        connection.commit()
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        connection.commit()
        try:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            inspector = inspect(connection)
            table = Table(table_name, MetaData(), autoload_with=connection)
            legacy = {columns for columns, _ in definitions}
            indexes = inspector.get_indexes(table_name)
            legacy_index_names = {item["name"] for item in indexes
                                  if item.get("unique") and tuple(item["column_names"]) in legacy}
            extras = connection.execute(text(
                "SELECT name, sql FROM sqlite_master WHERE tbl_name=:table "
                "AND type IN ('index', 'trigger') AND sql IS NOT NULL"
            ), {"table": table_name}).all()
            for constraint in list(table.constraints):
                if isinstance(constraint, UniqueConstraint) and tuple(c.name for c in constraint.columns) in legacy:
                    table.constraints.remove(constraint)
            existing = {tuple(c.name for c in constraint.columns) for constraint in table.constraints
                        if isinstance(constraint, UniqueConstraint)}
            for columns, name in definitions:
                wanted = _round_columns(columns)
                if wanted not in existing:
                    table.append_constraint(UniqueConstraint(*wanted, name=name))
            temporary_name = f"__round_migration_{table_name}"
            table.name = temporary_name
            quote = connection.dialect.identifier_preparer.quote
            connection.execute(CreateTable(table))
            columns_sql = ", ".join(quote(column.name) for column in table.columns)
            connection.exec_driver_sql(
                f"INSERT INTO {quote(temporary_name)} ({columns_sql}) SELECT {columns_sql} FROM {quote(table_name)}"
            )
            connection.exec_driver_sql(f"DROP TABLE {quote(table_name)}")
            connection.exec_driver_sql(f"ALTER TABLE {quote(temporary_name)} RENAME TO {quote(table_name)}")
            for name, sql in extras:
                if name not in legacy_index_names:
                    connection.exec_driver_sql(sql)
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.exec_driver_sql(f"PRAGMA foreign_keys={int(bool(foreign_keys))}")
            connection.commit()


def _ensure_round_constraints(engine, table_name, definitions):
    inspector = inspect(engine)
    uniques = inspector.get_unique_constraints(table_name) + [
        item for item in inspector.get_indexes(table_name) if item.get("unique")
    ]
    existing = {tuple(item["column_names"]) for item in uniques}
    legacy = {columns for columns, _ in definitions}
    if not (existing & legacy) and all(_round_columns(columns) in existing for columns, _ in definitions):
        return
    if engine.dialect.name == "sqlite":
        _sqlite_round_constraints(engine, table_name, definitions)
        return
    if engine.dialect.name not in {"mysql", "mariadb"}:
        raise RuntimeError("Application-round migrations support SQLite and MySQL installations.")
    quote = engine.dialect.identifier_preparer.quote
    with engine.begin() as connection:
        # Add replacement indexes first: MySQL may use the old index for a FK.
        for columns, name in definitions:
            wanted = _round_columns(columns)
            if wanted not in existing:
                column_sql = ", ".join(quote(column) for column in wanted)
                connection.exec_driver_sql(f"ALTER TABLE {quote(table_name)} ADD CONSTRAINT {quote(name)} UNIQUE ({column_sql})")
        removed = set()
        for item in uniques:
            if tuple(item["column_names"]) in legacy and item["name"] not in removed:
                connection.exec_driver_sql(f"ALTER TABLE {quote(table_name)} DROP INDEX {quote(item['name'])}")
                removed.add(item["name"])


def ensure_ranking_review_schema(engine):
    """Preserve existing applications as round one and upgrade their constraints."""
    tables = set(inspect(engine).get_table_names())
    columns = ({column["name"] for column in inspect(engine).get_columns("student_fyp_rankings")}
               if "student_fyp_rankings" in tables else set())
    statements = []
    if "student_fyp_rankings" in tables and "review_status" not in columns:
        statements.append(
            "ALTER TABLE student_fyp_rankings "
            "ADD COLUMN review_status VARCHAR(20) NOT NULL DEFAULT 'Pending'"
        )
    if "student_fyp_rankings" in tables and "reviewed_at" not in columns:
        statements.append("ALTER TABLE student_fyp_rankings ADD COLUMN reviewed_at DATETIME NULL")
    if "student_fyp_rankings" in tables and "approved_score" not in columns:
        statements.append("ALTER TABLE student_fyp_rankings ADD COLUMN approved_score INTEGER NULL")
    for table_name in ROUND_UNIQUES:
        if table_name not in tables:
            continue
        table_columns = {column["name"] for column in inspect(engine).get_columns(table_name)}
        if "application_round" not in table_columns:
            statements.append(f"ALTER TABLE {table_name} ADD COLUMN application_round INTEGER NOT NULL DEFAULT 1")
        if "decision_reason" not in table_columns:
            statements.append(f"ALTER TABLE {table_name} ADD COLUMN decision_reason TEXT NULL")
    if statements:
        with engine.begin() as connection:
            for statement in statements:
                connection.execute(text(statement))
    for table_name, definitions in ROUND_UNIQUES.items():
        if table_name in tables:
            _ensure_round_constraints(engine, table_name, definitions)
