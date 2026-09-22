# FYP MatchHub

FYP MatchHub is a centralized Final Year Project (FYP) management and automated matching system. It connects students, lecturers, coordinators, collaborators, and administrators in one role-based platform for project-title management, student applications, suitability analysis, allocation, supervision, panel assignment, submissions, and communication.

This repository contains both the React frontend and the FastAPI backend.

## Current system status

The application is no longer a frontend-only prototype. The current version includes:

- A React and Vite frontend
- A FastAPI REST API
- SQLAlchemy persistence with MySQL support
- JWT authentication and role-based access
- Student and lecturer profile management, including profile pictures
- FYP title creation, editing, submission, review, and approval
- Student title ranking and own-proposed-title workflows
- Student document upload and profile extraction
- Project suitability analysis
- Entropy Weight Method (EWM) criterion weighting
- Genetic Algorithm (GA) allocation support
- Lecturer applicant review and allocation confirmation
- Coordinator panel allocation and validation
- Collaborator requests and project-progress tracking
- Academic submissions and evaluations
- Messages, announcements, deadlines, and templates
- Topic-similarity and duplicate-title review
- Optional Gemini-powered document extraction and student chatbot

Some frontend files still import local sample data from `src/data/mockData.js` for selected fallback or demonstration content. Core workflows use backend APIs through `src/services/api.js`.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, JavaScript, React Router, Vite |
| Backend | Python, FastAPI, Uvicorn |
| Database | SQLAlchemy, MySQL through PyMySQL; SQLite is available as a local fallback |
| Authentication | JWT, Passlib, bcrypt |
| Matching | EWM weighting, suitability analysis, Genetic Algorithm allocation |
| AI and document processing | Google Gemini, sentence-transformers, PyMuPDF, python-docx, Tesseract OCR |
| Testing | Pytest and browser verification scripts |

## Main workflows

### Student

- Register, log in, and manage a personal profile
- Upload a profile picture and supporting documents
- Enter skills, tools, completed courses, and previous experience
- Browse approved FYP titles and view suitability results
- Rank preferred titles or submit an own-proposed title
- Track application and allocation status
- Submit project work and view published panel information
- Use messages, announcements, deadlines, templates, and the optional chatbot

### Lecturer

- Maintain a lecturer profile and profile picture
- Create, save, edit, submit, and delete FYP titles
- Review applicants and view criterion-level allocation analysis
- Confirm a student allocation
- Review student own-proposed titles
- Manage supervision, collaboration, submissions, and evaluations

### Coordinator

- Review and approve submitted titles
- Check topic similarity and potential duplicates
- Manage announcements, deadlines, and templates
- Generate, validate, revise, and publish panel assignments
- Monitor allocation and academic workflows

### Collaborator and administrator

- Review collaborator invitations and follow project progress
- Support role-based account and system administration workflows

## Matching and allocation

The allocation analysis compares applicants using these criteria:

- Required skills
- Preferred skills
- Tools
- Courses
- Project experience relevance
- CGPA

Raw criterion scores are used directly with Entropy Weight Method weights:

```text
criterion contribution = raw criterion score x EWM weight
```

Criteria that better distinguish the applicants for a title receive more weight. Student choice is not included in the EWM allocation score; it is used only to help resolve close results through a data-derived near-tie margin. The allocation engine then uses the calculated scores as part of its Genetic Algorithm workflow.

## Project structure

```text
fyp-matchhub/
|-- src/                         React frontend
|   |-- components/
|   |-- data/
|   |-- pages/
|   `-- services/api.js          Backend API client
|-- public/                      Static images
|-- backend/
|   |-- app/
|   |   |-- models/              SQLAlchemy models
|   |   |-- routers/             FastAPI endpoints
|   |   |-- schemas/             Request and response schemas
|   |   `-- services/            Matching, AI, and workflow services
|   |-- sql/                     MySQL schema references
|   |-- tests/                   Backend tests
|   |-- .env.example             Backend configuration template
|   `-- requirements.txt
|-- package.json
`-- README.md
```

## Prerequisites

- Node.js and npm
- Python 3.11 or a compatible recent Python version
- MySQL 8 for the recommended database setup
- Tesseract OCR if image-based document extraction is needed
- A Gemini API key only if Gemini extraction or the chatbot will be used

## Setup

### 1. Clone the repository

```bash
git clone https://github.com/lowendong/fyp-matchhub.git
cd fyp-matchhub
```

### 2. Configure and start the backend

Open a terminal in the repository root:

```powershell
cd backend
python -m venv venv
venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Update `backend/.env` with your local settings. At minimum, change `SECRET_KEY` and configure `DATABASE_URL` for your MySQL database:

```env
SECRET_KEY="replace-with-a-secure-random-secret"
DATABASE_URL="mysql+pymysql://fyp_user:your-password@127.0.0.1:3306/fyp_matchhub?charset=utf8mb4"
FRONTEND_ORIGIN="http://127.0.0.1:5173"
```

Optional AI configuration:

```env
GEMINI_API_KEY=""
CHATBOT_GEMINI_API_KEY=""
CHATBOT_FREE_TIER_CONFIRMED=false
```

Start the API:

```powershell
uvicorn app.main:app --reload
```

The backend will be available at:

- API: `http://127.0.0.1:8000`
- Health check: `http://127.0.0.1:8000/health`
- Swagger documentation: `http://127.0.0.1:8000/docs`

### 3. Install and start the frontend

Open another terminal in the repository root:

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in a browser.

The frontend uses `http://127.0.0.1:8000/api` by default. To use another backend URL, create a root `.env` file:

```env
VITE_API_BASE_URL="http://127.0.0.1:8000/api"
```

## Demo accounts

The development backend seeds these accounts when the database is initialized:

| Role | Email | Password |
| --- | --- | --- |
| Student | `student@siswa.um.edu.my` | `Student123!` |
| Lecturer | `lecturer@um.edu.my` | `Lecturer123!` |
| Coordinator | `coordinator@um.edu.my` | `Coordinator123!` |
| Collaborator | `collaborator@example.com` | `Collaborator123!` |
| Admin | `admin@um.edu.my` | `Admin123!` |

These credentials are for local development only and must be removed or changed before deployment.

## Build and test

Build the frontend:

```powershell
npm run build
```

Run the backend tests after activating the backend virtual environment:

```powershell
cd backend
pytest
```

## Optional services

### Gemini

Gemini is used for optional document extraction and chatbot features. If a valid key is not configured or the service is unavailable, the application keeps its core workflows available and may use fallback extraction rules. Do not commit API keys to GitHub.

See [`backend/CHATBOT.md`](backend/CHATBOT.md) for chatbot configuration.

### Topic similarity

Topic-similarity review uses a sentence-transformer model and a configurable threshold. The initial threshold must be validated using faculty-labelled project-title pairs before production use.

See [`backend/TOPIC_REVIEW.md`](backend/TOPIC_REVIEW.md) for details.

### Collaborator workflow

See [`backend/COLLABORATOR_WORKFLOW.md`](backend/COLLABORATOR_WORKFLOW.md) for collaborator verification and tracking details.

## Security notes

- Never commit `.env` files, database passwords, JWT secrets, SMTP passwords, or Gemini API keys.
- Replace all demo credentials before production deployment.
- Use a strong `SECRET_KEY` and a restricted production database account.
- Configure production CORS origins explicitly.
- Validate AI output and matching results before making final academic decisions.

## License

This repository currently does not declare an open-source license. All rights are reserved unless a license is added by the repository owner.
