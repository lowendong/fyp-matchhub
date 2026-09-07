from datetime import date

from sqlalchemy.orm import Session

from app.models.deadline_event import DeadlineEvent
from app.models.user import User, UserRole
from app.services.security import hash_password

DEMO_USERS = [
    ("Student", "Demo", "student@siswa.um.edu.my", "Student123!", UserRole.student),
    ("Lecturer", "Demo", "lecturer@um.edu.my", "Lecturer123!", UserRole.lecturer),
    ("Coordinator", "Demo", "coordinator@um.edu.my", "Coordinator123!", UserRole.coordinator),
    ("Collaborator", "Demo", "collaborator@example.com", "Collaborator123!", UserRole.collaborator),
    ("Admin", "Demo", "admin@um.edu.my", "Admin123!", UserRole.admin),
]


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

    coordinator = db.query(User).filter(User.role == UserRole.coordinator).first()
    db.add_all(
        [
            DeadlineEvent(
                title=title,
                deadline_date=deadline_date,
                created_by_user_id=coordinator.id if coordinator else None,
            )
            for title, deadline_date in DEFAULT_DEADLINE_EVENTS
        ]
    )
    db.commit()
