from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.deadline_event import DeadlineEvent
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.deadline_event import DeadlineEventCreate, DeadlineEventOut, DeadlineEventUpdate


router = APIRouter(prefix="/deadlines", tags=["Deadlines"])


def get_role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def require_coordinator(user: User) -> None:
    if get_role_value(user) != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only FYP coordinator accounts can manage deadline events.",
        )


def require_student(user: User) -> None:
    if get_role_value(user) != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access student deadlines.",
        )


def clean_title(title: str) -> str:
    value = title.strip()
    if not value:
        raise HTTPException(status_code=400, detail="Please enter an event title.")
    return value


@router.get("/coordinator", response_model=list[DeadlineEventOut])
def list_coordinator_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    return db.query(DeadlineEvent).order_by(DeadlineEvent.created_at.asc(), DeadlineEvent.id.asc()).all()


@router.post("/coordinator", response_model=DeadlineEventOut, status_code=status.HTTP_201_CREATED)
def create_deadline_event(
    payload: DeadlineEventCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    deadline_event = DeadlineEvent(
        title=clean_title(payload.title),
        deadline_date=payload.deadline_date,
        created_by_user_id=current_user.id,
    )
    db.add(deadline_event)
    db.commit()
    db.refresh(deadline_event)
    return deadline_event


@router.put("/coordinator/{deadline_id}", response_model=DeadlineEventOut)
def update_deadline_event(
    deadline_id: int,
    payload: DeadlineEventUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)
    deadline_event = db.query(DeadlineEvent).filter(DeadlineEvent.id == deadline_id).first()
    if not deadline_event:
        raise HTTPException(status_code=404, detail="Deadline event not found.")

    deadline_event.title = clean_title(payload.title)
    deadline_event.deadline_date = payload.deadline_date
    db.commit()
    db.refresh(deadline_event)
    return deadline_event


@router.get("/student", response_model=list[DeadlineEventOut])
def list_student_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    return (
        db.query(DeadlineEvent)
        .filter(DeadlineEvent.deadline_date.is_not(None))
        .order_by(DeadlineEvent.deadline_date.asc(), DeadlineEvent.id.asc())
        .all()
    )
