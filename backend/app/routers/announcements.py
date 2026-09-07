from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.announcement import Announcement
from app.models.student_profile import StudentProfile
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.announcement import AnnouncementCreate, AnnouncementOut, AnnouncementUpdate


router = APIRouter(prefix="/announcements", tags=["Announcements"])

ALLOWED_AUDIENCES = {
    "All Department",
    "Software Engineering",
    "Artificial Intelligence",
    "Information System",
    "Computer System & Network",
    "Multimedia",
    "Final Year Students",
}


def get_role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def require_coordinator(user: User) -> None:
    if get_role_value(user) != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only FYP coordinator accounts can manage announcements.",
        )


def require_student(user: User) -> None:
    if get_role_value(user) != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access student announcements.",
        )


def programme_to_audience(programme: str | None) -> str | None:
    value = str(programme or "").lower()
    if not value:
        return None
    if "artificial" in value or value.strip() == "ai":
        return "Artificial Intelligence"
    if "multimedia" in value:
        return "Multimedia"
    if "information" in value:
        return "Information System"
    if "network" in value or "computer system" in value or "system and technology" in value:
        return "Computer System & Network"
    if "software" in value:
        return "Software Engineering"
    return None


def validate_and_clean(payload: AnnouncementCreate | AnnouncementUpdate) -> dict[str, str]:
    title = payload.title.strip()
    audience = payload.audience.strip()
    message = payload.message.strip()

    if not title:
        raise HTTPException(status_code=400, detail="Please enter an announcement title.")
    if not message:
        raise HTTPException(status_code=400, detail="Please enter an announcement message.")
    if audience not in ALLOWED_AUDIENCES:
        raise HTTPException(status_code=400, detail="Invalid announcement audience.")

    return {"title": title, "audience": audience, "message": message}


@router.get("/coordinator", response_model=list[AnnouncementOut])
def list_coordinator_announcements(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    return db.query(Announcement).order_by(Announcement.created_at.desc(), Announcement.id.desc()).all()


@router.post("/coordinator", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
def create_announcement(
    payload: AnnouncementCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    values = validate_and_clean(payload)
    announcement = Announcement(
        **values,
        published_by_user_id=current_user.id,
    )
    db.add(announcement)
    db.commit()
    db.refresh(announcement)
    return announcement


@router.put("/coordinator/{announcement_id}", response_model=AnnouncementOut)
def update_announcement(
    announcement_id: int,
    payload: AnnouncementUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    announcement = db.query(Announcement).filter(Announcement.id == announcement_id).first()
    if not announcement:
        raise HTTPException(status_code=404, detail="Announcement not found.")

    values = validate_and_clean(payload)
    for field, value in values.items():
        setattr(announcement, field, value)

    db.commit()
    db.refresh(announcement)
    return announcement


@router.get("/student", response_model=list[AnnouncementOut])
def list_student_announcements(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    profile = db.query(StudentProfile).filter(StudentProfile.user_id == current_user.id).first()
    audiences = ["All Department", "Final Year Students"]
    programme_audience = programme_to_audience(profile.programme if profile else None)
    if programme_audience:
        audiences.append(programme_audience)

    return (
        db.query(Announcement)
        .filter(Announcement.audience.in_(audiences))
        .order_by(Announcement.created_at.desc(), Announcement.id.desc())
        .all()
    )
