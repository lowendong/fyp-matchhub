from sqlalchemy.orm import Session

from app.models.user import User, UserRole
from app.services.security import hash_password

DEMO_USERS = [
    ("Student", "Demo", "student@siswa.um.edu.my", "Student123!", UserRole.student),
    ("Lecturer", "Demo", "lecturer@um.edu.my", "Lecturer123!", UserRole.lecturer),
    ("Coordinator", "Demo", "coordinator@um.edu.my", "Coordinator123!", UserRole.coordinator),
    ("Collaborator", "Demo", "collaborator@example.com", "Collaborator123!", UserRole.collaborator),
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
