import re
from functools import lru_cache
from threading import Lock
from typing import Any

import numpy as np

from app.core.config import DEFAULT_TOPIC_MODEL, get_settings
from app.services.skill_list import skill_list_score

COMMON_EMPTY_VALUES = {
    "nil",
    "none",
    "n/a",
    "na",
    "null",
    "empty",
    "unknown",
    "tbd",
    "-",
}


SHORT_TECH_TERMS = {
    "c",
    "c++",
    "c#",
    "r",
    "ai",
    "ml",
    "dl",
    "ar",
    "vr",
    "xr",
    "db",
    "os",
    "ui",
    "ux",
    "sql",
}

NO_PROJECT_EXPERIENCE = "No prior project, internship, or research experience"

# A MiniLM score below this is not a match. It is used only for names that are
# not in the skill list. Measured with computing pairs from SkillMatch-1K.
MINILM_CUT_OFF = 38


SUITABILITY_COMPONENT_KEYS = (
    "required_skills",
    "preferred_skills",
    "tools",
    "courses",
    "semantic_context",
)


_sentence_model_lock = Lock()


@lru_cache(maxsize=1)
def _load_local_sentence_model():
    try:
        from sentence_transformers import SentenceTransformer

        return SentenceTransformer(DEFAULT_TOPIC_MODEL, local_files_only=True)
    except Exception:
        return None


def warm_local_suitability_model():
    with _sentence_model_lock:
        _load_local_sentence_model()


@lru_cache(maxsize=1)
def _load_sentence_model():
    if get_settings().small_host_mode:
        from app.services.topic_similarity import TopicReviewError, get_topic_model

        try:
            return get_topic_model()
        except TopicReviewError:
            return None
    local_model = _load_local_sentence_model()
    if local_model is not None:
        return local_model
    try:
        from sentence_transformers import SentenceTransformer

        return SentenceTransformer(DEFAULT_TOPIC_MODEL)
    except Exception:
        # Keep core allocation available when the optional local ML runtime or
        # model cache is unavailable. Scoring falls back to lexical similarity.
        return None


def get_sentence_model():
    with _sentence_model_lock:
        return _load_sentence_model()


def encode_suitability_texts(texts):
    model = get_sentence_model()
    return model.encode(texts) if model is not None else None


def clean_text(value: Any) -> str:
    text = str(value or "").lower()

    # basic cleaning only, not a big alias list
    text = text.replace("react.js", "react js")
    text = text.replace("reactjs", "react js")
    text = text.replace("human-computer", "human computer")

    text = re.sub(r"[^a-z0-9+#./ -]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()

    return text


def is_repeated_character_text(text: str) -> bool:
    compact = re.sub(r"[^a-z0-9]+", "", text)

    if not compact:
        return True

    # Reject aaa, yyy, 0000, 9999, qqqq
    return len(set(compact)) == 1 and len(compact) >= 2


def has_alphabet(text: str) -> bool:
    return bool(re.search(r"[a-z]", text))


def count_meaningful_words(text: str) -> int:
    words = re.findall(r"[a-z][a-z0-9+#./-]*", text)
    return len(words)


def is_meaningful_item(value: Any) -> bool:
    text = clean_text(value)

    if not text:
        return False

    if text in COMMON_EMPTY_VALUES:
        return False

    # Reject number-only values like 0000, 999, 12345
    if re.fullmatch(r"[0-9\s._/-]+", text):
        return False

    # Reject same repeated character like aaa, yyy, qqqq, 999
    if is_repeated_character_text(text):
        return False

    # Allow common short technology terms
    if text in SHORT_TECH_TERMS:
        return True

    # Reject symbols or number-only text
    if not has_alphabet(text):
        return False

    # Reject very short meaningless text like x, yy
    if len(text) < 3:
        return False

    return True


def split_items(value: Any) -> list[str]:
    if not value:
        return []

    if isinstance(value, list):
        raw_items = value
    else:
        # Split by comma, semicolon, newline, bullet, vertical line
        raw_items = re.split(r"[,;\n|•]+", str(value))

    items = []

    for item in raw_items:
        cleaned = clean_text(item)

        if cleaned and is_meaningful_item(cleaned):
            items.append(cleaned)

    return list(dict.fromkeys(items))


def build_student_items(student_profile) -> list[str]:
    items = []

    items.extend(split_items(student_profile.programme))
    items.extend(split_items(student_profile.technical_skills))
    items.extend(split_items(student_profile.tools_proficiency))
    items.extend(split_items(student_profile.completed_courses))

    # Add AI summary as extra context only if meaningful
    if is_meaningful_item(student_profile.ai_summary):
        items.append(clean_text(student_profile.ai_summary))

    return list(dict.fromkeys(items))


def build_student_text(student_profile) -> str:
    return clean_text(" ".join(build_student_items(student_profile)))


def build_project_items(project) -> list[str]:
    items = []

    # Project title is important, so include it as one item
    if is_meaningful_item(project.title):
        items.append(clean_text(project.title))

    items.extend(split_items(project.required_skills))
    items.extend(split_items(project.preferred_skills))
    items.extend(split_items(project.tools))
    items.extend(split_items(project.prerequisite_courses))

    # Description and expected outcome are used only as extra context
    if is_meaningful_item(project.description):
        items.append(clean_text(project.description))

    if is_meaningful_item(project.expected_outcome):
        items.append(clean_text(project.expected_outcome))

    return list(dict.fromkeys(items))


def build_project_text(project) -> str:
    return clean_text(" ".join(build_project_items(project)))


def build_experience_comparison_texts(student_profile, project) -> tuple[str, str]:
    """Keep experience relevance separate from structured requirement matching."""
    experience = getattr(student_profile, "project_experience", None)
    student_text = clean_text(experience) if is_meaningful_item(experience) else ""
    project_text = clean_text(" ".join(
        str(value)
        for value in [project.description, project.expected_outcome]
        if is_meaningful_item(value)
    ))
    return student_text, project_text


def has_enough_project_information(project) -> bool:
    project_text = build_project_text(project)

    if not project_text.strip():
        return False

    if count_meaningful_words(project_text) < 4:
        return False

    return True


def text_contains_phrase(full_text: str, phrase: str) -> bool:
    full_text = clean_text(full_text)
    phrase = clean_text(phrase)

    if not phrase:
        return False

    # Avoid matching "c" inside "computer"
    if len(phrase) < 3 and phrase not in SHORT_TECH_TERMS:
        return False

    pattern = r"(?<![a-z0-9+#])" + re.escape(phrase) + r"(?![a-z0-9+#])"
    return bool(re.search(pattern, full_text))


def direct_text_match(project_item: str, student_item: str) -> bool:
    project_item = clean_text(project_item)
    student_item = clean_text(student_item)

    if project_item == student_item:
        return True

    if text_contains_phrase(student_item, project_item):
        return True

    if text_contains_phrase(project_item, student_item):
        return True

    return False


def lexical_similarity(left: str, right: str) -> int:
    left_tokens = set(clean_text(left).split())
    right_tokens = set(clean_text(right).split())
    if not left_tokens or not right_tokens:
        return 0
    return round(100 * len(left_tokens & right_tokens) / len(left_tokens | right_tokens))


def cosine_similarity(left, right) -> np.ndarray:
    def unit_vectors(values):
        vectors = np.asarray(values)
        norms = np.linalg.norm(vectors, axis=1, keepdims=True)
        return vectors / np.where(norms == 0, 1, norms)

    return unit_vectors(left) @ unit_vectors(right).T


def calculate_semantic_similarity(student_text: str, project_text: str, *, encode=encode_suitability_texts) -> int:
    if not student_text.strip() or not project_text.strip():
        return 0

    embeddings = encode([student_text, project_text])
    if embeddings is None:
        return lexical_similarity(student_text, project_text)

    similarity = cosine_similarity(
        [embeddings[0]],
        [embeddings[1]],
    )[0][0]

    score = round(float(similarity) * 100)

    return max(0, min(100, score))


def score_item_pair(project_item: str, student_item: str, text_score: int, cut_off: int) -> int:
    list_score = skill_list_score(project_item, student_item)
    if list_score is not None:
        return list_score

    # If the exact/contained term is found, treat it as full match.
    # Example: project item "unity", student item "unity xr toolkit"
    if direct_text_match(project_item, student_item):
        return 100

    return text_score if text_score >= cut_off else 0


def calculate_item_level_matches(project_items: list[str], student_items: list[str], *, encode=encode_suitability_texts) -> dict:
    if not project_items or not student_items:
        return {
            "score": 0,
            "matched_count": 0,
            "total_count": len(project_items),
            "matches": [],
        }

    embeddings = encode(project_items + student_items)
    if embeddings is None:
        # The cut-off was measured for MiniLM only, so word overlap does not use it.
        cut_off = 0
        text_scores = [
            [lexical_similarity(project_item, student_item) for student_item in student_items]
            for project_item in project_items
        ]
    else:
        cut_off = MINILM_CUT_OFF
        similarity_matrix = cosine_similarity(
            embeddings[:len(project_items)],
            embeddings[len(project_items):],
        )
        text_scores = [
            [max(0, min(100, round(float(similarity) * 100))) for similarity in row]
            for row in similarity_matrix
        ]

    matches = []

    for project_item, row in zip(project_items, text_scores):
        best_score, best_student_item = max(
            (
                (score_item_pair(project_item, student_item, text_score, cut_off), student_item)
                for student_item, text_score in zip(student_items, row)
            ),
            key=lambda pair: pair[0],
        )
        matches.append({
            "project_item": project_item,
            "best_student_item": best_student_item if best_score > 0 else None,
            "score": best_score,
        })

    return {
        "score": round(sum(match["score"] for match in matches) / len(project_items)),
        "matched_count": len([match for match in matches if match["score"] > 0]),
        "total_count": len(project_items),
        "matches": matches,
    }


def calculate_category_match(project_items: list[str], student_items: list[str], *, encode=encode_suitability_texts) -> dict:
    result = calculate_item_level_matches(project_items, student_items, encode=encode)

    return {
        "percentage": result["score"],
        "matched": [
            f"{match['project_item']} → {match['best_student_item']} ({match['score']}%)"
            for match in result["matches"]
            if match["score"] > 0
        ],
        "missing": [match["project_item"] for match in result["matches"] if match["score"] == 0],
        "matched_count": result["matched_count"],
        "total_count": result["total_count"],
        "matches": result["matches"],
    }


def score_average(*values: int | None) -> int:
    valid_scores = [
        max(0, min(100, round(value)))
        for value in values
        if value is not None
    ]

    if not valid_scores:
        return 0

    return round(sum(valid_scores) / len(valid_scores))


def build_component_scores(
    required_skill_result: dict,
    preferred_skill_result: dict,
    tool_result: dict,
    course_result: dict,
    semantic_score: int | None,
    final_score: int,
) -> dict:
    return {
        "required_skills": {
            "label": "Required skills",
            "score": required_skill_result["percentage"],
            "matched_count": required_skill_result["matched_count"],
            "total_count": required_skill_result["total_count"],
        },
        "preferred_skills": {
            "label": "Preferred skills",
            "score": preferred_skill_result["percentage"],
            "matched_count": preferred_skill_result["matched_count"],
            "total_count": preferred_skill_result["total_count"],
        },
        "tools": {
            "label": "Tools",
            "score": tool_result["percentage"],
            "matched_count": tool_result["matched_count"],
            "total_count": tool_result["total_count"],
        },
        "courses": {
            "label": "Courses",
            "score": course_result["percentage"],
            "matched_count": course_result["matched_count"],
            "total_count": course_result["total_count"],
        },
        "semantic_context": {
            # Retain the response key for existing consumers; the input scope
            # is now experience versus description and expected outcome only.
            "label": "Project experience relevance",
            "score": semantic_score,
            "assessed": semantic_score is not None,
            "description": (
                "Compares previous projects, internship tasks, or research experience "
                "with the project description and expected outcome."
            ),
        },
        "final_suitability": {
            "label": "Final suitability",
            "score": final_score,
            "weight_method": "Project requirement structure",
        },
    }


def empty_component_scores() -> dict:
    empty_match = {
        "percentage": 0,
        "matched_count": 0,
        "total_count": 0,
    }

    return build_component_scores(
        empty_match,
        empty_match,
        empty_match,
        empty_match,
        None,
        0,
    )


def count_project_context_sections(project) -> int:
    return len([
        value
        for value in [
            getattr(project, "description", None),
            getattr(project, "expected_outcome", None),
        ]
        if is_meaningful_item(value)
    ])


def calculate_project_component_weights(project) -> dict[str, float]:
    required_count = len(split_items(project.required_skills))
    preferred_count = len(split_items(project.preferred_skills))
    tool_count = len(split_items(project.tools))
    course_count = len(split_items(project.prerequisite_courses))
    context_count = count_project_context_sections(project)

    evidence = {}

    if required_count > 0:
        evidence["required_skills"] = required_count

    if preferred_count > 0:
        preferred_evidence = preferred_count

        if required_count > 0 and preferred_evidence > required_count:
            preferred_evidence = required_count

        evidence["preferred_skills"] = preferred_evidence

    if tool_count > 0:
        evidence["tools"] = tool_count

    if course_count > 0:
        evidence["courses"] = course_count

    if context_count > 0:
        evidence["semantic_context"] = context_count

    if not evidence:
        return {}

    total_evidence = sum(evidence.values())

    return {
        key: value / total_evidence
        for key, value in evidence.items()
    }


def apply_project_component_weights(result: dict, project) -> dict:
    component_scores = result.get("component_scores") or {}
    component_weights = calculate_project_component_weights(project)
    # Missing experience (or missing project context) is not a zero match.
    # Redistribute its weight across the components that can be assessed.
    component_weights = {
        key: weight
        for key, weight in component_weights.items()
        if component_scores.get(key, {}).get("score") is not None
    }
    total_weight = sum(component_weights.values())
    if total_weight:
        component_weights = {
            key: weight / total_weight for key, weight in component_weights.items()
        }
    final_score = 0

    for key in SUITABILITY_COMPONENT_KEYS:
        component = component_scores.get(key)

        if not component:
            continue

        weight = component_weights.get(key, 0)
        component["dynamic_weight"] = round(weight * 100)

        if weight > 0:
            final_score += component.get("score", 0) * weight

    final_score = max(0, min(100, round(final_score)))
    result["suitability_score"] = final_score
    result["suitability_weight_method"] = "Project requirement structure"
    component_scores["final_suitability"]["score"] = final_score
    component_scores["final_suitability"]["weight_method"] = "Project requirement structure"

    result["explanation"] = [
        explanation
        for explanation in result.get("explanation", [])
        if not explanation.startswith("Final suitability score is")
    ]
    result["explanation"].insert(
        1,
        f"Final suitability score is {final_score}% using dynamic project-based component weights.",
    )

    return result


def calculate_suitability(student_profile, project, *, encode=None) -> dict:
    student_items = build_student_items(student_profile)
    project_items = build_project_items(project)

    student_text, project_text = build_experience_comparison_texts(student_profile, project)

    if not has_enough_project_information(project):
        return {
            "project_id": project.id,
            "project_title": project.title,
            "semantic_score": None,
            "item_level_score": 0,
            "required_skill_match": {
                "percentage": 0,
                "matched": [],
                "missing": [],
                "matched_count": 0,
                "total_count": 0,
                "matches": [],
            },
            "preferred_skill_match": {
                "percentage": 0,
                "matched": [],
                "missing": [],
                "matched_count": 0,
                "total_count": 0,
                "matches": [],
            },
            "tool_match": {
                "percentage": 0,
                "matched": [],
                "missing": [],
                "matched_count": 0,
                "total_count": 0,
                "matches": [],
            },
            "course_match": {
                "percentage": 0,
                "matched": [],
                "missing": [],
                "matched_count": 0,
                "total_count": 0,
                "matches": [],
            },
            "suitability_score": 0,
            "component_scores": empty_component_scores(),
            "suitability_weight_method": "Project requirement structure",
            "explanation": [
                "Project information is not meaningful enough to calculate suitability.",
            ],
        }

    declared_no_experience = (
        getattr(student_profile, "project_experience", None) == NO_PROJECT_EXPERIENCE
    )
    embedding_options = {} if encode is None else {"encode": encode}
    if not project_text:
        semantic_score = None
    elif declared_no_experience:
        semantic_score = 0
    elif student_text:
        semantic_score = calculate_semantic_similarity(student_text, project_text, **embedding_options)
    else:
        semantic_score = None

    item_level_result = calculate_item_level_matches(project_items, student_items, **embedding_options)

    required_skill_result = calculate_category_match(
        split_items(project.required_skills),
        student_items,
        **embedding_options,
    )

    preferred_skill_result = calculate_category_match(
        split_items(project.preferred_skills),
        student_items,
        **embedding_options,
    )

    tool_result = calculate_category_match(
        split_items(project.tools),
        student_items,
        **embedding_options,
    )

    course_result = calculate_category_match(
        split_items(project.prerequisite_courses),
        student_items,
        **embedding_options,
    )

    component_scores = build_component_scores(
        required_skill_result,
        preferred_skill_result,
        tool_result,
        course_result,
        semantic_score,
        0,
    )

    explanation = []

    if declared_no_experience and semantic_score == 0:
        explanation.append(
            "Project experience relevance is 0% because you declared no previous projects, "
            "internship tasks, or research experience."
        )
    elif semantic_score is not None:
        explanation.append(
            f"Project experience relevance is {semantic_score}%: compares your previous projects, "
            "internship tasks, or research experience with the project description and expected outcome."
        )
    elif not student_text:
        explanation.append(
            "Project experience relevance is not assessed: add previous projects, internship tasks, "
            "or research experience to your profile. This component is excluded from the final score."
        )
    else:
        explanation.append(
            "Project experience relevance is not assessed: the project needs a description or expected "
            "outcome. This component is excluded from the final score."
        )

    explanation.append(
        "Final suitability score is calculated using dynamic project-based component weights."
    )

    category_matches = [
        match
        for category in [required_skill_result, preferred_skill_result, tool_result, course_result]
        for match in category["matches"]
    ]
    if category_matches:
        best_explanations = category_matches[:6]

        for match in best_explanations:
            if match["score"] > 0:
                explanation.append(
                    f"{match['project_item']} matched with {match['best_student_item']} ({match['score']}%)."
                )
            else:
                explanation.append(f"{match['project_item']}: no match found in your profile.")

    result = {
        "project_id": project.id,
        "project_title": project.title,
        "semantic_score": semantic_score,
        "item_level_score": item_level_result["score"],
        "item_level_matches": item_level_result["matches"],
        "required_skill_match": required_skill_result,
        "preferred_skill_match": preferred_skill_result,
        "tool_match": tool_result,
        "course_match": course_result,
        "suitability_score": 0,
        "component_scores": component_scores,
        "suitability_weight_method": "Project requirement structure",
        "explanation": explanation,
    }

    return apply_project_component_weights(result, project)


def calculate_suitability_batch(student_profile, projects) -> list[dict]:
    projects = list(projects)
    if not projects:
        return []
    student_items = build_student_items(student_profile)
    declared_no_experience = getattr(student_profile, "project_experience", None) == NO_PROJECT_EXPERIENCE
    texts = set()
    for project in projects:
        if not has_enough_project_information(project):
            continue
        if student_items:
            texts.update(student_items)
            texts.update(build_project_items(project))
        student_text, project_text = build_experience_comparison_texts(student_profile, project)
        if student_text and project_text and not declared_no_experience:
            texts.update((student_text, project_text))

    if not texts:
        return [calculate_suitability(student_profile, project) for project in projects]

    texts = sorted(texts)
    embeddings = encode_suitability_texts(texts)
    if embeddings is None:
        return [calculate_suitability(student_profile, project) for project in projects]

    embeddings_by_text = dict(zip(texts, embeddings))

    def use_precomputed_embeddings(items):
        return [embeddings_by_text[item] for item in items]

    return [calculate_suitability(student_profile, project, encode=use_precomputed_embeddings) for project in projects]
