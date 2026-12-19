from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session

from app.models.deadline_event import DeadlineEvent, DeadlineScopeState
from app.models.user import User, UserRole
from app.services.security import hash_password

DEMO_USERS = [
    ("Student", "Demo", "student@siswa.um.edu.my", "Student123!", UserRole.student),
    ("Lecturer", "Demo", "lecturer@um.edu.my", "Lecturer123!", UserRole.lecturer),
    ("Coordinator", "Demo", "coordinator@um.edu.my", "Coordinator123!", UserRole.coordinator),
    ("Collaborator", "Demo", "collaborator@example.com", "Collaborator123!", UserRole.collaborator),
    ("Admin", "Demo", "admin@um.edu.my", "Admin123!", UserRole.admin),
]
DEMO_PASSWORDS = {email: password for _, _, email, password, _ in DEMO_USERS}


def seed_demo_users(db: Session) -> None:
    for first_name, last_name, email, password, role in DEMO_USERS:
        existing = db.query(User).filter(User.email == email).first()
        if existing:
            continue
        db.add(
            User(
                first_name=first_name,
                last_name=last_name,
                email=email,
                password_hash=hash_password(password),
                role=role,
            )
        )
    db.commit()


DEFAULT_DEADLINE_EVENTS = [
    ("Lecturer Title Submission", date(2026, 5, 20)),
    ("Coordinator Title Review", date(2026, 5, 24)),
    ("Student Ranking Deadline", date(2026, 5, 31)),
    ("Lecturer Allocation Review", date(2026, 6, 7)),
]


def seed_default_deadlines(db: Session) -> None:
    if db.query(DeadlineEvent).first():
        return

    # Policy mutations increment this persisted guard. An empty list after the
    # coordinator deletes all events must stay empty across backend restarts.
    registry = db.get(DeadlineScopeState, 0)
    if registry and registry.revision > 0:
        return

    coordinator = db.query(User).filter(User.role == UserRole.coordinator).first()
    from app.services.deadline_schema import LEGACY_ACTIVITIES, MALAYSIA
    for title, deadline_date in DEFAULT_DEADLINE_EVENTS:
        activity = LEGACY_ACTIVITIES.get(title, "general")
        closing = datetime.combine(deadline_date + timedelta(days=1), time.min, MALAYSIA).astimezone(timezone.utc)
        db.add(DeadlineEvent(
            title=title, deadline_date=deadline_date, activity_id=activity,
            policy_key=f"{activity}:0" if activity != "general" else None,
            opens_at=datetime(2000, 1, 1, tzinfo=timezone.utc) if activity != "general" else None,
            closes_at=closing,
            created_by_user_id=coordinator.id if coordinator else None,
        ))
    db.commit()
