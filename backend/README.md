# FYP Backend Authentication Starter

This backend powers the FYP system with FastAPI, MySQL, and JWT authentication.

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
| GET | `/api/panels/coordinator/assignments` | Load projects, panels, workload, and validation state |
| POST | `/api/panels/coordinator/generate` | Generate all panel assignments in one balanced batch |
| PUT | `/api/panels/coordinator/assignments/{assignment_id}` | Persist a manual two-panel override |
| POST | `/api/panels/coordinator/validate` | Validate all allocation rules |
| POST | `/api/panels/coordinator/publish` | Publish the validated assignments |
| GET | `/api/panels/me` | Return published panels relevant to the signed-in user |

## Next backend modules to add after authentication

1. User management module
2. Lecturer project title module
3. Student profile and document upload module
4. AI extraction module
5. Ranking and matching module
6. Notification and message module
