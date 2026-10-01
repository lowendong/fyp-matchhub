from sqlalchemy import inspect, text


def ensure_ranking_review_schema(engine):
    """Preserve existing rankings while adding lecturer decisions on startup."""
    columns = {column["name"] for column in inspect(engine).get_columns("student_fyp_rankings")}
    statements = []
    if "review_status" not in columns:
        statements.append(
            "ALTER TABLE student_fyp_rankings "
            "ADD COLUMN review_status VARCHAR(20) NOT NULL DEFAULT 'Pending'"
        )
    if "reviewed_at" not in columns:
        statements.append("ALTER TABLE student_fyp_rankings ADD COLUMN reviewed_at DATETIME NULL")
    if statements:
        with engine.begin() as connection:
            for statement in statements:
                connection.execute(text(statement))
