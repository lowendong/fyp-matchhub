# Activity deadlines

The coordinator's **Deadline** page now saves submission policies for these stable
activity IDs: `lecturer_title_submission`, `student_own_title_submission`, `student_ranking`, `monitoring`, `viva`,
and `final_report`. `general` is an informational calendar event. Renaming an
event does not change the associated activity.

**Supervisor Title Submission** keeps the existing `lecturer_title_submission`
ID. **Student Own Title Submission** uses `student_own_title_submission` and controls
Pathway 2 proposals to supervisors, including rejected/revision resubmissions.
The two title activities and student ranking have independent deadline policies.

## Using the first version

1. Restart the backend so the additive schema upgrade runs, and refresh the frontend.
2. Open **Coordinator → Deadline**.
3. Use the arrow in the **Saved events** table to view an existing policy, then
   click **Edit** to enable its fields. **Save** returns the fields to read-only;
   **Cancel** restores the saved values. Only one details panel opens at a time.
   Alternatively, add an event and select its **Linked activity**.
4. Enter opening and closing times in Malaysia time, then save.

The **Add activity deadline** form has event title, linked activity, **Opening time**
and **Closing time**. The displayed labels omit the timezone suffix; inputs and
table timestamps still use Malaysia time. Expanded rows omit the generic open
message and redundant saved closing time. The
semester/cohort selector and user assignment section have been removed. New
policies use the default scope. Editing an existing event preserves its stored
scope and memberships; this UI simplification does not reset existing academic
period assignments or change which users an existing policy applies to.

Each saved event has a **Delete** button with confirmation. Only a coordinator
can delete events. Deleting removes the event and its policy, while retaining
submissions, memberships and saved allocation decisions. A deleted scoped policy
falls back to the default policy; if none exists, the activity has no time cutoff.
Existing allocation locks still apply. Deleted events stay deleted after a restart,
even if the coordinator clears the entire event list.

## Window rules

- Every input and displayed timestamp uses **MYT, UTC+08:00**. API writes require
  an explicit offset; storage and API timestamps use UTC.
- **Not open yet:** current time is before opening.
- **Open:** opening time has been reached and closing time has not.
- **Closed:** closing time has been reached. There is no separate due time or late period.
- Opening is inclusive; closing is exclusive. Opening must be before closing.
- Lecturer drafts remain available for creation, editing and deletion after the cutoff.
- General events never block actions. Overdue calendar/review events are flagged
  while authorized coordinator reviews and lecturer decisions remain available.
- If an activity has no linked policy, the existing workflow remains available.

The backend reads the persisted policy on each mutation. Student ranking creation,
replacement and withdrawal share the same enforcement. All three academic link
creation/replacement endpoints enforce their own policies. Lecturer submission of
a new title or existing draft, and deletion of a submitted title, also enforce
the policy. Submitted-title editing remains prohibited by the existing workflow.
Academic submissions do not currently expose a delete endpoint.

Pathway 2's submission endpoint checks `student_own_title_submission` before any
new proposal or revision is saved. Opening is inclusive and closing is exclusive.
Supervisor review decisions remain available after the submission window closes.
The supervisor list, details and submission form display the window; submit and
resubmit buttons follow it, including direct form URLs. Policies refresh on focus
and before submission. Existing quotas, department checks and pathway selection
rules still apply. There is no student own-proposal delete endpoint.

Student and lecturer pages show the window and personal submission status
separately. They refresh policies every 15 seconds and on window focus; clock
boundaries update each second. Backend enforcement takes effect on the next
request immediately after a coordinator saves. A failed policy fetch disables
submission controls until the policy can be checked again.

## Ranking cutoff and saved allocation decisions

Ranking submission, replacement and withdrawal close automatically at the saved
closing time. There are no manual allocation
lock or reopen controls on the Deadline page. Extending the deadline can reopen
the time window when no saved allocation decision prevents ranking changes.

Applicant analysis and explicit suggested-allocation generation calculate
recommendations without locking students' preferences. The first approval or
rejection of a ranked applicant locks the affected current period before the
decision commits. Already allocated students cannot change rankings.

Historical scope markers left by the removed manual button only override the
deadline when the affected scope contains a saved ranked-applicant decision,
review timestamp, or confirmed ranking allocation (including inactive
allocations). An old marker without such records is ignored. This removal does
not delete rankings, decisions, allocations or deadline dates.

Moving a student out of a period with a saved allocation decision is prohibited.
A future academic-period rollover needs an explicit archival/reset workflow;
creating a new label must not silently unlock an existing application.

Policy saves/deletions, membership changes, student mutations and allocation decisions use
a shared transaction guard so a concurrent policy save or allocation decision
cannot race a ranking withdrawal. MySQL uses the existing READ COMMITTED
configuration; SQLite uses the same guard's write lock.

## Existing data

The startup migration adds columns/tables without deleting events or changing
their original `deadline_date`. A single event with the exact built-in name
**Lecturer Title Submission** or **Student Ranking Deadline** is linked to its
activity. Duplicate built-in names and custom names remain informational until
the coordinator links one. There is no runtime title keyword matching.

Converted date-only deadlines retain their previous full-day Malaysia cutoff:
the closing timestamp is midnight at the start of the following Malaysia day.
Opening defaults to a past timestamp for these legacy policies. Review events
remain informational. Existing past dates therefore remain past deadlines;
the coordinator should set the actual current academic period's dates.

The closing-only upgrade preserves existing final closing timestamps. An old
calendar event with only a due timestamp uses that timestamp as its calendar
closing time. The retired due/late columns are kept for migration compatibility;
they are absent from the API and never used for policy enforcement. Saving a
policy retires those values so a cleared calendar time stays cleared on restart.
API requests containing the removed fields are rejected.

The migration is exercised with SQLite. MySQL-compatible DDL follows the existing
startup migration pattern, but this change's automated tests do not connect to
the faculty MySQL database.

Individual extensions, deadline-change history and scheduled reminders are
follow-up features and are not part of this first version.

## Verification

```powershell
cd backend
python -m unittest discover -s tests -p 'test_*.py'
cd ..
npm run build
node backend/tests/deadline-policy-browser-check.cjs
```

The backend tests use isolated SQLite databases and check cutoff boundaries,
coordinator saves, ranking withdrawal, activity identity, period isolation,
draft exceptions, allocation locks, deletion/fallback, authorization and legacy preservation.
The browser check intercepts every API request and verifies collapsed event rows,
arrow expansion, creation, editing, confirmed/cancelled deletion,
preservation of existing deadline scope, MYT in a browser using another timezone, report controls,
ranking controls, lecturer drafts and mobile layout. It never writes live data.
