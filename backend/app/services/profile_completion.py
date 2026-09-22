import math
import re

from app.services.suitability_engine import (
    NO_PROJECT_EXPERIENCE,
    is_meaningful_item,
    split_items,
)


def missing_submission_profile_fields(profile) -> list[str]:
    """Return student profile fields required before either application pathway."""
    if profile is None:
        return [
            "full name", "matric number", "programme", "CGPA", "email",
            "tools proficiency", "technical skills", "completed courses",
            "previous projects, internship tasks, or research experience",
        ]

    missing = []
    for attribute, label in (
        ("full_name", "full name"),
        ("programme", "programme"),
    ):
        if not is_meaningful_item(getattr(profile, attribute, None)):
            missing.append(label)

    matric_number = str(getattr(profile, "matric_number", None) or "").strip()
    if not matric_number or matric_number.lower() in {"none", "n/a", "unknown", "-"}:
        missing.append("matric number")

    cgpa = getattr(profile, "cgpa", None)
    if cgpa is None or not math.isfinite(cgpa) or not 0 <= cgpa <= 4:
        missing.append("CGPA (0 to 4)")

    email = str(getattr(profile, "email", None) or "").strip()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        missing.append("valid email")

    for attribute, label in (
        ("tools_proficiency", "tools proficiency"),
        ("technical_skills", "technical skills"),
        ("completed_courses", "completed courses"),
    ):
        if not split_items(getattr(profile, attribute, None)):
            missing.append(label)

    experience = getattr(profile, "project_experience", None)
    if experience != NO_PROJECT_EXPERIENCE and not is_meaningful_item(experience):
        missing.append("previous projects, internship tasks, or research experience")

    return missing
