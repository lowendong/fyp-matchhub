import hashlib
import math
import random
from collections import defaultdict
from copy import deepcopy
from types import SimpleNamespace
from typing import Any

from sqlalchemy import text
from app.services.deadline_policy import current_application_rounds
from app.services.result_cache import ResultCache, input_key

from app.services.suitability_engine import (
    calculate_suitability,
    split_items as semantic_split_items,
)


RANKING_SLOT_COUNT = 5

# Both calculations always give the same answer for the same input, so an answer
# is reused until a student profile, title, choice or quota changes.
SUITABILITY_CACHE = ResultCache(max_items=1000)
GA_CACHE = ResultCache(max_items=50)

STUDENT_INPUT_FIELDS = (
    "programme",
    "cgpa",
    "technical_skills",
    "tools_proficiency",
    "completed_courses",
    "project_experience",
    "ai_summary",
)
PROJECT_INPUT_FIELDS = (
    "id",
    "title",
    "description",
    "required_skills",
    "preferred_skills",
    "tools",
    "prerequisite_courses",
    "expected_outcome",
)

CRITERIA = (
    "required_skill_match_score",
    "preferred_skill_match_score",
    "tool_match_score",
    "course_match_score",
    "project_experience_score",
    "cgpa_score",
)

CRITERION_LABELS = {
    "required_skill_match_score": "Required skills",
    "preferred_skill_match_score": "Preferred skills",
    "tool_match_score": "Tools",
    "course_match_score": "Courses",
    "project_experience_score": "Project experience relevance",
    "cgpa_score": "CGPA",
    "choice_score": "Student choice",
}


def clamp_score(value: Any) -> int:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0

    if not math.isfinite(number):
        return 0

    return max(0, min(100, round(number)))


def safe_float(value: Any, default: float | None = 0) -> float | None:
    try:
        if value is None:
            return default
        number = float(value)
    except (TypeError, ValueError):
        return default

    if not math.isfinite(number):
        return default

    return number


def safe_int(value: Any, default: int = 0) -> int:
    number = safe_float(value, None)
    if number is None:
        return default
    return int(number)


def score_average(*values: Any) -> int | None:
    valid_scores = [
        clamp_score(value)
        for value in values
        if value is not None
    ]

    if not valid_scores:
        return None

    return clamp_score(sum(valid_scores) / len(valid_scores))


def calculate_skill_score(
    required_skill_score: int | None,
    preferred_skill_score: int | None,
    required_skill_count: int,
    preferred_skill_count: int,
) -> int | None:
    if required_skill_score is None and preferred_skill_score is None:
        return None

    if required_skill_score is None:
        return clamp_score(preferred_skill_score)

    if preferred_skill_score is None:
        return clamp_score(required_skill_score)

    total_skill_count = required_skill_count + preferred_skill_count

    if total_skill_count <= 0:
        return score_average(required_skill_score, preferred_skill_score)

    if required_skill_count <= 0:
        return clamp_score(preferred_skill_score)

    required_weight = required_skill_count / total_skill_count
    preferred_weight = preferred_skill_count / total_skill_count

    if preferred_weight > required_weight:
        preferred_weight = required_weight

    required_weight = 1 - preferred_weight

    return clamp_score(
        (clamp_score(required_skill_score) * required_weight)
        + (clamp_score(preferred_skill_score) * preferred_weight)
    )


def count_meaningful_items(value: Any) -> int:
    return len(semantic_split_items(value))


def cgpa_to_score(cgpa: Any) -> int | None:
    cgpa_value = safe_float(cgpa, None)

    if cgpa_value is None:
        return None

    return clamp_score((cgpa_value / 4.0) * 100)


def choice_to_score(rank_position: Any, max_rank_position: int) -> int:
    rank = safe_int(rank_position, 0)

    if rank <= 0:
        return 0

    if max_rank_position <= 1:
        return 100

    bounded_rank = min(max(rank, 1), max_rank_position)

    return clamp_score(
        ((max_rank_position - bounded_rank) / (max_rank_position - 1)) * 100
    )


def percentage_from_result(result: dict, key: str) -> int | None:
    match_result = result.get(key) or {}

    if match_result.get("total_count", 0) <= 0:
        return None

    return clamp_score(match_result.get("percentage", 0))


def build_name(first_name: Any, last_name: Any, fallback: str = "") -> str:
    name = f"{first_name or ''} {last_name or ''}".strip()
    return name or fallback


def build_student_display_name(row: dict) -> str:
    profile_name = str(row.get("student_full_name") or "").strip()

    if profile_name:
        return profile_name

    return build_name(
        row.get("student_first_name"),
        row.get("student_last_name"),
        fallback=row.get("student_email") or "Unknown Student",
    )


def fetch_allocation_data(db, lecturer_user_id: int | None = None) -> list[dict]:
    sql = """
        SELECT
            r.student_id,
            r.fyp_title_id,
            r.rank_position,
            r.application_round,

            u.first_name AS student_first_name,
            u.last_name AS student_last_name,
            u.email AS student_email,

            ft.title AS project_title,
            ft.quota - (SELECT COUNT(*) FROM student_project_allocations a
                        WHERE a.fyp_title_id = ft.id AND a.is_active = 1) AS quota,
            ft.lecturer_user_id,

            lu.first_name AS lecturer_first_name,
            lu.last_name AS lecturer_last_name,

            sp.programme,
            sp.full_name AS student_full_name,
            sp.cgpa,
            sp.technical_skills,
            sp.tools_proficiency,
            sp.completed_courses,
            sp.project_experience,
            sp.ai_summary,

            ft.description,
            ft.required_skills,
            ft.preferred_skills,
            ft.tools,
            ft.prerequisite_courses,
            ft.expected_outcome

        FROM student_fyp_rankings r
        JOIN users u ON u.id = r.student_id
        JOIN fyp_titles ft ON ft.id = r.fyp_title_id
        LEFT JOIN users lu ON lu.id = ft.lecturer_user_id
        LEFT JOIN student_profiles sp ON sp.user_id = u.id

        WHERE ft.status = 'approved'
          AND r.review_status = 'Pending'
          AND NOT EXISTS (SELECT 1 FROM student_project_allocations a
                          WHERE a.student_user_id = r.student_id AND a.is_active = 1)
          AND NOT EXISTS (SELECT 1 FROM student_own_proposals p
                          WHERE p.student_id = r.student_id AND p.status = 'Approved')
          AND NOT EXISTS (SELECT 1 FROM student_fyp_rankings approved
                          WHERE approved.student_id = r.student_id AND approved.review_status = 'Approved')
    """

    params = {}

    if lecturer_user_id is not None:
        sql += " AND ft.lecturer_user_id = :lecturer_user_id"
        params["lecturer_user_id"] = lecturer_user_id

    sql += " ORDER BY r.fyp_title_id, r.rank_position, r.student_id"

    rows = db.execute(text(sql), params).mappings().all()
    normalized_rows = []
    active_rounds = current_application_rounds(db, {row["student_id"] for row in rows})

    for row in rows:
        data = dict(row)
        if data["application_round"] != active_rounds[data["student_id"]] or int(data["quota"] or 0) <= 0:
            continue
        data["student_name"] = build_student_display_name(data)
        data["lecturer_name"] = build_name(
            data.get("lecturer_first_name"),
            data.get("lecturer_last_name"),
            fallback="Unknown Lecturer",
        )
        normalized_rows.append(data)

    return normalized_rows


def fallback_suitability(student_profile, project, reason: str) -> dict:
    student_items = semantic_split_items(student_profile.technical_skills)
    student_items += semantic_split_items(student_profile.tools_proficiency)
    student_items += semantic_split_items(student_profile.completed_courses)
    student_items += semantic_split_items(student_profile.programme)

    project_items = semantic_split_items(project.required_skills)
    project_items += semantic_split_items(project.preferred_skills)
    project_items += semantic_split_items(project.tools)
    project_items += semantic_split_items(project.prerequisite_courses)

    if not project_items:
        score = 0
    else:
        student_text = " ".join(student_items)
        matched_count = 0

        for project_item in project_items:
            if any(project_item in item or item in project_item for item in student_items):
                matched_count += 1

        if matched_count == 0 and student_text:
            matched_count = sum(1 for item in project_items if item in student_text)

        score = clamp_score((matched_count / len(project_items)) * 100)

    empty_match = {
        "percentage": 0,
        "matched": [],
        "missing": [],
        "matched_count": 0,
        "total_count": 0,
        "matches": [],
    }

    return {
        "project_id": project.id,
        "project_title": project.title,
        "semantic_score": score,
        "item_level_score": score,
        "required_skill_match": empty_match,
        "preferred_skill_match": empty_match,
        "tool_match": empty_match,
        "course_match": empty_match,
        "suitability_score": score,
        "explanation": [
            "Semantic model was unavailable, so a lexical fallback score was used.",
            f"Fallback reason: {reason}",
        ],
    }


def calculate_pair_suitability(student_profile, project) -> dict:
    key = input_key(
        [getattr(student_profile, field, None) for field in STUDENT_INPUT_FIELDS],
        [getattr(project, field, None) for field in PROJECT_INPUT_FIELDS],
    )
    saved = SUITABILITY_CACHE.get(key)
    if saved is not None:
        return deepcopy(saved)

    try:
        result = calculate_suitability(student_profile, project)
        SUITABILITY_CACHE.set(key, deepcopy(result))
        return result
    except Exception as exc:
        # A fallback score is not saved, so the next request tries the model again.
        return fallback_suitability(student_profile, project, str(exc))


def build_pair_scores(rows: list[dict]) -> dict[tuple[int, int], dict]:
    pair_scores = {}
    observed_rank = max(
        [safe_int(row.get("rank_position"), 0) for row in rows] + [RANKING_SLOT_COUNT]
    )
    max_rank_position = max(RANKING_SLOT_COUNT, observed_rank)

    for row in rows:
        student_profile = SimpleNamespace(
            programme=row.get("programme"),
            cgpa=row.get("cgpa"),
            technical_skills=row.get("technical_skills"),
            tools_proficiency=row.get("tools_proficiency"),
            completed_courses=row.get("completed_courses"),
            project_experience=row.get("project_experience"),
            ai_summary=row.get("ai_summary"),
        )

        project = SimpleNamespace(
            id=row.get("fyp_title_id"),
            title=row.get("project_title"),
            description=row.get("description"),
            required_skills=row.get("required_skills"),
            preferred_skills=row.get("preferred_skills"),
            tools=row.get("tools"),
            prerequisite_courses=row.get("prerequisite_courses"),
            expected_outcome=row.get("expected_outcome"),
        )

        suitability_result = calculate_pair_suitability(student_profile, project)

        required_skill_score = percentage_from_result(
            suitability_result,
            "required_skill_match",
        )
        preferred_skill_score = percentage_from_result(
            suitability_result,
            "preferred_skill_match",
        )
        tool_score = percentage_from_result(suitability_result, "tool_match")
        course_score = percentage_from_result(suitability_result, "course_match")
        required_skill_count = count_meaningful_items(row.get("required_skills"))
        preferred_skill_count = count_meaningful_items(row.get("preferred_skills"))

        requirement_counts = {
            "skills": required_skill_count + preferred_skill_count,
            "tools": count_meaningful_items(row.get("tools")),
            "courses": count_meaningful_items(row.get("prerequisite_courses")),
        }

        skill_score = calculate_skill_score(
            required_skill_score,
            preferred_skill_score,
            required_skill_count,
            preferred_skill_count,
        )
        cgpa_score = cgpa_to_score(row.get("cgpa"))
        choice_score = choice_to_score(row.get("rank_position"), max_rank_position)
        project_experience_score = suitability_result.get("semantic_score")
        if project_experience_score is not None:
            project_experience_score = clamp_score(project_experience_score)

        criteria = {
            "required_skill_match_score": required_skill_score,
            "preferred_skill_match_score": preferred_skill_score,
            "tool_match_score": tool_score,
            "course_match_score": course_score,
            "project_experience_score": project_experience_score,
            "cgpa_score": cgpa_score,
            "choice_score": choice_score,
        }

        suitability_score = clamp_score(
            suitability_result.get("suitability_score", 0)
        )

        pair_scores[(row["student_id"], row["fyp_title_id"])] = {
            "student_id": row["student_id"],
            "fyp_title_id": row["fyp_title_id"],
            "rank_position": row["rank_position"],
            "criteria": criteria,
            "requirement_counts": requirement_counts,
            "suitability_score": suitability_score,
            "required_skill_match_score": required_skill_score,
            "preferred_skill_match_score": preferred_skill_score,
            "skill_match_score": skill_score,
            "tool_match_score": tool_score,
            "course_match_score": course_score,
            "project_experience_score": project_experience_score,
            "cgpa_score": cgpa_score,
            "choice_score": choice_score,
            "allocation_score": 0,
            "selection_score": 0,
            "choice_margin": 0,
            "score_components": [],
            "dynamic_weights": {},
            "title_applicant_rank": None,
            "title_applicant_count": 0,
            "explanation": suitability_result.get("explanation", []),
        }

    add_title_specific_allocation_scores(pair_scores)

    return pair_scores


def calculate_dynamic_weights(group_pairs: list[dict]) -> dict[str, float]:
    active_criteria = [
        criterion
        for criterion in CRITERIA
        if any(pair["criteria"].get(criterion) is not None for pair in group_pairs)
    ]

    if not active_criteria:
        return {}

    if len(group_pairs) < 2:
        equal_weight = 1 / len(active_criteria)
        return {
            criterion: equal_weight
            for criterion in active_criteria
        }

    entropy_deviations = {}
    entropy_factor = 1 / math.log(len(group_pairs))

    for criterion in active_criteria:
        values = [
            max(0, float(pair["criteria"].get(criterion) or 0))
            for pair in group_pairs
        ]
        column_total = sum(values)

        if column_total <= 0:
            entropy_deviations[criterion] = 0
            continue

        entropy = 0

        for value in values:
            probability = value / column_total

            if probability > 0:
                entropy += probability * math.log(probability)

        entropy = -entropy_factor * entropy
        entropy_deviations[criterion] = max(0, 1 - entropy)

    total_deviation = sum(entropy_deviations.values())

    if total_deviation <= 0:
        equal_weight = 1 / len(active_criteria)
        return {
            criterion: equal_weight
            for criterion in active_criteria
        }

    return {
        criterion: deviation / total_deviation
        for criterion, deviation in entropy_deviations.items()
        if deviation > 0
    }


def add_title_specific_allocation_scores(pair_scores: dict[tuple[int, int], dict]) -> None:
    title_groups = defaultdict(list)

    for key, pair in pair_scores.items():
        title_groups[pair["fyp_title_id"]].append(key)

    for applicant_keys in title_groups.values():
        group_pairs = [pair_scores[key] for key in applicant_keys]
        dynamic_weights = calculate_dynamic_weights(group_pairs)

        for key in applicant_keys:
            pair = pair_scores[key]
            weighted_total = 0
            used_weight = 0
            components = []

            for criterion in CRITERIA:
                weight = dynamic_weights.get(criterion, 0)
                raw_value = pair["criteria"].get(criterion)
                raw_score = (
                    clamp_score(raw_value)
                    if raw_value is not None
                    else None
                )

                if raw_score is not None and weight > 0:
                    weighted_total += raw_score * weight
                    used_weight += weight

                components.append({
                    "key": criterion,
                    "label": CRITERION_LABELS[criterion],
                    "raw_score": raw_score,
                    # Retained for compatibility with existing API consumers.
                    # EWM now uses the raw criterion score directly.
                    "comparison_score": raw_score,
                    "weight": clamp_score(weight * 100),
                })

            pair["allocation_score"] = clamp_score(
                weighted_total / used_weight
                if used_weight
                else pair.get("suitability_score", 0)
            )
            pair["score_components"] = components
            pair["dynamic_weights"] = {
                CRITERION_LABELS[criterion]: clamp_score(
                    dynamic_weights.get(criterion, 0) * 100
                )
                for criterion in CRITERIA
            }

        component_uncertainties = []

        for key in applicant_keys:
            pair = pair_scores[key]
            components = pair.get("score_components", [])
            scored_components = [
                component
                for component in components
                if component.get("raw_score") is not None
                and component.get("weight", 0) > 0
            ]
            total_weight = sum(
                component.get("weight", 0)
                for component in scored_components
            )

            if total_weight <= 0:
                continue

            variance = sum(
                (component.get("weight", 0) / total_weight)
                * ((component.get("raw_score", 0) - pair["allocation_score"]) ** 2)
                for component in scored_components
            )
            component_uncertainties.append(math.sqrt(variance))

        choice_margin = (
            sum(component_uncertainties) / len(component_uncertainties)
            if component_uncertainties
            else 0
        )
        choice_scores = [
            pair_scores[key].get("choice_score", 0) or 0
            for key in applicant_keys
        ]
        average_choice_score = (
            sum(choice_scores) / len(choice_scores)
            if choice_scores
            else 0
        )

        for key in applicant_keys:
            pair = pair_scores[key]
            centered_choice = (
                ((pair.get("choice_score", 0) or 0) - average_choice_score)
                / 100
            )
            pair["choice_margin"] = round(choice_margin, 2)
            pair["selection_score"] = clamp_score(
                pair["allocation_score"] + (centered_choice * choice_margin)
            )

        ranked_keys = sorted(
            applicant_keys,
            key=lambda key: (
                pair_scores[key]["allocation_score"],
                pair_scores[key].get("suitability_score") or 0,
                pair_scores[key].get("choice_score") or 0,
            ),
            reverse=True,
        )

        for index, key in enumerate(ranked_keys, start=1):
            pair_scores[key]["title_applicant_rank"] = index
            pair_scores[key]["title_applicant_count"] = len(ranked_keys)


def prepare_ga_input(rows: list[dict]) -> tuple[list[dict], dict[int, dict]]:
    students = {}
    projects = {}

    for row in rows:
        student_id = row["student_id"]
        title_id = row["fyp_title_id"]

        if student_id not in students:
            students[student_id] = {
                "student_id": student_id,
                "student_name": row.get("student_name") or "Unknown Student",
                "student_email": row.get("student_email"),
                "application_round": row.get("application_round", 1),
                "choices": [],
            }

        students[student_id]["choices"].append({
            "fyp_title_id": title_id,
            "rank_position": row["rank_position"],
        })

        if title_id not in projects:
            projects[title_id] = {
                "fyp_title_id": title_id,
                "project_title": row["project_title"],
                "quota": max(1, min(6, safe_int(row.get("quota"), 1))),
                "lecturer_user_id": row["lecturer_user_id"],
                "lecturer_name": row.get("lecturer_name") or "Unknown Lecturer",
            }

    for student in students.values():
        student["choices"].sort(key=lambda choice: safe_int(choice["rank_position"], 999))

    return list(students.values()), projects


def stable_seed(students: list[dict], projects: dict[int, dict], pair_scores: dict) -> int:
    seed_parts = []

    for student in sorted(students, key=lambda item: item["student_id"]):
        for choice in student["choices"]:
            title_id = choice["fyp_title_id"]
            score = pair_scores.get(
                (student["student_id"], title_id),
                {},
            ).get("allocation_score", 0)
            seed_parts.append(
                f"{student['student_id']}:{title_id}:{choice['rank_position']}:{score}"
            )

    for title_id in sorted(projects):
        seed_parts.append(f"title:{title_id}:quota:{projects[title_id]['quota']}")

    digest = hashlib.sha256("|".join(seed_parts).encode("utf-8")).hexdigest()
    return int(digest[:16], 16)


def weighted_choice(options: list[Any], weights: list[float], rng: random.Random) -> Any:
    total_weight = sum(max(0, weight) for weight in weights)

    if total_weight <= 0:
        return rng.choice(options)

    target = rng.uniform(0, total_weight)
    running_total = 0

    for option, weight in zip(options, weights):
        running_total += max(0, weight)

        if running_total >= target:
            return option

    return options[-1]


def create_random_individual(
    students: list[dict],
    pair_scores: dict,
    rng: random.Random,
) -> list[int | None]:
    individual = []

    for student in students:
        options = [choice["fyp_title_id"] for choice in student["choices"]]
        weights = [
            max(
                1,
                pair_scores.get(
                    (student["student_id"], title_id),
                    {},
                ).get("selection_score", 0),
            )
            for title_id in options
        ]

        best_score = max(weights) if weights else 0
        options.append(None)
        weights.append(max(1, 100 - best_score))

        individual.append(weighted_choice(options, weights, rng))

    return individual


def repair_individual(
    individual: list[int | None],
    students: list[dict],
    projects: dict[int, dict],
    pair_scores: dict,
) -> list[int | None]:
    repaired = individual[:]
    title_to_student_indexes = defaultdict(list)

    for index, title_id in enumerate(repaired):
        student_id = students[index]["student_id"]

        if title_id is None:
            continue

        if title_id not in projects or (student_id, title_id) not in pair_scores:
            repaired[index] = None
            continue

        title_to_student_indexes[title_id].append(index)

    for title_id, student_indexes in title_to_student_indexes.items():
        quota = projects[title_id]["quota"]

        if len(student_indexes) <= quota:
            continue

        sorted_indexes = sorted(
            student_indexes,
            key=lambda student_index: (
                pair_scores.get(
                    (students[student_index]["student_id"], title_id),
                    {},
                ).get("selection_score", 0),
                pair_scores.get(
                    (students[student_index]["student_id"], title_id),
                    {},
                ).get("allocation_score", 0),
            ),
        )

        for student_index in sorted_indexes[:len(student_indexes) - quota]:
            repaired[student_index] = None

    usage = defaultdict(int)

    for title_id in repaired:
        if title_id is not None:
            usage[title_id] += 1

    for index, title_id in enumerate(repaired):
        if title_id is not None:
            continue

        student = students[index]
        choices_by_score = sorted(
            student["choices"],
            key=lambda choice: pair_scores.get(
                (student["student_id"], choice["fyp_title_id"]),
                {},
            ).get("selection_score", 0),
            reverse=True,
        )

        for choice in choices_by_score:
            candidate_title_id = choice["fyp_title_id"]

            if usage[candidate_title_id] >= projects[candidate_title_id]["quota"]:
                continue

            repaired[index] = candidate_title_id
            usage[candidate_title_id] += 1
            break

    return repaired


def crossover(
    parent_a: list[int | None],
    parent_b: list[int | None],
    rng: random.Random,
) -> list[int | None]:
    return [
        gene_a if rng.random() < 0.5 else gene_b
        for gene_a, gene_b in zip(parent_a, parent_b)
    ]


def mutate(
    individual: list[int | None],
    students: list[dict],
    pair_scores: dict,
    rng: random.Random,
    mutation_rate: float,
) -> list[int | None]:
    mutated = individual[:]

    for index, student in enumerate(students):
        if rng.random() >= mutation_rate:
            continue

        options = [choice["fyp_title_id"] for choice in student["choices"]]
        weights = [
            max(
                1,
                pair_scores.get(
                    (student["student_id"], title_id),
                    {},
                ).get("selection_score", 0),
            )
            for title_id in options
        ]

        best_score = max(weights) if weights else 0
        options.append(None)
        weights.append(max(1, 100 - best_score))

        mutated[index] = weighted_choice(options, weights, rng)

    return mutated


def calculate_fitness(
    individual: list[int | None],
    students: list[dict],
    projects: dict[int, dict],
    pair_scores: dict,
) -> tuple[int, float, float, float]:
    repaired = repair_individual(individual, students, projects, pair_scores)

    matched_count = 0
    total_selection_score = 0.0
    total_allocation_score = 0.0
    total_choice_score = 0.0

    for index, title_id in enumerate(repaired):
        if title_id is None:
            continue

        student = students[index]
        pair = pair_scores.get((student["student_id"], title_id))

        if not pair:
            continue

        matched_count += 1
        total_selection_score += pair.get("selection_score", 0)
        total_allocation_score += pair.get("allocation_score", 0)
        total_choice_score += pair.get("choice_score", 0) or 0

    return (
        matched_count,
        total_selection_score,
        total_allocation_score,
        total_choice_score,
    )


def infer_ga_parameters(students: list[dict], projects: dict[int, dict]) -> dict:
    problem_size = max(1, len(students) * max(1, len(projects)))
    average_choices = (
        sum(len(student["choices"]) for student in students) / max(len(students), 1)
    )

    population_size = min(220, max(40, problem_size * 3))
    generations = min(180, max(60, problem_size * 2))
    runs = min(20, max(6, len(projects) + math.ceil(len(students) / 4)))
    survivor_count = max(2, population_size // 5)
    mutation_rate = min(0.35, max(0.03, 1 / max(average_choices * 2, 1)))

    return {
        "population_size": population_size,
        "generations": generations,
        "runs": runs,
        "survivor_count": survivor_count,
        "mutation_rate": mutation_rate,
    }


def run_genetic_algorithm_with_confidence(
    students: list[dict],
    projects: dict[int, dict],
    pair_scores: dict,
) -> tuple[list[int | None], dict, dict, dict]:
    if not students:
        return [], {}, {}, infer_ga_parameters(students, projects)

    parameters = infer_ga_parameters(students, projects)
    rng = random.Random(stable_seed(students, projects, pair_scores))

    selection_counts = defaultdict(int)
    total_votes = defaultdict(int)
    best_individual = None
    best_fitness = (-1, -1.0, -1.0, -1.0)

    for _ in range(parameters["runs"]):
        population = [
            create_random_individual(students, pair_scores, rng)
            for _ in range(parameters["population_size"])
        ]

        for _ in range(parameters["generations"]):
            scored_population = []

            for individual in population:
                repaired = repair_individual(individual, students, projects, pair_scores)
                fitness = calculate_fitness(repaired, students, projects, pair_scores)
                scored_population.append((fitness, repaired))

                if fitness > best_fitness:
                    best_fitness = fitness
                    best_individual = repaired

            scored_population.sort(key=lambda item: item[0], reverse=True)
            survivors = [
                item[1]
                for item in scored_population[:parameters["survivor_count"]]
            ]

            for survivor in survivors:
                for index, title_id in enumerate(survivor):
                    student_id = students[index]["student_id"]
                    total_votes[student_id] += 1

                    if title_id is not None:
                        selection_counts[(student_id, title_id)] += 1

            next_population = survivors[:]

            while len(next_population) < parameters["population_size"]:
                parent_a = rng.choice(survivors)
                parent_b = rng.choice(survivors)
                child = crossover(parent_a, parent_b, rng)
                child = mutate(
                    child,
                    students,
                    pair_scores,
                    rng,
                    parameters["mutation_rate"],
                )
                next_population.append(child)

            population = next_population

    if best_individual is None:
        best_individual = create_random_individual(students, pair_scores, rng)

    return (
        repair_individual(best_individual, students, projects, pair_scores),
        selection_counts,
        total_votes,
        parameters,
    )


def run_or_reuse_genetic_algorithm(
    students: list[dict],
    projects: dict[int, dict],
    pair_scores: dict,
) -> tuple[list[int | None], dict, dict, dict]:
    """Run the GA only when something it reads has changed since the last run."""
    key = input_key(
        [
            (
                student["student_id"],
                [(choice["fyp_title_id"], choice["rank_position"]) for choice in student["choices"]],
            )
            for student in students
        ],
        [(title_id, project["quota"]) for title_id, project in projects.items()],
        [
            (pair_key, pair.get("selection_score"), pair.get("allocation_score"), pair.get("choice_score"))
            for pair_key, pair in pair_scores.items()
        ],
    )
    result = GA_CACHE.get(key)

    if result is None:
        result = run_genetic_algorithm_with_confidence(
            students=students,
            projects=projects,
            pair_scores=pair_scores,
        )
        GA_CACHE.set(key, deepcopy(result))
        return result

    return deepcopy(result)


def selection_confidence(
    student_id: int,
    title_id: int,
    selection_counts: dict,
    total_votes: dict,
) -> int:
    return clamp_score(
        (
            selection_counts.get((student_id, title_id), 0)
            / max(total_votes.get(student_id, 1), 1)
        )
        * 100
    )


def build_explanation(pair: dict, confidence: int) -> list[str]:
    applicant_rank = pair.get("title_applicant_rank")
    applicant_count = pair.get("title_applicant_count")
    explanation = []

    if applicant_rank and applicant_count:
        explanation.append(
            f"Ranked {applicant_rank} of {applicant_count} applicants for this title after comparing skills, tools, courses, CGPA, and choice."
        )

    explanation.append(
        f"GA selection confidence for this student-title pairing is {confidence}% across strong candidate solutions."
    )

    if pair.get("choice_margin", 0) > 0:
        explanation.append(
            f"Student choice is used only through a data-derived near-tie margin of {pair['choice_margin']} points; it is not part of the EWM allocation score."
        )

    explanation.extend(pair.get("explanation", [])[:6])

    return explanation


def build_candidate_record(
    student: dict,
    choice: dict,
    projects: dict[int, dict],
    pair_scores: dict,
    selection_counts: dict,
    total_votes: dict,
) -> dict:
    student_id = student["student_id"]
    title_id = choice["fyp_title_id"]
    pair = pair_scores.get((student_id, title_id), {})
    confidence = selection_confidence(
        student_id,
        title_id,
        selection_counts,
        total_votes,
    )

    applicant_rank = pair.get("title_applicant_rank")
    applicant_count = pair.get("title_applicant_count", 0)

    return {
        "student_id": student_id,
        "student_name": student["student_name"],
        "student_email": student["student_email"],
        "application_round": student.get("application_round", 1),

        "fyp_title_id": title_id,
        "project_title": projects[title_id]["project_title"],
        "lecturer_user_id": projects[title_id]["lecturer_user_id"],
        "lecturer_name": projects[title_id]["lecturer_name"],

        "rank_position": choice["rank_position"],
        "title_applicant_rank": applicant_rank,
        "title_applicant_count": applicant_count,

        "suitability_score": pair.get("suitability_score", 0),
        "allocation_score": pair.get("allocation_score", 0),
        "selection_score": pair.get("selection_score", pair.get("allocation_score", 0)),
        "choice_margin": pair.get("choice_margin", 0),
        "ga_selection_confidence": confidence,

        "skill_match_score": pair.get("skill_match_score"),
        "required_skill_match_score": pair.get("required_skill_match_score"),
        "preferred_skill_match_score": pair.get("preferred_skill_match_score"),
        "tool_match_score": pair.get("tool_match_score"),
        "course_match_score": pair.get("course_match_score"),
        "project_experience_score": pair.get("project_experience_score"),
        "cgpa_score": pair.get("cgpa_score"),
        "choice_score": pair.get("choice_score"),

        "score_components": pair.get("score_components", []),
        "dynamic_weights": pair.get("dynamic_weights", {}),
        "comparison_summary": (
            f"Rank {applicant_rank} of {applicant_count} applicants for this title"
            if applicant_rank and applicant_count
            else "No same-title comparison available"
        ),
        "explanation": build_explanation(pair, confidence),
    }


def build_allocation_result(
    best_individual: list[int | None],
    students: list[dict],
    projects: dict[int, dict],
    pair_scores: dict,
    selection_counts: dict,
    total_votes: dict,
) -> dict:
    allocations = []
    candidate_scores = []
    unmatched_students = []

    for student in students:
        for choice in student["choices"]:
            candidate_scores.append(
                build_candidate_record(
                    student,
                    choice,
                    projects,
                    pair_scores,
                    selection_counts,
                    total_votes,
                )
            )

    for index, title_id in enumerate(best_individual):
        student = students[index]
        student_id = student["student_id"]

        if title_id is None:
            unmatched_students.append({
                "student_id": student_id,
                "student_name": student["student_name"],
                "student_email": student["student_email"],
                "reason": "No project choice had available quota in the strongest GA solution.",
            })
            continue

        selected_choice = next(
            (
                choice
                for choice in student["choices"]
                if choice["fyp_title_id"] == title_id
            ),
            None,
        )

        if not selected_choice:
            unmatched_students.append({
                "student_id": student_id,
                "student_name": student["student_name"],
                "student_email": student["student_email"],
                "reason": "Selected project was not found in the student's submitted choices.",
            })
            continue

        allocation = build_candidate_record(
            student,
            selected_choice,
            projects,
            pair_scores,
            selection_counts,
            total_votes,
        )
        allocation["decision_status"] = "Suggested"
        allocations.append(allocation)

    allocations.sort(
        key=lambda item: (
            item["lecturer_user_id"],
            item["fyp_title_id"],
            item["allocation_score"],
        ),
        reverse=True,
    )
    candidate_scores.sort(
        key=lambda item: (
            item["fyp_title_id"],
            item["allocation_score"],
            item["suitability_score"],
        ),
        reverse=True,
    )

    return {
        "allocations": allocations,
        "candidate_scores": candidate_scores,
        "unmatched_students": unmatched_students,
    }


def generate_allocation(db, lecturer_user_id: int | None = None) -> dict:
    rows = fetch_allocation_data(db, lecturer_user_id=lecturer_user_id)

    if not rows:
        return {
            "message": "No ranking data found for this lecturer.",
            "total_allocated": 0,
            "total_unmatched": 0,
            "allocations": [],
            "candidate_scores": [],
            "unmatched_students": [],
            "algorithm": {
                "name": "Adaptive Genetic Algorithm",
                "criteria": [
                    CRITERION_LABELS[criterion]
                    for criterion in CRITERIA
                ],
                "tie_breakers": [
                    CRITERION_LABELS["choice_score"],
                ],
            },
        }

    pair_scores = build_pair_scores(rows)
    students, projects = prepare_ga_input(rows)

    best_individual, selection_counts, total_votes, parameters = (
        run_or_reuse_genetic_algorithm(
            students=students,
            projects=projects,
            pair_scores=pair_scores,
        )
    )

    result = build_allocation_result(
        best_individual=best_individual,
        students=students,
        projects=projects,
        pair_scores=pair_scores,
        selection_counts=selection_counts,
        total_votes=total_votes,
    )

    return {
        "message": "Suggested allocation generated successfully using an adaptive Genetic Algorithm.",
        "total_allocated": len(result["allocations"]),
        "total_unmatched": len(result["unmatched_students"]),
        "allocations": result["allocations"],
        "candidate_scores": result["candidate_scores"],
        "unmatched_students": result["unmatched_students"],
        "algorithm": {
            "name": "Adaptive Genetic Algorithm",
            "criteria": [
                CRITERION_LABELS[criterion]
                for criterion in CRITERIA
            ],
            "tie_breakers": [
                CRITERION_LABELS["choice_score"],
            ],
            "parameters": parameters,
            "weight_method": "Entropy Weight Method",
            "score_note": "Each title applicant pool gets its own Entropy Weight Method weights. Student choice is not weighted in the allocation score; the GA uses it only within a data-derived near-tie margin.",
        },
    }
