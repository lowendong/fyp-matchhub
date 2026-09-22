from sqlalchemy import inspect, text


def ensure_topic_status_schema(engine):
    """Append the new status to an existing MySQL ENUM without changing data.

    create_all creates new tables but cannot extend pre-existing enum columns.
    SQLite stores this enum as VARCHAR and needs no alteration.
    """
    if engine.dialect.name != "mysql":
        return
    columns = inspect(engine).get_columns("fyp_titles")
    status = next(column for column in columns if column["name"] == "status")
    values = getattr(status["type"], "enums", None)
    if values is None or "revision_requested" in values:
        return
    # Values originate in schema introspection, not an HTTP request.
    enum_sql = ",".join("'" + value.replace("'", "''") + "'" for value in [*values, "revision_requested"])
    nullable = "NULL" if status["nullable"] else "NOT NULL"
    default_value = status.get("default")
    default_sql = ""
    if default_value is not None:
        raw_default = str(default_value)
        if not (raw_default.startswith("'") and raw_default.endswith("'")):
            raw_default = "'" + raw_default.replace("'", "''") + "'"
        default_sql = " DEFAULT " + raw_default
    with engine.begin() as connection:
        connection.execute(text(f"ALTER TABLE fyp_titles MODIFY COLUMN status ENUM({enum_sql}) {nullable}{default_sql}"))
