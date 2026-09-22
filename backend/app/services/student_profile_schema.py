from sqlalchemy import inspect, text


def ensure_student_experience_schema(engine):
    """Add the optional experience field to existing MySQL/SQLite profiles."""
    columns = inspect(engine).get_columns("student_profiles")
    if any(column["name"] == "project_experience" for column in columns):
        return
    with engine.begin() as connection:
        connection.execute(text(
            "ALTER TABLE student_profiles ADD COLUMN project_experience TEXT NULL"
        ))


def ensure_user_profile_picture_schema(engine):
    """Add persisted profile-picture metadata to existing user tables."""
    column_names = {column["name"] for column in inspect(engine).get_columns("users")}
    statements = []

    if "profile_picture_path" not in column_names:
        statements.append(
            "ALTER TABLE users ADD COLUMN profile_picture_path VARCHAR(500) NULL"
        )
    if "profile_picture_updated_at" not in column_names:
        statements.append(
            "ALTER TABLE users ADD COLUMN profile_picture_updated_at DATETIME NULL"
        )

    if statements:
        with engine.begin() as connection:
            for statement in statements:
                connection.execute(text(statement))
