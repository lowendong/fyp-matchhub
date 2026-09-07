# FYP MatchHub - React.js Interface

This is a React.js + JavaScript interface for the **Centralized FYP Allocation and Automated Matching System**.

It includes professional UI screens for:

- Public landing page
- Login, sign up, and reset password screens
- Student dashboard
- Browse FYP titles
- Rank project preferences
- Student profile and document upload
- Student-proposed title submission
- Application status tracking
- Lecturer dashboard
- Lecturer FYP title management
- Student applicant review
- Suggested allocation / matching result page
- Coordinator dashboard
- Coordinator title review and duplicate-check screen
- Deadline management
- Collaborator proposal review
- Messages and notifications
- FYP chatbot assistant UI
- Admin user account and system record screens

## Important

The current interface uses local sample data from `src/data/mockData.js`.
No backend, database, AI model, or real authentication is connected yet.

## How to run

Open PowerShell or Command Prompt in your project folder:

```bash
cd "C:\UM\Year 3 Sem 1\WIA3002 Academic Project I\fyp-react-ui"
npm install
npm run dev
```

Then open the local URL shown in the terminal, usually:

```bash
http://127.0.0.1:5173/
```

## Recommended folder usage

Copy all files from this zip into:

```bash
C:\UM\Year 3 Sem 1\WIA3002 Academic Project I\fyp-react-ui
```

If that folder already contains old files, back it up first or replace it with this version.

## Next development step

After the UI is confirmed, connect backend APIs for:

- Authentication
- User roles
- FYP title CRUD
- Student profile and document upload
- AI extraction results
- Suitability analysis
- Matching algorithm
- Coordinator review
- Messages and notifications
