# Student and collaborator Q&A chatbot

The React Q&A screen now calls the authenticated FastAPI backend. It sends a
bounded snapshot of the current student's FYP records and the last four Gemini
exchanges to Gemini. Collaborator chat uses a guide to Progress Tracking, Template,
and Messages and does not retrieve private project or student records. Successful
questions and answers are saved in `chatbot_turns`;
the UI displays the latest 50 exchanges. The table is created on backend startup
using the existing SQLAlchemy startup process, on either MySQL or SQLite.

## Activate Gemini without enabling paid usage

1. Open [Google AI Studio API keys](https://aistudio.google.com/api-keys).
2. Create or select a key whose project is on the **Free** plan. Keep Cloud Billing
   disabled for that project. A key is not inherently free: its project's billing
   status determines the tier. Do not enable billing or upgrade for this chatbot.
3. In `backend/.env`, add the following (never put the key in React or a `VITE_` variable):

   ```dotenv
   CHATBOT_GEMINI_API_KEY="your-free-plan-key"
   CHATBOT_MODEL="gemini-3.5-flash-lite"
   GEMINI_MODEL="gemini-3.5-flash-lite"
   CHATBOT_FREE_TIER_CONFIRMED=true
   CHATBOT_TIMEOUT_SECONDS=40
   ```

   Q&A and document extraction use `CHATBOT_GEMINI_API_KEY` when set, or
   `GEMINI_API_KEY` when it is blank. Both require the Free-plan confirmation
   and Gemini 3.5 Flash-Lite. Document extraction uses local rules when Gemini
   is disabled or unavailable.
4. Restart the backend from the `backend` directory:

   ```powershell
   .\venv311\Scripts\python.exe -m uvicorn app.main:app --reload
   ```

5. Start the frontend with `npm run dev`, sign in as a student or collaborator, open Q&A Chatbot
   Agent, and ask a question. If the screen was already open, click **Check again**.

No paid provider fallback, automatic retry, web search, file API or embedding API
is used. Quota exhaustion is displayed as an error; the question stays available
for a manual retry. The integration is disabled by default until the operator
confirms the Free plan. **The confirmation flag cannot verify or enforce Google's
billing settings.** If someone enables billing later, API requests can incur
charges; disable chatbot confirmation before changing the project's billing.

Google currently lists Gemini 3.5 Flash-Lite text generation
with free-tier input/output. Availability and quotas depend on Google and the
project; consult [pricing](https://ai.google.dev/gemini-api/docs/pricing) and
[billing](https://ai.google.dev/gemini-api/docs/billing). No fixed quota is promised.
Google's pricing page says free-tier content may be used to improve its products.
Use demonstration data for this prototype; review Google's terms before using
real student data. The UI discloses that messages and selected records go to Gemini.

Gemini 2.5 Flash-Lite was rejected for this project's key as unavailable to new
users, so the default uses Google's supported replacement, Gemini 3.5 Flash-Lite.
For diagnostics, run `python scripts/check_chatbot.py` from `backend` (model listing
only). Add `--smoke` to send one generic test question with no student records.

## API

All endpoints require the existing Bearer JWT and a student or collaborator account.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/chatbot/status` | Local configuration readiness, no provider call |
| GET | `/api/chatbot/history` | Current user's latest 50 successful exchanges |
| POST | `/api/chatbot/ask` | `{ "question": "How do I rank my FYP titles?" }` |

Questions are trimmed and limited to 2,000 characters. Extra request fields such
as `student_id`, `history`, `model` or `system` are rejected. Only the authenticated
student's profile, rankings, own proposals, active allocation, document types and
statuses are loaded alongside coordinator deadlines and approved titles visible
to students.
Names, email, matric number, CGPA, document text and file paths are omitted from
the automatically retrieved context. User-entered text may still contain them.
Direct questions about the user's own name are answered from the signed-in
account's saved profile or sign-up name. These replies are saved in local chat
history and excluded from the conversation sent to Gemini.

The chatbot explains procedures using a maintained application guide, not a copy
of uploaded documents. It does not execute generated SQL, tools or mutations.
For title recommendations, the backend shortlists up to five approved titles
with places available in the student's department, using the Projects suitability
engine. Gemini selects up to three and explains how they fit the student's profile.
The backend displays the selected titles and scores directly from the shortlist.
Update the guide in `app/services/chatbot.py` when application rules change.

Failures do not create partial conversation rows or expose provider response bodies
or credentials. At most one question per user and three overall are in flight
per backend worker. For deployment with multiple workers, add a shared limiter.
History persists until deleted through database administration; no deletion UI or
retention job is included. Requests already sent may finish after leaving the page.

## Checks

```powershell
# From backend, using a working Python environment with requirements-dev installed:
python -m unittest discover -s tests -p test_chatbot.py -v
# From the repository root:
npm run build
```

Tests use a temporary in-memory database and mock Gemini. They never use a real
key, contact Google, or incur API usage. A live Gemini smoke test requires a key
whose Free-plan billing status has been verified first.
