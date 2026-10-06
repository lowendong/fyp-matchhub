# FYP topic similarity review

## Review and publication

The coordinator's Title Review page contains one table of **pending lecturer proposals**,
ordered by `submitted_at ASC, id ASC`. Approve publishes the lecturer topic after confirmation;
reject also asks for confirmation. These are the only coordinator review actions, and
neither asks for a reason entry. The reviewer may choose any row; ordering
does not force sequential clicks or reserve pending topics.

Each pending lecturer topic compares only against coordinator-approved lecturer topics.
Pending lecturer topics are never compared to one another.

Student-owned topics are reviewed directly by their supervising lecturer. Each pending
student proposal compares against:

- All coordinator-published lecturer topics, including topics with student allocations.
- All lecturer-approved student-owned proposals with active confirmed allocations,
  across all lecturers. Alternatives belonging to the same student are excluded.

Lecturer approval changes the student proposal to Approved and creates its allocation
in one transaction. There is no coordinator clearance step. Legacy Lecturer Accepted
records appear as pending lecturer reviews; they are not automatically approved.
Approved but unallocated student records enter the reference pool once their allocation
is confirmed by the existing allocation/panel synchronisation workflow.

The database currently has no cohort/year field, so references span its stored projects.

## Comparison method

Only title, description and expected outcome enter one combined SBERT input:

```text
Title: ...
Description: ...
Expected outcome: ...
```

There are no field weights, no Top-K cutoff and no Cross-Encoder. The baseline model is
`sentence-transformers/all-MiniLM-L6-v2`. Long inputs are split within its token limit;
chunk vectors are averaged without weights, then L2-normalised to one proposal vector.
All three fields are included, although their influence is not guaranteed to be equal.

```text
e_i = SBERT(combined_text_i)
s(i,j) = dot(e_i,e_j) / (norm(e_i) * norm(e_j))
matches(i) = { j in eligible_approved_references(i) : s(i,j) > 0.50 }
displayed_percentage = 100 * s(i,j)
```

Every match strictly above the configured threshold appears beneath the submitted title,
sorted by decreasing similarity. Rounding to one decimal place is only for display.
Clicking a matching title opens its published title, description, expected outcome and
supervisor in a detail dialog. Other students' private profiles are not shared.

Matches are **advisory**. A reviewer can approve a flagged topic after considering its
scope; no separate pair decisions are required. This supports human duplicate review,
but does not automatically guarantee uniqueness when reviewers approve overlapping
scopes. Similarity percentages are not duplicate probabilities, and no matches above
50% is not proof of originality.

## Current results and concurrent approvals

Embeddings are cached by topic key, three-field content hash and model version.
The backend computes candidate-to-reference scores, rather than an all-proposal NxN
matrix. Unrelated students' pending proposals are not embedded for a lecturer's review.

Every successful screen returns a per-candidate `review_token` that binds its content,
the complete eligible reference set, the model version and threshold. The client sends
this token and `content_hash` with final approval. A missing/stale token or changed
proposal returns HTTP 409. The UI reloads the list so the reviewer can inspect the latest
matches and click approve again; it never silently retries an approval.

Proposal writes, final approvals and allocation creation share the `topic_review_guard`
row lock, held until commit/rollback. MySQL uses READ COMMITTED for fresh reads after
the lock; SQLite obtains a write lock by updating the guard. Consequently, if two
lecturers approve concurrently, the first confirmed student topic changes the second
reviewer's reference set and the second approval requires refreshed review.

The UI refreshes remaining matches after each decision and provides Refresh proposals.
Model loading/encoding failure explicitly reports unavailable screening and pauses
approval; rejection remains possible. No lexical fallback is used.

One individual lecturer project scope has capacity one, including legacy quotas above
one. Each student can have only one active confirmed project. Existing allocations and
historical pair-review/version/clearance rows are preserved. Old pair decisions no longer
block approval or allocation. The existing clearance-history table now also records
supervising-lecturer decisions; it is not a coordinator prerequisite.

## Setup and accuracy

Install `backend/requirements.txt` in a working Python environment and restart the backend.
The model loads on first screening; allow its initial download/load to finish. Subsequent
checks reuse embeddings. Optional configuration:

```dotenv
TOPIC_SIMILARITY_MODEL="sentence-transformers/all-MiniLM-L6-v2"
TOPIC_SIMILARITY_THRESHOLD=0.50
TOPIC_SIMILARITY_THRESHOLD_VALIDATED=false
```

50% is the requested screening threshold, not a validated accuracy claim. Before relying
on it in production, label real faculty proposal pairs (duplicates, paraphrases,
related-but-distinct topics and unrelated topics), assess precision/recall and reviewer
workload, and test held-out data. Include long inputs and accepted proposal languages.
Only set THRESHOLD_VALIDATED after evaluation; the flag does not calibrate the model.

Startup creates additive review/version tables. Existing MySQL status ENUM columns are
extended for `revision_requested`, preserving rows; this requires ALTER permission.
SQLite needs no status migration. No existing histories or allocations are deleted.

## API and verification

| Endpoint | Purpose |
|---|---|
| GET `/api/topic-review/coordinator` | Ordered pending lecturer topics with published matches/tokens |
| POST `/api/topic-review/coordinator/proposals/lecturer:{id}` | Coordinator publish/reject/revision |
| GET `/api/topic-review/published/{topic_key}` | Published scope details for lecturers/coordinators |
| GET `/api/applications/lecturer/own-proposals` | Own lecturer inbox with both reference pools |
| PATCH `/api/applications/lecturer/own-proposals/{id}` | Lecturer approval and allocation, or rejection |

Approval payloads require content_hash and review_token. The legacy coordinator approval
endpoint shares the same checks. The old pair-review endpoint has been removed.

Install `requirements-dev.txt` for the HTTP test client. From backend run `python -m unittest discover -s tests -v`. Controlled-vector tests verify
pool selection, strict threshold/no Top-K, ordering, authorization, refresh requirements,
direct student allocation and concurrent approvals/allocations. They test workflow,
not model accuracy. From the repository root run `npm run build`, then
`node backend/tests/topic-review-browser-check.cjs` for synthetic desktop/mobile UI verification.
The browser script uses the local bundled Playwright dependency.
