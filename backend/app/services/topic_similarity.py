"""SBERT candidate-to-approved screening and version-bound reviewer decisions."""
import hashlib
import json
import logging
from functools import lru_cache
from threading import Lock

import numpy as np
from sqlalchemy import update

from app.core.config import get_settings
from app.models.application import StudentOwnProposal
from app.models.fyp_title import FypTitle
from app.models.panel_assignment import StudentProjectAllocation
from app.models.topic_review import TopicClearance, TopicEmbedding, TopicProposalVersion, TopicReviewGuard
from app.models.user import User


logger = logging.getLogger(__name__)
_topic_model_lock = Lock()


class TopicReviewError(ValueError):
    pass


def lock_topic_registry(db):
    # UPDATE acquires a write lock on SQLite and a row lock on MySQL. All
    # proposal writes, review decisions and final allocations share this guard.
    if db.get(TopicReviewGuard, 1) is None:
        db.add(TopicReviewGuard(id=1, revision=0))
        db.flush()
    db.execute(update(TopicReviewGuard).where(TopicReviewGuard.id == 1).values(
        revision=TopicReviewGuard.revision + 1))


def proposal_text(title, description, outcome):
    def clean(value):
        return " ".join(str(value or "").split())
    return f"Title: {clean(title)}\nDescription: {clean(description)}\nExpected outcome: {clean(outcome)}"


def content_hash(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def model_version():
    return get_settings().topic_similarity_model + ":combined-mean-chunks-v1"


def get_topic_model():
    with _topic_model_lock:
        return _load_topic_model()


@lru_cache(maxsize=1)
def _load_topic_model():
    settings = get_settings()
    model_name = settings.topic_similarity_model
    try:
        if settings.small_host_mode:
            from app.services.minilm_onnx import MiniLMOnnx

            return MiniLMOnnx()

        from sentence_transformers import SentenceTransformer

        try:
            # A downloaded model must keep working without a Hub connection.
            return SentenceTransformer(model_name, local_files_only=True)
        except OSError:
            # A first install or incomplete cache still needs the normal download.
            logger.info("SBERT model %s is not available locally; trying the model Hub", model_name)
            return SentenceTransformer(model_name)
    except Exception as exc:
        logger.exception("Failed to load SBERT model %s", model_name)
        raise TopicReviewError("Similarity screening is unavailable. Load the configured SBERT model before approving proposals.") from exc


def encode_proposals(texts):
    try:
        return _encode_proposals(texts)
    except TopicReviewError:
        raise
    except Exception as exc:
        raise TopicReviewError("Similarity screening failed. Approval remains pending; no lexical fallback was used.") from exc


def _encode_proposals(texts):
    """One vector per combined proposal; long text uses unweighted chunk means.

    Token windows preserve the end of the expected outcome rather than allowing
    SentenceTransformer to silently truncate it. No field weights are applied.
    """
    model = get_topic_model()
    tokenizer = model.tokenizer
    window = int(model.max_seq_length) - tokenizer.num_special_tokens_to_add(pair=False)
    if window <= 0:
        raise TopicReviewError("The configured embedding model has an invalid input length.")
    chunks, spans = [], []
    for text in texts:
        tokens = tokenizer.encode(text, add_special_tokens=False, truncation=False, verbose=False)
        start = len(chunks)
        if len(tokens) <= window:
            chunks.append(text)
        else:
            position = 0
            while position < len(tokens):
                end = min(position + window, len(tokens))
                while end > position:
                    chunk = tokenizer.decode(tokens[position:end], skip_special_tokens=True)
                    size = len(tokenizer.encode(chunk, add_special_tokens=False, truncation=False, verbose=False))
                    if size <= window:
                        chunks.append(chunk)
                        position = end
                        break
                    end -= max(1, size - window)
                else:
                    raise TopicReviewError("A proposal could not be split safely within the model input limit.")
        spans.append((start, len(chunks)))
    try:
        vectors = np.asarray(model.encode(chunks), dtype=float)
        means = np.stack([vectors[a:b].mean(axis=0) for a, b in spans])
        norms = np.linalg.norm(means, axis=1, keepdims=True)
        if not np.isfinite(means).all() or (norms <= 0).any():
            raise ValueError("Invalid embedding")
        return means / norms
    except Exception as exc:
        raise TopicReviewError("Similarity screening failed. Approval remains pending; no lexical fallback was used.") from exc


def load_topics(db):
    db.flush()
    allocations = db.query(StudentProjectAllocation).populate_existing().filter(StudentProjectAllocation.is_active.is_(True)).all()
    active = {}
    for row in allocations:
        key = f"lecturer:{row.fyp_title_id}" if row.source_type == "ranked_title" else f"student:{row.own_proposal_id}"
        active.setdefault(key, []).append(row.student_user_id)
    users = {u.id: u for u in db.query(User).all()}
    def name(user_id):
        u = users.get(user_id)
        return f"{u.first_name} {u.last_name}".strip() if u else "Unknown user"
    topics = []
    for source, rows in (("lecturer", db.query(FypTitle).populate_existing().all()), ("student", db.query(StudentOwnProposal).populate_existing().all())):
        for row in rows:
            key = f"{source}:{row.id}"
            status = row.status.value if hasattr(row.status, "value") else row.status
            if status in {"draft", "rejected", "Rejected", "Withdrawn"} and key not in active:
                continue
            text = proposal_text(row.title, row.description, row.expected_outcome)
            topics.append({
                "key": key, "id": row.id, "source": source, "title": row.title,
                "description": row.description or "", "expected_outcome": row.expected_outcome or "",
                "lecturer_name": name(row.lecturer_user_id),
                "student_id": row.student_id if source == "student" else None,
                "student_name": name(row.student_id) if source == "student" else None,
                "submitted_at": row.submitted_at, "lecturer_user_id": row.lecturer_user_id,
                "status": status, "allocated": len(active.get(key, [])),
                "allocated_student_ids": active.get(key, []),
                "content_hash": content_hash(text), "text": text,
            })
    for topic in topics:
        if db.get(TopicProposalVersion, (topic["key"], topic["content_hash"])) is None:
            db.add(TopicProposalVersion(topic_key=topic["key"], content_hash=topic["content_hash"],
                                       title=topic["title"], description=topic["description"], expected_outcome=topic["expected_outcome"]))
    db.flush()
    return sorted(topics, key=lambda t: t["key"])


def record_proposal_version(db, source, row):
    db.flush()
    key = f"{source}:{row.id}"
    digest = content_hash(proposal_text(row.title, row.description, row.expected_outcome))
    if db.get(TopicProposalVersion, (key, digest)) is None:
        db.add(TopicProposalVersion(topic_key=key, content_hash=digest, title=row.title,
                                   description=row.description or "", expected_outcome=row.expected_outcome or ""))
    db.flush()
    return digest


def latest_clearance(db, topic):
    # Retained for historical decisions; no longer an allocation prerequisite.
    return db.query(TopicClearance).filter(
        TopicClearance.topic_key == topic["key"], TopicClearance.content_hash == topic["content_hash"]
    ).order_by(TopicClearance.id.desc()).first()


def reference_topics(topics, candidate):
    return [t for t in topics if t["key"] != candidate["key"] and (
        (t["source"] == "lecturer" and t["status"] == "approved") or
        (candidate["source"] == "student" and t["source"] == "student"
         and t["status"] == "Approved" and t["allocated"] > 0
         and t["student_id"] != candidate["student_id"]))]


def review_token(candidate, references):
    value = {"candidate": [candidate["key"], candidate["content_hash"]],
             "references": sorted((t["key"], t["content_hash"]) for t in references),
             "model": model_version(), "threshold": get_settings().topic_similarity_threshold}
    if candidate["source"] == "lecturer" and candidate["submitted_at"]:
        value["submitted_at"] = candidate["submitted_at"].isoformat()
    return content_hash(json.dumps(value, sort_keys=True))


def screen_topics(db, source="lecturer", lecturer_user_id=None, topic_key=None):
    topics = load_topics(db)
    candidates = [t for t in topics if t["source"] == source and (
        t["status"] == "pending" if source == "lecturer" else
        t["status"] in {"Submitted", "Pending", "Under Review", "Lecturer Accepted"})
        and (lecturer_user_id is None or t["lecturer_user_id"] == lecturer_user_id)
        and (topic_key is None or t["key"] == topic_key)]
    candidates.sort(key=lambda t: (t["submitted_at"].isoformat() if t["submitted_at"] else "", t["id"]))
    references = {t["key"]: reference_topics(topics, t) for t in candidates}
    needed = {t["key"]: t for t in candidates}
    for rows in references.values():
        needed.update({t["key"]: t for t in rows})
    vectors, missing = {}, []
    version = model_version()
    threshold = get_settings().topic_similarity_threshold
    for topic in needed.values():
        cached = db.get(TopicEmbedding, (topic["key"], topic["content_hash"], version))
        if cached:
            try:
                vector = np.asarray(json.loads(cached.embedding_json), dtype=float)
                if vector.ndim != 1 or not len(vector) or not np.isfinite(vector).all() or not np.isclose(np.linalg.norm(vector), 1., atol=1e-6):
                    raise ValueError("Invalid cached vector")
                vectors[topic["key"]] = vector
                continue
            except (ValueError, TypeError):
                pass  # Recompute corrupt cache entries from the original three fields.
        missing.append(topic)
    if missing:
        for topic, vector in zip(missing, encode_proposals([t["text"] for t in missing])):
            vectors[topic["key"]] = vector
            db.merge(TopicEmbedding(topic_key=topic["key"], content_hash=topic["content_hash"],
                                    model_version=version, embedding_json=json.dumps(vector.tolist())))
        db.flush()
    result = []
    for topic in candidates:
        matches = []
        refs = references[topic["key"]]
        if refs:
            # Only a candidate-to-reference vector product, never a full NxN matrix.
            scores = np.clip(np.stack([vectors[r["key"]] for r in refs]) @ vectors[topic["key"]], -1., 1.)
            for ref, score in zip(refs, scores):
                if float(score) > threshold:
                    matches.append({"key": ref["key"], "title": ref["title"], "source": ref["source"],
                                    "lecturer_name": ref["lecturer_name"], "score": float(score),
                                    "details_url": "/topic-review/published/" + ref["key"]})
        matches.sort(key=lambda m: (-m["score"], m["key"]))
        result.append({**{k: v for k, v in topic.items() if k != "text"}, "matches": matches,
                       "review_token": review_token(topic, refs)})
    return {"topics": result, "threshold": threshold, "threshold_validated": get_settings().topic_similarity_threshold_validated,
            "model": version, "screening_available": True, "screening_error": None}


def unavailable_snapshot(db, source, lecturer_user_id, error):
    candidates = [t for t in load_topics(db) if t["source"] == source and
                  (t["status"] == "pending" if source == "lecturer" else t["status"] in
                   {"Submitted", "Pending", "Under Review", "Lecturer Accepted"}) and
                  (lecturer_user_id is None or t["lecturer_user_id"] == lecturer_user_id)]
    candidates.sort(key=lambda t: (t["submitted_at"].isoformat() if t["submitted_at"] else "", t["id"]))
    return {"topics": [{**{k: v for k, v in t.items() if k != "text"}, "matches": [], "review_token": None} for t in candidates],
            "threshold": get_settings().topic_similarity_threshold, "screening_available": False,
            "screening_error": str(error), "model": model_version()}


def assert_review_current(db, key, digest, token, source, lecturer_user_id=None):
    snapshot = screen_topics(db, source, lecturer_user_id, key)
    topic = next(iter(snapshot["topics"]), None)
    if not topic or topic["content_hash"] != digest:
        raise TopicReviewError("This proposal changed or is no longer pending. Refresh before reviewing it.")
    if not token or token != topic["review_token"]:
        raise TopicReviewError("Approved projects changed or the review is outdated. Refresh and review the latest similarity matches before approving.")
    if not all(topic[field].strip() for field in ("title", "description", "expected_outcome")):
        raise TopicReviewError("Title, description and expected outcome are required before approval.")
    return topic


def assert_allocation_allowed(db, source, proposal_id):
    lock_topic_registry(db)
    row = db.get(FypTitle if source == "lecturer" else StudentOwnProposal, proposal_id)
    status = row.status.value if row and hasattr(row.status, "value") else row.status if row else None
    if status != ("approved" if source == "lecturer" else "Approved"):
        raise TopicReviewError("Only an approved proposal can be allocated.")
    existing = db.query(StudentProjectAllocation).filter(StudentProjectAllocation.is_active.is_(True))
    existing = existing.filter(StudentProjectAllocation.fyp_title_id == proposal_id) if source == "lecturer" else existing.filter(StudentProjectAllocation.own_proposal_id == proposal_id)
    allocation_count = existing.count()
    quota = max(1, min(6, int(getattr(row, "quota", 1) or 1))) if source == "lecturer" else 1
    if allocation_count >= quota:
        raise TopicReviewError("This project has reached its student quota.")
    return row
