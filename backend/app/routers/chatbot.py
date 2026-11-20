from threading import BoundedSemaphore, Lock

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.models.chatbot import ChatbotTurn
from app.models.user import User, UserRole
from app.routers.auth import get_current_user, get_saved_profile_full_name
from app.schemas.chatbot import ChatbotQuestion, ChatbotTurnOut
from app.services.chatbot import asks_for_account_name, build_context, configuration_status, generate_answer

router = APIRouter(prefix="/chatbot", tags=["Q&A Chatbot"])
ACCOUNT_RECORD_MODEL = "account-record"
# These bounds protect one backend worker; use a shared limiter for multi-worker deployment.
_guard = Lock()
_active_users = set()
_capacity = BoundedSemaphore(3)


def chatbot_user(user: User = Depends(get_current_user)):
    if user.role not in {UserRole.student, UserRole.collaborator}:
        raise HTTPException(403, "The Q&A chatbot is available to students and collaborators.")
    return user


@router.get("/status")
def chatbot_status(user: User = Depends(chatbot_user)):
    return configuration_status(get_settings())


@router.get("/history", response_model=list[ChatbotTurnOut])
def chatbot_history(db: Session = Depends(get_db), user: User = Depends(chatbot_user)):
    rows = db.query(ChatbotTurn).filter_by(user_id=user.id).order_by(ChatbotTurn.id.desc()).limit(50).all()
    return list(reversed(rows))


@router.post("/ask", response_model=ChatbotTurnOut)
def ask_chatbot(payload: ChatbotQuestion, db: Session = Depends(get_db), user: User = Depends(chatbot_user)):
    settings = get_settings()
    account_name_question = asks_for_account_name(payload.question)
    if not account_name_question:
        state = configuration_status(settings)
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
        if account_name_question:
            profile_name = (get_saved_profile_full_name(db, user) or "").strip()
            account_name = f"{user.first_name or ''} {user.last_name or ''}".strip()
            name = profile_name or account_name
            answer = f"Your saved name is {name}." if name else "I couldn't find a saved name for your account."
            profile_path = "/collaborator/profile" if user.role == UserRole.collaborator else "/student/profile"
            sources = [{"label": "My profile", "path": profile_path}]
            model = ACCOUNT_RECORD_MODEL
        else:
            history = (
                db.query(ChatbotTurn)
                .filter(ChatbotTurn.user_id == user.id, ChatbotTurn.model != ACCOUNT_RECORD_MODEL)
                .order_by(ChatbotTurn.id.desc()).limit(4).all()
            )
            history.reverse()
            records, sources = build_context(db, user, payload.question, history)
            answer = generate_answer(settings, payload.question, records, history)
            model = settings.chatbot_model
        turn = ChatbotTurn(user_id=user.id, question=payload.question, answer=answer, sources=sources, model=model)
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
