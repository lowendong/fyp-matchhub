from app.models.fyp_title import FypTitle
from app.models.lecturer_profile import LecturerProfile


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
