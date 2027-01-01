"""The FYP skill list: other names for a skill, and which tools show which skills."""
import csv
from functools import lru_cache
from pathlib import Path

DATA_FOLDER = Path(__file__).resolve().parents[1] / "data"

SAME_NAME = 100           # needs React, has ReactJS
SHOWS_THE_SKILL = 80      # needs UI/UX Design, has Figma
SIMILAR_TOOL = 60         # needs PyTorch, has TensorFlow
SKILL_WITHOUT_TOOL = 40   # needs Figma, has UI/UX Design
NOT_LINKED = 0            # needs PyTorch, has Photography


def _read_rows(filename: str) -> list[dict]:
    with open(DATA_FOLDER / filename, newline="", encoding="utf-8-sig", errors="replace") as file:
        # Rows that a reviewer marked "No" are not used.
        return [
            row for row in csv.DictReader(file)
            if (row["OK? (Yes/No)"] or "").strip().lower() != "no"
        ]


def _split(value: str) -> list[str]:
    return [part.strip() for part in (value or "").split(";") if part.strip()]


@lru_cache(maxsize=1)
def load_skill_list() -> tuple[dict, dict, frozenset]:
    from app.services.suitability_engine import clean_text

    names, links, tools = {}, {}, set()
    for row in _read_rows("skills.csv"):
        links[row["Skill"]] = _split(row["Also related to"])
        for name in [row["Skill"], *_split(row["Other names"])]:
            names[clean_text(name)] = row["Skill"]
    for row in _read_rows("tools.csv"):
        tools.add(row["Tool"])
        links[row["Tool"]] = _split(row["Skills it shows"])
        for name in [row["Tool"], *_split(row["Other names"])]:
            names[clean_text(name)] = row["Tool"]
    return names, links, frozenset(tools)


def skill_list_score(project_item: str, student_item: str) -> int | None:
    """Return marks from the list, or None when either name is not in it."""
    names, links, tools = load_skill_list()
    needed, owned = names.get(project_item), names.get(student_item)

    if needed is None or owned is None:
        return None
    if needed == owned:
        return SAME_NAME
    if needed in links[owned]:
        return SHOWS_THE_SKILL
    if needed in tools and owned in tools and links[needed][:1] == links[owned][:1]:
        return SIMILAR_TOOL
    if owned in links[needed]:
        return SKILL_WITHOUT_TOOL
    return NOT_LINKED
