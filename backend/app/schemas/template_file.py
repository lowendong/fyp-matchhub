from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, field_serializer


class TemplateFileOut(BaseModel):
    id: int
    title: str
    original_filename: str
    content_type: str | None = None
    size_bytes: int
    visibility: str
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("uploaded_at")
    def serialize_uploaded_at(self, value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()
