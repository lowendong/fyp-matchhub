from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field, field_serializer


class AnnouncementCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    audience: str = Field(..., min_length=1, max_length=100)
    message: str = Field(..., min_length=1, max_length=5000)


class AnnouncementUpdate(AnnouncementCreate):
    pass


class AnnouncementOut(BaseModel):
    id: int
    title: str
    audience: str
    message: str
    published_by_user_id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("created_at", "updated_at")
    def serialize_datetime(self, value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()
