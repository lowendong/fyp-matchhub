"""Idempotent deadline migration for existing MySQL and SQLite installations."""
from datetime import datetime, time, timedelta, timezone

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app.models.deadline_event import DeadlineEvent, DeadlineScopeState

MALAYSIA = timezone(timedelta(hours=8))
# Only unambiguous built-in events are linked during migration.
LEGACY_ACTIVITIES = {
    "Lecturer Title Submission": "lecturer_title_submission",
    "Student Ranking Deadline": "student_ranking",
}


def ensure_deadline_policy_schema(engine):
    columns = {item["name"] for item in inspect(engine).get_columns("deadline_events")}
    additions = {
        "activity_id": "VARCHAR(50) NOT NULL DEFAULT 'general'",
        "application_round": "INTEGER NOT NULL DEFAULT 1",
        "project_phase": "INTEGER NULL",
        "academic_period_id": "INTEGER NULL REFERENCES academic_periods(id)",
        "policy_key": "VARCHAR(80) NULL",
        "opens_at": "DATETIME NULL", "due_at": "DATETIME NULL", "closes_at": "DATETIME NULL",
        "late_policy": "VARCHAR(20) NOT NULL DEFAULT 'strict'",
    }
    migrated_legacy = "activity_id" not in columns
    with engine.begin() as connection:
        for name, definition in additions.items():
            if name not in columns:
                connection.execute(text(f"ALTER TABLE deadline_events ADD COLUMN {name} {definition}"))
    inspector = inspect(engine)
    unique_columns = [item["column_names"] for item in inspector.get_unique_constraints("deadline_events")]
    unique_columns += [item["column_names"] for item in inspector.get_indexes("deadline_events") if item.get("unique")]
    if ["policy_key"] not in unique_columns:
        with engine.begin() as connection:
            connection.execute(text("CREATE UNIQUE INDEX uq_deadline_policy_key ON deadline_events (policy_key)"))
    with Session(engine) as db:
        if db.get(DeadlineScopeState, 0) is None:
            db.add(DeadlineScopeState(scope_id=0, revision=0))
        if migrated_legacy:
            for title, activity_id in LEGACY_ACTIVITIES.items():
                events = db.query(DeadlineEvent).filter_by(title=title).all()
                if len(events) != 1 or not events[0].deadline_date:
                    continue
                event = events[0]
                # Date-only deadlines previously stayed open through the full MY day.
                closing = datetime.combine(event.deadline_date + timedelta(days=1), time.min, MALAYSIA)
                event.activity_id = activity_id
                event.policy_key = f"{activity_id}:0"
                event.opens_at = datetime(2000, 1, 1, tzinfo=timezone.utc)
                event.closes_at = closing.astimezone(timezone.utc)
        # Preserve every existing final cutoff. Old calendar events only had a
        # due timestamp, so use it when there is no saved closing timestamp.
        for event in db.query(DeadlineEvent).filter(DeadlineEvent.closes_at.is_(None), DeadlineEvent.due_at.is_not(None)):
            event.closes_at = event.due_at
        # Pathway 2 proposals no longer have a lecturer review deadline.
        # Reopening audits retain their event snapshot; application results stay intact.
        db.query(DeadlineEvent).filter_by(activity_id="lecturer_proposal_review").delete(synchronize_session=False)
        db.commit()
