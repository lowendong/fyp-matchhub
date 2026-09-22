from threading import BoundedSemaphore, Lock

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.models.chatbot import ChatbotTurn
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.chatbot import ChatbotQuestion, ChatbotTurnOut
from app.services.chatbot import build_context, configuration_status, generate_answer

router = APIRouter(prefix="/chatbot", tags=["Q&A Chatbot"])
# These bounds protect one backend worker; use a shared limiter for multi-worker deployment.
_guard = Lock()
_active_users = set()
_capacity = BoundedSemaphore(3)


def student_user(user: User = Depends(get_current_user)):
    if getattr(user.role, "value", user.role) != "student":
        raise HTTPException(403, "The Q&A chatbot currently supports student accounts.")
    return user


@router.get("/status")
def chatbot_status(user: User = Depends(student_user)):
    return configuration_status(get_settings())


@router.get("/history", response_model=list[ChatbotTurnOut])
def chatbot_history(db: Session = Depends(get_db), user: User = Depends(student_user)):
    rows = db.query(ChatbotTurn).filter_by(user_id=user.id).order_by(ChatbotTurn.id.desc()).limit(50).all()
    return list(reversed(rows))


@router.post("/ask", response_model=ChatbotTurnOut)
def ask_chatbot(payload: ChatbotQuestion, db: Session = Depends(get_db), user: User = Depends(student_user)):
    state = configuration_status(get_settings())
    if not state["ready"]:
        raise HTTPException(503, state["message"])
    with _guard:
        if user.id in _active_users:
            raise HTTPException(429, "Please wait for your current answer before asking another question.")
        _active_users.add(user.id)
    acquired = _capacity.acquire(blocking=False)
    try:
        if not acquired:
            raise HTTPException(429, "The chatbot is busy. Please try again shortly.")
        records, sources = build_context(db, user)
        history = list(reversed(db.query(ChatbotTurn).filter_by(user_id=user.id).order_by(ChatbotTurn.id.desc()).limit(4).all()))
        answer = generate_answer(get_settings(), payload.question, records, history)
        turn = ChatbotTurn(user_id=user.id, question=payload.question, answer=answer, sources=sources, model=get_settings().chatbot_model)
        db.add(turn)
        db.commit()
        db.refresh(turn)
        return turn
    except Exception:
        db.rollback()
        raise
    finally:
        if acquired:
            _capacity.release()
        with _guard:
            _active_users.discard(user.id)
