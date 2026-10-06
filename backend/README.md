# FYP Backend Authentication Starter

This backend powers the FYP system with FastAPI, MySQL, and JWT authentication.

Activity-based deadline configuration, period membership and backend enforcement
are documented in [DEADLINES.md](DEADLINES.md).

The student Q&A chatbot backend and free-tier Gemini setup are documented in [CHATBOT.md](CHATBOT.md).

The coordinator and lecturer topic similarity workflows is documented in [TOPIC_REVIEW.md](TOPIC_REVIEW.md).

## 1. Open backend folder
```bash
cd backend
```

## 2. Create virtual environment
```bash
python -m venv venv
```

Windows PowerShell:
```bash
venv\Scripts\Activate.ps1
```

Command Prompt:
```bash
venv\Scripts\activate.bat
```

Mac/Linux:
```bash
source venv/bin/activate
```

## 3. Install backend packages
```bash
pip install -r requirements.txt
```

## 4. Create `.env`
Copy `.env.example` and rename the copy to `.env`.

## 5. Start backend server
```bash
uvicorn app.main:app --reload
```

Backend API will run at:
```text
http://127.0.0.1:8000
```

Swagger API testing page:
```text
http://127.0.0.1:8000/docs
```

## Demo accounts created automatically

| Role | Email | Password |
|---|---|---|
| Student | student@siswa.um.edu.my | Student123! |
| Lecturer | lecturer@um.edu.my | Lecturer123! |
| Coordinator | coordinator@um.edu.my | Coordinator123! |
| Collaborator | collaborator@example.com | Collaborator123! |
| Admin | admin@um.edu.my | Admin123! |

## Important API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Login and get JWT token |
| GET | `/api/auth/me` | Get current logged-in user |
| POST | `/api/auth/request-password-reset` | Demo reset link request |
| POST | `/api/auth/logout` | Frontend logout support |

## Panel allocation backend

The application creates the panel tables automatically on startup. The equivalent
manual MySQL 8 schema is available in `sql/panel_allocation_mysql.sql`.

The workflow persists one confirmed project and supervisor per student, then assigns
two distinct eligible lecturers. The supervisor and declared conflicts are excluded,
and lecturer maximum loads are enforced during generation and manual overrides.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/applications/lecturer/titles/{title_id}/allocations/{student_id}` | Confirm a ranked-title student and supervisor |
| DELETE | `/api/applications/lecturer/titles/{title_id}/allocations/{student_id}?application_round=1&allocation_id=42` | Remove an assigned ranked-title student during the related review window |
| GET | `/api/panels/coordinator/assignments` | Load projects, panels, workload, and validation state |
| POST | `/api/panels/coordinator/generate` | Generate missing assignments, or rebalance unpublished assignments |
| PUT | `/api/panels/coordinator/assignments/{assignment_id}` | Persist a manual two-panel override |
| POST | `/api/panels/coordinator/validate` | Create or edit assignments and save a validated batch |
| POST | `/api/panels/coordinator/publish` | Publish selected ready assignments, or all ready assignments |
| PATCH | `/api/panels/coordinator/lecturers/{lecturer_user_id}` | Set panel capacity and availability |
| POST / DELETE | `/api/panels/coordinator/conflicts[/{conflict_id}]` | Add or remove a declared project conflict |
| GET | `/api/panels/me` | Return published panels relevant to the signed-in user |

The supervising lecturer can remove an assigned Pathway 1 student from the
applicant list or student profile until that application's review deadline.
Removal frees the title's place and reopens the student's choices in the same
round that were closed automatically by the assignment. Manual rejections stay
rejected. Reassignment creates a new allocation; previous allocations and their
linked submissions, panels and collaborator records remain as inactive history.
Backend startup upgrades existing allocation uniqueness to allow history while
still enforcing one active project per student.

Generation defaults to `{ "mode": "missing" }`. It preserves existing assignments
and reserves their workload before assigning two distinct lecturers to each new
project in one joint minimum-cost-flow calculation. The explicit
`rebalance_unpublished` mode also replaces unpublished pairs; published pairs and
their pending revisions remain unchanged. Both monitoring and viva use the same
pair. Availability, supervisor exclusion, declared conflicts, and capacity are
hard requirements; workload balance and project-area matching guide selection.

The validation request contains an `assignments` list. Each item supplies two
panel user IDs and exactly one target: `assignment_id` for an existing assignment,
or `project_allocation_id` for a project without an assignment. Validation saves
the complete submitted batch atomically; unrelated unassigned projects do not
block it. Published replacements stay private until published again.

Publication accepts `{ "assignment_ids": [1, 2] }`; an omitted list selects all
ready assignments. It checks the resulting live assignments against lecturer
capacity, so dependent swaps must be published together. Other ready assignments
and unassigned projects stay unchanged. Lecturer settings and conflicts can be
updated after publication when the change preserves the validity of existing
saved and published assignments; reassign affected panels before making an
incompatible change.

The coordinator interface previews unsaved workload changes and publication
changes, explains panel eligibility, and exposes lecturer and conflict controls.
These controls use the existing panel tables; no additional migration is needed.

## Next backend modules to add after authentication

1. User management module
2. Lecturer project title module
3. Student profile and document upload module
4. AI extraction module
5. Ranking and matching module
6. Notification and message module
