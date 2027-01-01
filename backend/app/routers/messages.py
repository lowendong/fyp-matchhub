from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from starlette.concurrency import run_in_threadpool
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.message import ChatMessage, Conversation, ConversationParticipant, MessageAttachment, utc_now
from app.models.user import User
from app.services.upload_storage import discard_upload, store_upload, upload_response
from app.routers.auth import get_current_user
from app.schemas.message import (
    ChatMessageOut,
    ConversationCreate,
    ConversationOut,
    MessageAttachmentOut,
    MessageCreate,
    MessageUserOut,
    UnreadCountOut,
)


router = APIRouter(prefix="/messages", tags=["Messages"])

BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOAD_DIR = BACKEND_DIR / "uploads" / "message_attachments"
MAX_FILE_SIZE = 25 * 1024 * 1024
ALLOWED_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".ppt",
    ".pptx",
    ".xls",
    ".xlsx",
    ".csv",
    ".txt",
    ".zip",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
}


def role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def role_label(user: User) -> str:
    labels = {
        "student": "Student",
        "lecturer": "Lecturer",
        "coordinator": "FYP Coordinator",
        "collaborator": "Collaborator",
    }
    return labels.get(role_value(user), role_value(user).replace("_", " ").title())


def full_name(user: User) -> str:
    name = f"{user.first_name or ''} {user.last_name or ''}".strip()
    return name or user.email


def initials(user: User) -> str:
    parts = [part for part in full_name(user).split() if part]
    if len(parts) >= 2:
        return f"{parts[0][0]}{parts[-1][0]}".upper()
    return (parts[0][:2] if parts else user.email[:2]).upper()


def user_out(user: User) -> MessageUserOut:
    return MessageUserOut(
        id=user.id,
        full_name=full_name(user),
        email=user.email,
        role=role_label(user),
        initials=initials(user),
        profile_picture_url=user.profile_picture_url,
    )


def get_membership(db: Session, conversation_id: int, user_id: int) -> ConversationParticipant:
    membership = (
        db.query(ConversationParticipant)
        .filter(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
        .first()
    )
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this conversation.",
        )
    return membership


def get_conversation(db: Session, conversation_id: int) -> Conversation:
    conversation = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return conversation


def build_messages_out(db: Session, messages: list[ChatMessage]) -> list[ChatMessageOut]:
    """Build many messages with a fixed number of queries, however long the chat is."""
    if not messages:
        return []

    sender_ids = {message.sender_user_id for message in messages}
    senders = {user.id: user for user in db.query(User).filter(User.id.in_(sender_ids)).all()}

    attachments = {}
    for attachment in (
        db.query(MessageAttachment)
        .filter(MessageAttachment.message_id.in_([message.id for message in messages]))
        .order_by(MessageAttachment.id.asc())
        .all()
    ):
        attachments.setdefault(attachment.message_id, []).append(attachment)

    participants = {}
    for conversation_id, user_id, last_read_id in (
        db.query(
            ConversationParticipant.conversation_id,
            ConversationParticipant.user_id,
            ConversationParticipant.last_read_message_id,
        )
        .filter(ConversationParticipant.conversation_id.in_({message.conversation_id for message in messages}))
        .all()
    ):
        participants.setdefault(conversation_id, []).append((user_id, last_read_id))

    results = []
    for message in messages:
        members = participants.get(message.conversation_id, [])
        read_by_count = sum(
            1
            for user_id, last_read_id in members
            if user_id != message.sender_user_id and last_read_id is not None and last_read_id >= message.id
        )
        results.append(
            ChatMessageOut(
                id=message.id,
                conversation_id=message.conversation_id,
                sender=user_out(senders[message.sender_user_id]),
                body=message.body,
                attachments=[
                    MessageAttachmentOut.model_validate(item) for item in attachments.get(message.id, [])
                ],
                created_at=message.created_at,
                edited_at=message.edited_at,
                read_by_count=read_by_count,
                participant_count=len(members),
            )
        )
    return results


def build_message_out(db: Session, message: ChatMessage) -> ChatMessageOut:
    return build_messages_out(db, [message])[0]


def count_unread_messages(db: Session, user_id: int) -> dict[int, int]:
    """Return the number of unread messages in each of the user's conversations."""
    return dict(
        db.query(ChatMessage.conversation_id, func.count(ChatMessage.id))
        .join(
            ConversationParticipant,
            and_(
                ConversationParticipant.conversation_id == ChatMessage.conversation_id,
                ConversationParticipant.user_id == user_id,
            ),
        )
        .filter(
            ChatMessage.id > func.coalesce(ConversationParticipant.last_read_message_id, 0),
            ChatMessage.sender_user_id != user_id,
        )
        .group_by(ChatMessage.conversation_id)
        .tuples()
        .all()
    )


def build_conversations_out(
    db: Session, conversations: list[Conversation], current_user: User
) -> list[ConversationOut]:
    """Build many conversations with a fixed number of queries."""
    if not conversations:
        return []

    conversation_ids = [conversation.id for conversation in conversations]
    participants = {}
    for conversation_id, user in (
        db.query(ConversationParticipant.conversation_id, User)
        .join(User, ConversationParticipant.user_id == User.id)
        .filter(ConversationParticipant.conversation_id.in_(conversation_ids))
        .order_by(User.first_name.asc(), User.last_name.asc(), User.id.asc())
        .all()
    ):
        participants.setdefault(conversation_id, []).append(user)

    last_messages = {
        message.conversation_id: message
        for message in db.query(ChatMessage)
        .filter(
            ChatMessage.id.in_(
                db.query(func.max(ChatMessage.id))
                .filter(ChatMessage.conversation_id.in_(conversation_ids))
                .group_by(ChatMessage.conversation_id)
                .scalar_subquery()
            )
        )
        .all()
    }

    # The chat list shows the first file name when the last message has no text.
    file_only_ids = [message.id for message in last_messages.values() if not (message.body or "").strip()]
    first_attachments = {}
    if file_only_ids:
        for attachment in (
            db.query(MessageAttachment)
            .filter(MessageAttachment.message_id.in_(file_only_ids))
            .order_by(MessageAttachment.id.asc())
            .all()
        ):
            first_attachments.setdefault(attachment.message_id, attachment)

    unread_counts = count_unread_messages(db, current_user.id)
    return [
        build_conversation_summary(
            conversation,
            current_user,
            participants.get(conversation.id, []),
            last_messages.get(conversation.id),
            first_attachments,
            unread_counts.get(conversation.id, 0),
        )
        for conversation in conversations
    ]


def build_conversation_out(db: Session, conversation: Conversation, current_user: User) -> ConversationOut:
    get_membership(db, conversation.id, current_user.id)
    return build_conversations_out(db, [conversation], current_user)[0]


def build_conversation_summary(
    conversation: Conversation,
    current_user: User,
    participant_users: list[User],
    last_message: ChatMessage | None,
    first_attachments: dict[int, MessageAttachment],
    unread_count: int,
) -> ConversationOut:
    other_users = [user for user in participant_users if user.id != current_user.id]

    if conversation.is_group:
        display_name = conversation.title or ", ".join(full_name(user) for user in other_users[:3]) or "Group conversation"
        display_role = f"{len(participant_users)} participants"
        display_email = ""
        display_initials = "".join(part[0] for part in display_name.split()[:2]).upper() or "GC"
        display_profile_picture_url = None
    else:
        other_user = other_users[0] if other_users else current_user
        display_name = full_name(other_user)
        display_role = role_label(other_user)
        display_email = other_user.email
        display_initials = initials(other_user)
        display_profile_picture_url = other_user.profile_picture_url

    last_text = ""
    if last_message:
        last_text = (last_message.body or "").strip()
        if not last_text:
            attachment = first_attachments.get(last_message.id)
            last_text = f"Shared file: {attachment.original_filename}" if attachment else "New message"

    return ConversationOut(
        id=conversation.id,
        title=conversation.title or display_name,
        is_group=conversation.is_group,
        participants=[user_out(user) for user in participant_users],
        display_name=display_name,
        display_role=display_role,
        display_email=display_email,
        display_initials=display_initials,
        display_profile_picture_url=display_profile_picture_url,
        last_message=last_text,
        last_message_at=last_message.created_at if last_message else None,
        unread_count=unread_count,
        updated_at=conversation.updated_at,
    )


def find_existing_direct_conversation(db: Session, user_ids: set[int]) -> Conversation | None:
    candidate_ids = [
        row.conversation_id
        for row in db.query(ConversationParticipant)
        .filter(ConversationParticipant.user_id == min(user_ids))
        .all()
    ]
    for conversation_id in candidate_ids:
        conversation = (
            db.query(Conversation)
            .filter(Conversation.id == conversation_id, Conversation.is_group.is_(False))
            .first()
        )
        if not conversation:
            continue
        participant_ids = {
            row.user_id
            for row in db.query(ConversationParticipant)
            .filter(ConversationParticipant.conversation_id == conversation_id)
            .all()
        }
        if participant_ids == user_ids:
            return conversation
    return None


@router.get("/users", response_model=list[MessageUserOut])
def search_message_users(
    search: str = Query(default="", max_length=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(User).filter(User.id != current_user.id, User.is_active.is_(True))
    clean_search = search.strip()
    if clean_search:
        pattern = f"%{clean_search}%"
        query = query.filter(
            or_(
                User.first_name.ilike(pattern),
                User.last_name.ilike(pattern),
                User.email.ilike(pattern),
            )
        )
    return [user_out(user) for user in query.order_by(User.first_name.asc(), User.last_name.asc()).limit(50).all()]


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversations = (
        db.query(Conversation)
        .join(ConversationParticipant, ConversationParticipant.conversation_id == Conversation.id)
        .filter(ConversationParticipant.user_id == current_user.id)
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        .all()
    )
    return build_conversations_out(db, conversations, current_user)


@router.post("/conversations", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: ConversationCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    participant_ids = {participant_id for participant_id in payload.participant_ids if participant_id != current_user.id}
    if not participant_ids:
        raise HTTPException(status_code=400, detail="Please choose at least one other user.")

    users = (
        db.query(User)
        .filter(User.id.in_(participant_ids), User.is_active.is_(True))
        .all()
    )
    if len(users) != len(participant_ids):
        raise HTTPException(status_code=400, detail="One or more selected users are unavailable.")

    all_user_ids = participant_ids | {current_user.id}
    is_group = len(participant_ids) > 1
    if not is_group:
        existing = find_existing_direct_conversation(db, all_user_ids)
        if existing:
            return build_conversation_out(db, existing, current_user)

    clean_title = (payload.title or "").strip() or None
    conversation = Conversation(
        title=clean_title,
        is_group=is_group,
        created_by_user_id=current_user.id,
    )
    db.add(conversation)
    db.flush()
    db.add_all(
        [
            ConversationParticipant(conversation_id=conversation.id, user_id=user_id)
            for user_id in all_user_ids
        ]
    )
    db.commit()
    db.refresh(conversation)
    return build_conversation_out(db, conversation, current_user)


@router.get("/conversations/{conversation_id}/messages", response_model=list[ChatMessageOut])
def list_messages(
    conversation_id: int,
    after_id: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_conversation(db, conversation_id)
    membership = get_membership(db, conversation_id, current_user.id)
    query = db.query(ChatMessage).filter(ChatMessage.conversation_id == conversation_id)
    # Save the read position first: a commit makes already loaded rows reload one by one.
    newest_message = query.order_by(ChatMessage.id.desc()).first()
    if newest_message and (membership.last_read_message_id or 0) < newest_message.id:
        membership.last_read_message_id = newest_message.id
        db.commit()

    if after_id:
        messages = query.filter(ChatMessage.id > after_id).order_by(ChatMessage.id.asc()).limit(200).all()
    else:
        messages = list(reversed(query.order_by(ChatMessage.id.desc()).limit(200).all()))

    return build_messages_out(db, messages)


@router.post("/conversations/{conversation_id}/messages", response_model=ChatMessageOut, status_code=status.HTTP_201_CREATED)
def send_message(
    conversation_id: int,
    payload: MessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = get_conversation(db, conversation_id)
    membership = get_membership(db, conversation_id, current_user.id)
    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    message = ChatMessage(
        conversation_id=conversation.id,
        sender_user_id=current_user.id,
        body=body,
    )
    db.add(message)
    db.flush()
    membership.last_read_message_id = message.id
    conversation.updated_at = utc_now()
    db.commit()
    db.refresh(message)
    return build_message_out(db, message)


@router.post(
    "/conversations/{conversation_id}/attachments",
    response_model=ChatMessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_attachment(
    conversation_id: int,
    body: str = Form(default=""),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = get_conversation(db, conversation_id)
    membership = get_membership(db, conversation_id, current_user.id)
    if not file.filename:
        raise HTTPException(status_code=400, detail="Please choose a file.")

    original_filename = Path(file.filename).name
    extension = Path(original_filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(item.removeprefix(".").upper() for item in ALLOWED_EXTENSIONS))
        raise HTTPException(status_code=400, detail=f"Unsupported file format. Allowed formats: {allowed}.")

    file_bytes = await file.read(MAX_FILE_SIZE + 1)
    if not file_bytes:
        raise HTTPException(status_code=400, detail="The selected file is empty.")
    if len(file_bytes) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File size cannot exceed 25 MB.")

    stored_filename = f"{uuid4().hex}{extension}"
    file_path = await run_in_threadpool(
        store_upload, UPLOAD_DIR / stored_filename, "message_attachments", file_bytes, content_type=file.content_type,
    )

    try:
        message = ChatMessage(
            conversation_id=conversation.id,
            sender_user_id=current_user.id,
            body=body.strip() or None,
        )
        db.add(message)
        db.flush()
        db.add(
            MessageAttachment(
                message_id=message.id,
                original_filename=original_filename,
                stored_filename=stored_filename,
                file_path=file_path,
                content_type=file.content_type,
                size_bytes=len(file_bytes),
            )
        )
        membership.last_read_message_id = message.id
        conversation.updated_at = utc_now()
        db.commit()
    except Exception:
        db.rollback()
        await run_in_threadpool(discard_upload, file_path, "message_attachments", UPLOAD_DIR)
        raise

    db.refresh(message)
    return build_message_out(db, message)


def get_attachment_for_user(
    db: Session,
    attachment_id: int,
    current_user: User,
) -> MessageAttachment:
    attachment = db.query(MessageAttachment).filter(MessageAttachment.id == attachment_id).first()
    if not attachment:
        raise HTTPException(status_code=404, detail="Message attachment not found.")
    message = db.query(ChatMessage).filter(ChatMessage.id == attachment.message_id).first()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found.")
    get_membership(db, message.conversation_id, current_user.id)
    return attachment


def attachment_response(attachment: MessageAttachment, disposition: str):
    return upload_response(
        attachment.file_path, "message_attachments",
        media_type=attachment.content_type or "application/octet-stream",
        filename=attachment.original_filename,
        disposition=disposition,
        missing_detail="The shared file no longer exists on the server.",
    )


@router.get("/attachments/{attachment_id}/view")
def view_attachment(
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attachment_response(get_attachment_for_user(db, attachment_id, current_user), "inline")


@router.get("/attachments/{attachment_id}/download")
def download_attachment(
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attachment_response(get_attachment_for_user(db, attachment_id, current_user), "attachment")


@router.get("/unread-count", response_model=UnreadCountOut)
def get_unread_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    unread_count = sum(count_unread_messages(db, current_user.id).values())
    return UnreadCountOut(unread_count=unread_count)
