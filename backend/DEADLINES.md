# Application rounds and activity deadlines

Pathway 1 (ranked lecturer titles) supports two rounds. Pathway 2 (student own
titles) has one student submission window and no lecturer review deadline.
Existing applications and allocations are retained. Obsolete Pathway 2 review
deadline settings are removed on backend startup.

## Coordinator setup

Restart the backend, then open **Coordinator → Deadlines**. The backend applies
an idempotent schema upgrade. Configure the actual faculty dates; the upgrade
does not invent new deadlines or move your existing dates.

Configure these linked activities:

| Linked activity | Controls |
| --- | --- |
| Student Ranking | Pathway 1: submit up to five ranked lecturer titles. Withdraw a submitted list to edit and resubmit it. |
| Student Own Title Submission | Pathway 2: submit an own proposal or eligible revision to a lecturer |
| Pathway 1 — Lecturer Approval / Rejection | Lecturer decisions on ranked-title applicants |
| Academic Project 1 or Academic Project 2 | Select Monitoring Submission, Viva Submission, or Final Report Submission |

Select **Application round** (1 or 2) for Pathway 1 activities only, then enter opening and closing times.
Each Pathway 1 lecturer decision window must start at or after its ranking
submission window closes. Pathway 1 Round 2 must start at or after the Pathway 1
Round 1 lecturer decision deadline. Pathway 2 does not have a round selector
or lecturer decision schedule.

Opening times are inclusive and closing times are exclusive. All coordinator
inputs and displayed deadline times use Malaysia time (UTC+08:00); API writes
require a timezone offset and storage uses UTC. One policy is allowed per
activity and academic-period scope, with separate rounds for Pathway 1 and
separate submission windows for each Academic Project phase.
Expand a saved row to edit its policy. For legacy Pathway 2 student submission
deadlines, the latest opening window in the scope is used as its single policy.
Earlier submission windows remain visible to coordinators as **Previous window**,
and are omitted from the student's active deadlines. Editing a legacy submission
window retains its ID. Removed lecturer review settings do not change application
content, existing decisions or reopening audit history.

In the coordinator form, select **Academic Project 1** or **Academic Project 2**
under **Linked activity**, then choose the **Submission type**. This gives six
independent opening and closing windows. Existing academic submission deadlines
remain shared across both projects and act as fallbacks for phases without a
specific deadline in the same scope. Semester/cohort policies take precedence
over defaults. Students see the applicable deadline when they switch between
phases or submission types, and the server checks it when they save a link.

**General Calendar Event** does not block actions. The coordinator page
preserves existing academic-period scope values when editing.

## Decisions and student results

Lecturers see the decision window and pending workload for Pathway 1.
The server enforces Pathway 1 deadlines using the **student's** academic-period
scope, even when the lecturer belongs to a different period. Pathway 2 proposals
can be reviewed as soon as submitted and remain pending until a lecturer makes a
decision, even after the student submission window closes. They do not expire
or receive automatic rejection from a review deadline. Approval and rejection
are final for that application. The existing profile, title approval,
department, capacity and originality checks continue to apply.

For Pathway 1, if no lecturer decision has been recorded by the closing time,
the ranked application is automatically marked **Rejected** with the reason **Decision deadline passed
without a lecturer decision.** This is an unsuccessful application, not an
approval or a claim that a lecturer manually rejected it. Decisions already made
are preserved. A background task checks every 30 seconds while the backend is
running; application/deadline reads and decision requests also settle elapsed
cutoffs before returning results. Restarting the backend catches up elapsed
cutoffs. Late approvals and rejections are refused at the cutoff itself.

Existing active project allocations are reconciled before checking expiry. A
matching unfinished or automatically rejected source application becomes
**Approved**, using the recorded allocation time. Other unfinished or
automatically rejected choices carry the assigned-project reason instead of a
false deadline-expiry reason. Allocations, supervisors, quotas, application
content and manual decisions remain unchanged. Legacy ranked allocations must
have one unambiguous source application (or an explicit round and selected
choice); later applications cannot inherit an earlier assignment. Assigned
students are excluded from automatic expiry rejection.

Approval confirms one project and supervisor and closes the student's other
pending applications with a recorded reason. Student **Status → My FYP
Application** displays actual results, decision reasons and a round selector;
it preserves earlier ranking results when the student starts Round 2. Own
proposal results appear separately without a round selector and remain visible
while viewing either ranking round.

During the related Pathway 1 lecturer review window, the supervising lecturer
can remove an assigned student and approve another eligible applicant. The
released student's source choice returns to Pending, along with choices in the
same round that were rejected automatically because of the assignment. Manual
rejections and other rounds remain unchanged. Student ranking edits stay locked
once review has started. Removal is refused at the review cutoff; an existing
assignment remains confirmed after that time. Removed allocations are retained
as inactive project history and are excluded from active places and eligibility.

## Reopening applications after an extended deadline

Extending a lecturer decision deadline keeps its published results. To allow
another review, open **Coordinator → Deadlines**, expand the relevant
**Review - Pathway 1** event, edit and save an open
decision window, then click
**Reopen expired applications**. The compact hint and confirmation show the
number of eligible applications. Confirming restores them to **Pending**; the
lecturer can refresh the applicant list and make a decision again.

Only applications rejected automatically with the saved expiry reason are
eligible. Manual rejections, approvals, assigned projects and application
content remain unchanged. A student with an assigned title, a later ranking
round or an active application through the other pathway is skipped. The
selected deadline must be the student's effective policy, including period
overrides and the Pathway 1 round. Existing schedule rules still apply; move a planned Round 2
opening later if it would overlap the extended Round 1 decision window.

Reopening is an explicit coordinator action; saving a deadline alone never
reopens applications. The operation runs under the same transaction guard as
decisions and writes, records the earlier rejection cutoff/reason and the
coordinator/time in `deadline_application_reopenings`, and leaves ranking lock
markers intact. Genuine decisions can continue to lock student ranking edits.
Repeating the action returns zero restored applications after the eligible
records have already been reopened. An unanswered reopened application is
automatically rejected again at its new cutoff.

Restart the backend once after installing this change so its existing
`create_all` startup step creates the audit table. No existing applications are
reset during installation. For a short demonstration, set a valid closing
time in the past to show automatic rejection, extend and save it into the
future, then use **Reopen expired applications** to show Pending again.

## Round 2 eligibility

Only students without an approved title or active project allocation may join
Round 2. An approval through **either** pathway blocks both further pathways.
Students unsuccessful in Pathway 1 Round 1 may join Pathway 1 Round 2 or switch
to Pathway 2 while its single submission window is open. A pending ranking
application prevents switching to own titles until the result is unsuccessful.
An active own-title application prevents simultaneous ranking applications.
Students who did not apply in Round 1 may apply in Round 2 if they have no title
and meet the other requirements.

Pathway 1 Round 2 begins for a student when an explicitly configured ranking submission
window opens, after the Round 1 prerequisites. Unscheduled Round 2 activities
stay closed. Saved Round 2 applications keep their round even if a coordinator
later changes or removes a policy. Successful students retain the round in which
their title was approved.

Pathway 1 lists approved titles with remaining capacity in the student's
programme. Up to five distinct choices remain supported, allowing fewer choices
when only a few places remain. Ranking decisions lock the affected round;
Round 1's lock does not prevent eligible Round 2 applications. Recommendations
exclude rejected/historical applications and account for places already filled.
Ranking drafts are stored separately by student and round.

Pathway 2 retains the limit of five active lecturer proposals across its single
window, including legacy applications. Eligible rejected/revision submissions
can be revised while that submission window is open. Resubmission to the same
lecturer reuses the existing proposal and records a new content version.

Students can withdraw a pending own-title application while the submission
window is open, before an approval or rejection. Withdrawal preserves its text
for editing, removes it from the lecturer's submitted-title list and frees an
active proposal slot. Resubmission reuses that application and replaces its
submission date/time with the latest submission. Withdrawn applications remain
in student history and cannot receive lecturer decisions. If all own-title
applications are inactive, the student may switch pathways subject to the
usual deadline and eligibility rules.

## Backend and upgrade notes

Stable activity IDs are `student_ranking`, `student_own_title_submission`,
`lecturer_ranking_review`. Own-proposal responses expose `can_review` and
`review_block_reason` for workflow eligibility, without a deadline policy. API payloads use
`application_round: 1 | 2` for Pathway 1; new Pathway 2 submissions use `1` internally.
The `GET /api/applications/student/application-state`
returns eligibility, active submission policies, the selected pathway and both
ranking rounds of results plus `own_proposals` across legacy storage rounds.
Ranking GET endpoints return the active round by default and accept
`?application_round=1` or `2` for history. Own-proposal GET returns the single
application's history regardless of the current ranking round. Ranked
lecturer decisions also accept an explicit round to prevent ambiguous decisions
when a student has ranked the same title twice.

Application tables gain `application_round` and `decision_reason` columns.
Ranking uniqueness becomes student/round/rank and student/round/title; proposal
uniqueness becomes student/round/lecturer. Existing IDs, data and proposal
references are preserved. MySQL uses replacement unique indexes; SQLite rebuilds
only the affected tables transactionally, preserving indexes and triggers.
Migration regression tests exercise repeated SQLite upgrades and foreign keys.
The MySQL DDL follows the existing startup migration pattern; these automated
tests do not connect to the faculty MySQL database.

Round 1 keeps the legacy no-policy behaviour until the coordinator configures
deadlines. Round 2 requires explicit scheduling. Removing a policy preserves
applications and final decisions; scoped policy removal falls back to the
default scope. Reopening a deadline alone does not undo a completed decision;
the explicit coordinator action can restore eligible expiry rejections. Policy
writes, cutoff processing and approvals share the existing transaction guard.

## Verification

```powershell
cd backend
python -m unittest discover -s tests -p 'test_*.py'
cd ..
npm run build
node backend/tests/application-rounds-browser-check.cjs
node backend/tests/lecturer-rounds-browser-check.cjs
node backend/tests/expired-applications-reopen-browser-check.cjs
```

Backend tests use isolated SQLite databases. The round browser checks intercept
all API requests and verify deadline selections, round eligibility, student and
lecturer history, action guards and mobile layouts without changing live data.
