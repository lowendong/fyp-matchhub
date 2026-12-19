# FYP MatchHub

FYP MatchHub is a Final Year Project (FYP) management and matching system. Students rank available projects or submit their own proposals. Lecturers review applications and supervise projects, and coordinators manage deadlines, allocations, and evaluation panels.

The React frontend is in [`src/`](src/). The FastAPI backend is in [`backend/app/`](backend/app/), with MySQL schema references in [`backend/sql/`](backend/sql/). Project matching uses the Entropy Weight Method to score applicant suitability and a genetic algorithm to support allocation.

## Run locally

Use Python 3.11 and Node.js 22.12 or newer. For MySQL, create a database and configure its connection URL before starting the backend.

Set up the backend from the repository root in PowerShell.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS or Linux, activate the environment with `source .venv/bin/activate` and copy the template with `cp .env.example .env`.

Set `SECRET_KEY` and `DATABASE_URL` in `backend/.env`. For a local SQLite database, use `DATABASE_URL=sqlite:///./fyp_auth.db`. Run Uvicorn from `backend` after saving the configuration.

```sh
python -m uvicorn app.main:app --reload
```

Open a second terminal at the repository root for the frontend.

```sh
npm ci
npm run dev
```

Open [the app](http://127.0.0.1:5173) or [the API docs](http://127.0.0.1:8000/docs). The backend creates demo accounts on startup for local development.

## Tests

Run `npm run build` from the repository root to check the frontend. Run the Python tests from `backend` with the virtual environment active.

```sh
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```

## Deployment

- Set `ENVIRONMENT=production`, a fresh random `SECRET_KEY`, a production `DATABASE_URL`, and the frontend's exact HTTPS origin in `FRONTEND_ORIGIN` without a trailing slash. Production skips demo seeding and rejects the original demo passwords even when the demo users were imported.
- Public sign-up supports students and approved collaborators. Existing staff accounts keep their password and role. To create a new staff account after starting the backend, run `python -m scripts.create_staff_user staff@example.com --role coordinator --first-name First --last-name Last` from `backend`. The command prompts for the password and rejects emails that are already in use.
- Set `VITE_API_BASE_URL` to the hosted backend's `/api` URL before running `npm run build`. Deploy `dist/` with a rewrite to `index.html` for application routes.
- Use persistent storage for backend uploads and configure `SMTP_*` settings for collaborator sign-up codes and password recovery.

Gemini is optional and configured on the backend. Enable `CHATBOT_FREE_TIER_CONFIRMED` only after verifying the provider project's billing settings. Keep API keys in the backend environment. For OCR, install Tesseract and set `TESSERACT_CMD` for the host. Topic similarity uses a sentence-transformer model and an advisory threshold that needs validation before faculty use.

## License

All rights reserved.
