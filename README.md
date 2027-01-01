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

Open [the app](http://127.0.0.1:5173) or [the API docs](http://127.0.0.1:8000/docs). The backend creates demo accounts on startup for local development. A new database has no deadlines, so every activity stays open until a coordinator adds this semester's dates on the Deadlines page.

## Tests

Run `npm run build` from the repository root to check the frontend. Run the Python tests from `backend` with the virtual environment active.

```sh
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```

## Deployment

- Set `ENVIRONMENT=production`, a fresh random `SECRET_KEY`, a production `DATABASE_URL`, and the frontend's exact HTTPS origin in `FRONTEND_ORIGIN` without a trailing slash. Production skips demo seeding and rejects the original demo passwords even when the demo users were imported.
- Public sign-up supports students, lecturers, FYP coordinators, and approved collaborators. Collaborators verify their approved email address during registration. To provision a lecturer or coordinator account yourself, run `python -m scripts.create_staff_user staff@example.com --role coordinator --first-name First --last-name Last` from `backend`. The command prompts for the password and rejects emails that are already in use.
- Set `VITE_API_BASE_URL` to the hosted backend's `/api` URL before running `npm run build`. Deploy `dist/` with a rewrite to `index.html` for application routes.
- Use persistent storage for backend uploads. Configure the email delivery settings for collaborator sign-up codes and password recovery.

Gemini is optional and configured on the backend. Enable `CHATBOT_FREE_TIER_CONFIRMED` only after verifying the provider project's billing settings. Keep API keys in the backend environment. For OCR, install Tesseract and set `TESSERACT_CMD` for the host. Topic similarity uses a sentence-transformer model and an advisory threshold that needs validation before faculty use.

### Cloudflare Pages, Render, TiDB, and Backblaze

1. In [TiDB Cloud](https://tidbcloud.com/), choose **Create Resource → Starter → MySQL-compatible** and stay within the free quota. Choose a region near the Render service. From the instance's **Connect** dialog, record the public host, port and SQL username. Create an empty schema called `fyp_matchhub_demo` for testing. Use a database account scoped to that schema and the TLS settings in **Connect**. In **Settings → Networking**, allow your IP for setup and your Render service's outbound IP ranges for the app.
2. In the [Backblaze B2 dashboard](https://secure.backblaze.com/b2_buckets.htm), create a **Private** bucket. Note the S3 endpoint and its region. In **Application Keys**, create a Read and Write key scoped to that bucket and the `uploads/` prefix. Use the key ID and application key in Render's environment settings.
3. Push the deployment code to GitHub. In [Render](https://dashboard.render.com/), choose **New → Web Service**, select the repository and branch, and choose **Docker** and the **Free** instance type. Enter `backend` as the Root Directory, `./Dockerfile` as the Dockerfile Path, `.` as the Docker Build Context Directory, and `/health` as the Health Check Path. Leave the Docker Command blank so the image uses its default. Set these variables before deploying:

   | Render variable | Value |
   | --- | --- |
   | `ENVIRONMENT` | `production` |
   | `SECRET_KEY` | A new random secret, for example from `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
   | `FRONTEND_ORIGIN` | The exact Cloudflare Pages origin, such as `https://fyp-matchhub.pages.dev` |
   | `DATABASE_URL` | `mysql+pymysql://USER:URL_ENCODED_PASSWORD@HOST:4000/fyp_matchhub_demo?charset=utf8mb4` |
   | `DATABASE_SSL_CA` | `/etc/ssl/certs/ca-certificates.crt` |
   | `UPLOAD_BUCKET` | The private Backblaze bucket name |
   | `UPLOAD_BUCKET_ENDPOINT` | The HTTPS S3 endpoint, such as `https://s3.us-west-004.backblazeb2.com` |
   | `UPLOAD_BUCKET_REGION` | The region from the endpoint, such as `us-west-004` |
   | `UPLOAD_BUCKET_ADDRESSING_STYLE` | `path` |
   | `UPLOAD_BUCKET_ACCESS_KEY_ID` | The Backblaze application key ID |
   | `UPLOAD_BUCKET_SECRET_ACCESS_KEY` | The Backblaze application key |

   Keep credentials in Render or your local environment. Find Render's outbound ranges under the service's **Connect → Outbound** and add them to TiDB's authorized networks before allowing real users to connect. Choose the schema name in `DATABASE_URL` carefully. The Docker image uses small host mode to disable the repeating deadline job, enforce deadlines on requests, and load the bundled MiniLM model only when needed.
4. In [Cloudflare](https://dash.cloudflare.com/) open **Workers & Pages → Create application → Pages → Connect to Git**. Select the same repository and branch with the repository root, `npm run build`, and build output `dist`. Set `NODE_VERSION=22.23.4` and set `VITE_API_BASE_URL` to the Render HTTPS URL followed by `/api`. Use the generated Pages URL as `FRONTEND_ORIGIN` in Render and redeploy Render if the actual URL differs. Pages serves `index.html` for React routes when there is no top-level `404.html`.
5. Check `/health` on Render, then open `/login` on the Pages URL. Test one account per role, title review, and a private file upload and download with sample data. Check Render's memory metrics while running title review.

#### Restore an existing installation

Keep the original MySQL export and uploaded files as your local backup. Take a fresh export if local data has changed. In MySQL Workbench export **Dump Structure and Data** as a self-contained file with **Include Create Schema** unchecked. From `backend`, prepare a separate file outside the Git repository:

```powershell
python -m scripts.prepare_tidb_import "C:\path\original.sql" "C:\path\tidb-import.sql"
```

Restore the prepared file to an empty TiDB schema using [TiDB's MySQL client import steps](https://docs.pingcap.com/tidbcloud/import-with-mysql-cli-serverless/). Compare the table count and the results of `SELECT role, COUNT(*) FROM users GROUP BY role;` with the original. Copy approved files into an empty private Backblaze bucket before the app starts writing to it. Set that bucket's variables in a dedicated PowerShell session for the copy, then run `python -m scripts.copy_uploads_to_bucket --source ./uploads` for a dry run. Add `--apply` to copy. If only some files are approved, use a private source folder that mirrors the upload directory layout and contains those files.

Update Render to use the restored schema and its private bucket together. The migration preserves regular accounts' password hashes and maps saved Windows paths to their corresponding bucket objects. Verify sign-in and file access after redeploying. Production continues to reject the built-in demo passwords.

#### Account emails on Render

Render Free blocks the SMTP ports used by Gmail. For password reset and new collaborator verification codes, configure `BREVO_API_KEY` and `BREVO_FROM_EMAIL` with a [verified Brevo sender](https://help.brevo.com/hc/en-us/articles/35852083084178-Domain-setup-for-better-email-deliverability) and test delivery to a sample address before sharing the site. Existing account login works independently of email delivery.

## License

All rights reserved.
