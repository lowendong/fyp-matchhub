from sqlalchemy import func

from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation


def department_to_field(department: str | None) -> str:
    value = str(department or "").lower()

    if "artificial" in value or "ai" in value:
        return "Artificial Intelligence"

    if "multimedia" in value:
        return "Multimedia"

    if "information" in value:
        return "Information System"

    if "network" in value or "computer system" in value or "system and technology" in value:
        return "Computer System & Network"

    return "Software Engineering"


def get_lecturer_profile_field(lecturer_profile: LecturerProfile | None) -> str:
    return department_to_field(lecturer_profile.department if lecturer_profile else None)


def title_quota(title: FypTitle) -> int:
    return max(1, min(6, int(title.quota or 1)))


def available_titles_in_field(db, field: str) -> dict[int, tuple[FypTitle, int]]:
    """Approved titles a student in this field can still apply for, with places left.

    The dashboard and the chatbot both recommend from this list, and ranking
    submission refuses anything outside it.
    """
    allocation_counts = (
        db.query(StudentProjectAllocation.fyp_title_id.label("title_id"), func.count().label("allocated"))
        .filter(StudentProjectAllocation.is_active.is_(True), StudentProjectAllocation.fyp_title_id.is_not(None))
        .group_by(StudentProjectAllocation.fyp_title_id)
        .subquery()
    )
    rows = (
        db.query(FypTitle, LecturerProfile, func.coalesce(allocation_counts.c.allocated, 0))
        .outerjoin(LecturerProfile, LecturerProfile.user_id == FypTitle.lecturer_user_id)
        .outerjoin(allocation_counts, allocation_counts.c.title_id == FypTitle.id)
        .filter(FypTitle.status == FypTitleStatus.approved)
        .order_by(FypTitle.id)
        .all()
    )
    available = {}
    for title, lecturer, allocated in rows:
        places = title_quota(title) - allocated
        if places > 0 and get_lecturer_profile_field(lecturer) == field:
            available[title.id] = (title, places)
    return available
