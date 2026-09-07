from datetime import date, datetime, timezone

from pydantic import BaseModel, ConfigDict, Field, field_serializer


class DeadlineEventCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    deadline_date: date | None = None


class DeadlineEventUpdate(DeadlineEventCreate):
    pass


class DeadlineEventOut(BaseModel):
    id: int
    title: str
    deadline_date: date | None
    created_by_user_id: int | None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("created_at", "updated_at")
    def serialize_datetime(self, value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()
