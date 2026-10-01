from datetime import datetime
from pydantic import BaseModel


class StaffProfileUpdate(BaseModel):
    full_name: str | None = None
    staff_id: str | None = None
    email: str | None = None
    phone_number: str | None = None
    department: str | None = None
    office_location: str | None = None
    consultation_hours: str | None = None
    expertise_research_area: str | None = None


class LecturerProfileUpdate(StaffProfileUpdate):
    preferred_scope: str | None = None
    expected_fyp_level: str | None = None


class StaffProfileOut(BaseModel):
    id: int
    user_id: int

    full_name: str | None
    staff_id: str | None
    email: str | None
    phone_number: str | None
    department: str | None
    office_location: str | None
    consultation_hours: str | None
    expertise_research_area: str | None

    created_at: datetime | None
    updated_at: datetime | None

    model_config = {
        "from_attributes": True
    }


class LecturerProfileOut(StaffProfileOut):
    preferred_scope: str | None
    expected_fyp_level: str | None
