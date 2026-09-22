from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field, field_serializer


class MessageUserOut(BaseModel):
    id: int
    full_name: str
    email: str
    role: str
    initials: str
    profile_picture_url: str | None = None


class ConversationCreate(BaseModel):
    participant_ids: list[int] = Field(..., min_length=1, max_length=49)
    title: str | None = Field(default=None, max_length=255)


class MessageCreate(BaseModel):
    body: str = Field(..., min_length=1, max_length=10000)


class MessageAttachmentOut(BaseModel):
    id: int
    original_filename: str
    content_type: str | None
    size_bytes: int

    model_config = ConfigDict(from_attributes=True)


class ChatMessageOut(BaseModel):
    id: int
    conversation_id: int
    sender: MessageUserOut
    body: str | None
    attachments: list[MessageAttachmentOut]
    created_at: datetime
    edited_at: datetime | None
    read_by_count: int
    participant_count: int

    @field_serializer("created_at", "edited_at")
    def serialize_datetime(self, value: datetime | None) -> str | None:
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()


class ConversationOut(BaseModel):
    id: int
    title: str
    is_group: bool
    participants: list[MessageUserOut]
    display_name: str
    display_role: str
    display_email: str
    display_initials: str
    display_profile_picture_url: str | None = None
    last_message: str
    last_message_at: datetime | None
    unread_count: int
    updated_at: datetime

    @field_serializer("last_message_at", "updated_at")
    def serialize_datetime(self, value: datetime | None) -> str | None:
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()


class UnreadCountOut(BaseModel):
    unread_count: int
