# Collaborator approval workflow

The initial invitation and agreement happen outside the website.

1. Student opens **Collaborator** (/student/collaborator) after receiving a confirmed project. They enter the agreed person's name, email, optional organisation, and confirm consent.
2. Coordinator opens **Collaborators** (/coordinator/collaborators) and confirms each approval, rejection, or removal of approval. **Approve All** confirms all pending requests in the current list across every page in one operation.
3. For a new account, the approved person opens **Sign Up**, selects **Collaborator**, requests an email code, and chooses their own password. Approval alone is not a password.
4. A person who already has an active collaborator account uses their existing login. An internal lecturer uses their existing Lecturer login and **Collaboration** tab. Accounts are never recreated or assigned another global role.
5. Approved accounts see only linked projects, submission milestones, and student/supervisor emails. Links to assessment documents, marks, and evaluations are excluded.

One current request is stored per project. Pending requests are read-only while the coordinator reviews them. Students can correct and resubmit rejected requests. Approved requests are locked until a coordinator removes approval. Removing approval immediately removes project visibility. One collaborator account can support multiple approved projects.

The system no longer grants access from the free-text potential collaborator field. Legacy assignments without an approved request do not reveal progress. Initial invitations, signatures, and approval notification are manual; the only email added here is the user-requested signup verification code.

## Database and email

Backend startup creates the two new tables through SQLAlchemy. The equivalent additive MySQL migration is sql/collaborator_requests_mysql.sql. Existing data is not deleted.

Configure the existing SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD and SMTP_FROM_EMAIL settings. Verification codes expire after ten minutes, allow five attempts, and have a one-minute resend interval. Only a keyed digest is stored. Missing or failed SMTP delivery returns an error; codes are not logged or returned by the API.

Progress percentages measure submission completion (0/3 through 3/3); they do not measure implementation quality or awarded marks.

## Verification

Run python -m unittest discover -s tests -v from backend and npm run build from the repository root. The workflow tests mock outbound email and use an isolated SQLite database. No test emails or student records are written to the live MySQL database.
