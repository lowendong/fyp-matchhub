// UI verification with all API requests intercepted; never changes live faculty data.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const port = Number(process.env.DEADLINE_CHECK_PORT || 5197);
const base = `http://127.0.0.1:${port}`;
const output = process.env.DEADLINE_CHECK_OUTPUT || 'tmp/deadline-browser';
const academicTypes = { monitoring: 'Monitoring Session', viva: 'Viva Session', final_report: 'Final Report Submission' };
const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
const myInput = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 19).replace(/:00$/, '');
const users = {
  coordinator: { id: 1, role: 'coordinator', first_name: 'Coordinator', last_name: 'Test' },
  student: { id: 2, role: 'student', first_name: 'Student', last_name: 'Test' },
  lecturer: { id: 3, role: 'lecturer', first_name: 'Lecturer', last_name: 'Test' },
};
const events = [
  { id: 1, title: 'Preference choices', activity_id: 'student_ranking' },
  { id: 2, title: 'Final Report Submission', activity_id: 'final_report' },
  { id: 3, title: 'Lecturer Title Submission', activity_id: 'lecturer_title_submission' },
].map(row => ({ ...row, academic_period_id: null, opens_at: at(-24), closes_at: at(24),
  deadline_date: null, created_at: at(-48), updated_at: at(-24), allocation_locked: false }));
events[2].closes_at = at(-1);
events[1].academic_period_id = 1; // An existing scoped deadline must retain its saved scope on edit.
let rankings = [{ id: 1, rank_position: 1, fyp_title_id: 11, project_title: 'Testing project', submitted_at: at(-2) }];
const submissions = { monitoring: null, viva: null, final_report: { id: 1, submission_type: 'final_report', link_url: 'https://example.test/report', updated_at: at(-2) } };
const ownProposals = [{ id: 200, student_id: 2, student_name: 'Student Test', lecturer_user_id: 3,
  lecturer_name: 'Lecturer Test', title: 'A rejected student topic', status: 'Rejected', submitted_at: at(-2),
  description: 'A student proposed project.', outcome: 'An evaluated prototype.' }];
function proposalLecturers() {
  return [3, 4].map(id => ({ id, name: id === 3 ? 'Lecturer Test' : 'Second Supervisor', initials: 'ST',
    email: `supervisor${id}@example.test`, field: 'Software Engineering', department: 'Department of Software Engineering',
    proposal_quota: 2, accepted_scope: 'Software systems', expected_level: 'An evaluated prototype',
    submissions: ownProposals.filter(item => item.lecturer_user_id === id),
    own_submission: ownProposals.find(item => item.lecturer_user_id === id) || null,
  }));
}
const writes = [], errors = [], dialogs = [];
let nextEventId = 4, failNextDelete = false, ownPathwayTest = false;

function state(event) {
  const now = Date.now();
  const status = event.activity_id === 'general' ? 'Informational' : event.allocation_locked || now >= Date.parse(event.closes_at) ? 'Closed'
    : now < Date.parse(event.opens_at) ? 'Not open yet' : 'Open';
  return { ...event, application_round: event.application_round || 1, status, can_submit: status === 'Open' || status === 'Informational',
    reason: event.allocation_locked ? 'Allocation has started; rankings are locked.' : status === 'Closed' ? 'The closing time has been reached.' : 'Saved policy applies.' };
}
function policies() {
  const result = Object.fromEntries(events.filter(event => !event.project_phase).map(event => [event.activity_id, state(event)]));
  for (const activity_id of ['student_ranking', 'student_own_title_submission', 'monitoring', 'viva', 'final_report', 'lecturer_title_submission']) {
    if (!result[activity_id]) result[activity_id] = {
      activity_id, application_round: 1, status: 'Open', can_submit: true, reason: 'No activity deadline configured.', allocation_locked: false,
    };
  }
  const academicProjects = Object.fromEntries([1, 2].map(phase => [phase, Object.fromEntries(Object.keys(academicTypes).map(kind => {
    const saved = events.find(event => event.activity_id === kind && event.project_phase === phase);
    return [kind, saved ? state(saved) : result[kind]];
  }))]));
  return { ...result, ...academicProjects[1], academic_projects: academicProjects };
}
function submissionState() {
  return { project: { id: 10, project_title: 'Testing project' }, submissions,
    results: { monitoring: { panel_1: null, panel_2: null }, viva: { panel_1: null, panel_2: null } }, policies: policies() };
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject); server.once('exit', code => reject(Error(`Preview exited ${code}`)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function pageFor(role) {
      // A non-Malaysia browser timezone verifies that inputs and labels still use MYT.
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'America/Los_Angeles' });
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'deadline-ui-test');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, users[role]);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', async route => {
        const request = route.request(), url = new URL(request.url()).pathname;
        const method = request.method();
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) writes.push({ url, method, payload: request.postDataJSON() });
        let body = [];
        if (url.endsWith('/auth/me')) body = users[role];
        else if (url.endsWith('/deadlines/policies/me')) body = policies();
        else if (/\/deadlines\/coordinator\/\d+$/.test(url)) {
          const row = events.find(event => event.id === Number(url.split('/').pop()));
          if (method === 'DELETE') {
            if (failNextDelete) {
              failNextDelete = false;
              return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Delete failed. Please try again.' }) });
            }
            events.splice(events.indexOf(row), 1);
            return route.fulfill({ status: 204 });
          }
          Object.assign(row, request.postDataJSON()); body = state(row);
        } else if (url.endsWith('/deadlines/coordinator')) {
          if (method === 'POST') {
            const row = { id: nextEventId++, ...request.postDataJSON(), created_at: at(0), updated_at: at(0), allocation_locked: false };
            events.push(row);
            return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(state(row)) });
          }
          body = events.map(state);
        }
        else if (url.endsWith('/academic-project/student/submissions')) body = submissionState();
        else if (url.includes('/academic-project/student/submissions/')) {
          const kind = url.split('/').pop();
          if (!policies()[kind].can_submit) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'Submission is closed.' }) });
          submissions[kind] = { id: 1, submission_type: kind, link_url: request.postDataJSON().link_url, updated_at: at(0) };
          body = submissionState();
        } else if (url.endsWith('/student/me/profile')) body = { programme: 'Software Engineering', submission_missing_fields: [] };
        else if (url.endsWith('/applications/student/own-proposals/lecturers')) body = proposalLecturers();
        else if (url.endsWith('/applications/student/own-proposals')) body = ownPathwayTest ? ownProposals : [];
        else if (url.endsWith('/applications/student/rankings')) {
          if (method === 'DELETE') rankings = [];
          body = method === 'DELETE' ? { deleted_count: 1 } : rankings;
        } else if (url.endsWith('/fyp-titles/student/approved')) body = [{ id: 11, title: 'Testing project', status: 'approved', lecturer_name: 'Lecturer Test', department: 'Software Engineering' }];
        else if (url.endsWith('/fyp-titles/lecturer/mine')) body = [{ id: 12, title: 'Saved title draft', status: 'draft', quota: 1, created_at: at(-24), updated_at: at(-2) }];
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      return page;
    }
    const coordinator = await pageFor('coordinator');
    coordinator.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss(); });
    await coordinator.goto(`${base}/coordinator/deadlines`, { waitUntil: 'networkidle' });
    const eventRow = id => coordinator.locator(`tbody[data-deadline-id="${id}"]`);
    async function waitForReady(button) {
      await button.waitFor({ state: 'visible' });
      await coordinator.waitForFunction(element => !element.disabled, await button.elementHandle());
      assert.equal(await coordinator.locator('.form-alert.success').count(), 0, 'Deadline actions must not show success banners.');
    }
    async function waitForSaved(id) {
      await waitForReady(coordinator.locator(`#deadline-detail-${id}`).getByRole('button', { name: 'Edit', exact: true }));
    }
    async function waitForCreated(id) {
      await eventRow(id).waitFor({ state: 'visible' });
      await waitForReady(coordinator.getByRole('button', { name: 'Add Event', exact: true }));
    }
    async function expandEvent(id) {
      const toggle = eventRow(id).locator('.deadline-toggle');
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      return coordinator.locator(`#deadline-detail-${id}`);
    }
    async function editEvent(id) {
      const details = await expandEvent(id);
      const edit = details.getByRole('button', { name: 'Edit', exact: true });
      if (await edit.count()) await edit.click();
      return details;
    }
    if (process.argv.includes('--academic-project-only')) {
      const form = coordinator.locator('.deadline-policy-page form').first();
      const linked = form.getByLabel('Linked activity');
      const type = form.getByLabel('Submission type');
      assert.equal(await type.count(), 0);
      const rows = new Map();
      for (const phase of [1, 2]) {
        for (const [kind, sessionLabel] of Object.entries(academicTypes)) {
          const title = `AP${phase} ${sessionLabel}`;
          await form.getByLabel('Event title').fill(title);
          await linked.selectOption({ label: `Academic Project ${phase}` });
          assert.deepEqual(await type.getByRole('option').allTextContents(), [
            'Select a submission type', 'Monitoring Submission', 'Viva Submission', 'Final Report Submission',
          ]);
          assert.equal(await form.getByLabel('Application round').count(), 0);
          await type.selectOption(kind);
          await form.getByLabel('Opening time').fill(myInput(at(-2)));
          await form.getByLabel('Closing time').fill(myInput(at(phase === 1 ? 2 : -1)));
          const id = nextEventId;
          await form.getByRole('button', { name: 'Add Event' }).click();
          await waitForCreated(id);
          assert.equal(writes.at(-1).payload.project_phase, phase);
          assert.equal(writes.at(-1).payload.activity_id, kind);
          assert.equal(writes.at(-1).payload.application_round, 1);
          await eventRow(id).getByText(`Academic Project ${phase}`, { exact: true }).waitFor();
          rows.set(`${phase}:${kind}`, id);
        }
      }
      const student = await pageFor('student');
      await student.goto(`${base}/student/academic-project`, { waitUntil: 'networkidle' });
      const status = student.getByRole('status', { name: 'Submission status' });
      for (const phase of [1, 2]) {
        if (phase === 2) await student.getByRole('button', { name: 'Academic Project 2', exact: true }).click();
        for (const label of Object.values(academicTypes)) {
          await student.getByRole('button', { name: label, exact: true }).click();
          await status.getByText(phase === 1 ? 'Open' : 'Closed', { exact: true }).waitFor();
          const action = student.locator('.academic-form-card').getByRole('button', { name: /^(Edit|Save)$/ });
          assert.equal(await action.isEnabled(), phase === 1);
        }
      }
      const finalReport = rows.get('2:final_report');
      const details = await editEvent(finalReport);
      assert.equal(await details.getByLabel('Linked activity').inputValue(), 'academic_project_2');
      assert.equal(await details.getByLabel('Submission type').inputValue(), 'final_report');
      await details.getByLabel('Closing time').fill(myInput(at(2)));
      await details.getByRole('button', { name: 'Save', exact: true }).click();
      await waitForSaved(finalReport);
      await student.evaluate(() => window.dispatchEvent(new Event('focus')));
      await status.getByText('Open', { exact: true }).waitFor();
      await student.getByRole('button', { name: 'Viva Session', exact: true }).click();
      await status.getByText('Closed', { exact: true }).waitFor();
      await coordinator.setViewportSize({ width: 390, height: 844 });
      assert.equal(await coordinator.evaluate(() => document.documentElement.scrollWidth), 390);
      assert.deepEqual(errors, []);
      console.log('PASS: saved all six Academic Project deadlines, switched student phases, and verified edits affect only the selected window.');
      return;
    }
    assert.equal(await coordinator.locator('.deadline-events-table tbody').count(), 3);
    assert.equal(await coordinator.locator('.deadline-event-details').count(), 0, 'Saved events must initially be collapsed.');
    assert.equal(await coordinator.getByRole('button', { name: /^Delete / }).count(), 3);
    await coordinator.screenshot({ path: `${output}/coordinator-collapsed-table.png`, fullPage: true });
    await eventRow(1).locator('.deadline-toggle').focus();
    await eventRow(1).locator('.deadline-toggle').press('Enter');
    const rankingCard = await expandEvent(1);
    await rankingCard.getByLabel('Closing time', { exact: true }).waitFor();
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).inputValue(), myInput(events[0].closes_at));
    assert.equal(await rankingCard.getByLabel('Linked activity', { exact: true }).inputValue(), 'student_ranking');
    assert.equal(await coordinator.getByLabel('Due time (MYT)', { exact: true }).count(), 0);
    assert.equal(await coordinator.getByLabel('Late-submission policy', { exact: true }).count(), 0);
    await coordinator.getByRole('heading', { name: 'Add activity deadline', exact: true }).waitFor();
    assert.equal(await coordinator.getByText('Submissions are open.', { exact: true }).count(), 0);
    assert.equal(await coordinator.getByText(/^Saved closing time:/).count(), 0);
    assert.equal(await rankingCard.getByLabel('Linked activity').getByRole('option', { name: 'Supervisor Title Submission', exact: true }).getAttribute('value'), 'lecturer_title_submission');
    assert.equal(await rankingCard.getByLabel('Linked activity').getByRole('option', { name: 'Lecturer Title Submission', exact: true }).count(), 0);
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).isDisabled(), true);
    assert.equal(await rankingCard.getByRole('button', { name: 'Save', exact: true }).count(), 0);
    assert.equal(await rankingCard.locator('input, select').evaluateAll(fields => fields.every(field => field.disabled)), true,
      'Expanding an event must leave every field read-only.');
    const writesBeforeEdit = writes.length;
    const originalTitle = await rankingCard.getByLabel('Event title', { exact: true }).inputValue();
    const originalClosing = await rankingCard.getByLabel('Closing time', { exact: true }).inputValue();
    await editEvent(1);
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).isEnabled(), true);
    await rankingCard.getByLabel('Event title', { exact: true }).fill('Unsaved title');
    await rankingCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(-1)));
    await rankingCard.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await rankingCard.getByLabel('Event title', { exact: true }).inputValue(), originalTitle);
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).inputValue(), originalClosing);
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).isDisabled(), true);
    assert.equal(writes.length, writesBeforeEdit, 'Edit and Cancel must not write a deadline.');
    await editEvent(1);

    await rankingCard.getByLabel('Event title', { exact: true }).fill('Renamed preference deadline');
    await rankingCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(-1)));
    await rankingCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(1);
    const savedRanking = writes.find(write => write.url.endsWith('/deadlines/coordinator/1'));
    assert.equal(savedRanking.payload.activity_id, 'student_ranking');
    assert.match(savedRanking.payload.closes_at, /\+08:00$/);
    assert.equal('due_at' in savedRanking.payload, false);
    assert.equal('late_policy' in savedRanking.payload, false);
    assert.equal(await rankingCard.getByLabel('Closing time', { exact: true }).isDisabled(), true, 'Saving must restore read-only mode.');
    assert.equal(await rankingCard.getByRole('button', { name: 'Edit', exact: true }).count(), 1);
    await coordinator.screenshot({ path: `${output}/coordinator-desktop.png`, fullPage: true });

    const student = await pageFor('student');
    await student.goto(`${base}/student/academic-project`, { waitUntil: 'networkidle' });
    await student.getByRole('button', { name: 'Final Report Submission', exact: true }).click();
    const editSubmission = student.getByRole('button', { name: 'Edit', exact: true });
    const submissionStatus = student.getByRole('status', { name: 'Submission status' });
    assert.equal(await editSubmission.isEnabled(), true);
    const reportCard = await expandEvent(2);
    assert.equal(await coordinator.locator('.deadline-event-details').count(), 1, 'Opening another event must collapse the previous form.');
    assert.equal(await eventRow(1).locator('.deadline-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await reportCard.getByLabel('Closing time', { exact: true }).isDisabled(), true);
    await editEvent(2);
    await reportCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(-1)));
    await reportCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(2);
    const savedReport = writes.find(write => write.url.endsWith('/deadlines/coordinator/2'));
    assert.equal(savedReport.payload.academic_period_id, 1, 'Editing a deadline must retain its existing scope.');
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await submissionStatus.getByText('Closed', { exact: true }).waitFor();
    assert.equal(await editSubmission.isDisabled(), true);
    assert.equal(await student.locator('.deadline-submission-status').count(), 0);
    await student.screenshot({ path: `${output}/student-closed-report.png`, fullPage: true });
    await editEvent(2);
    await reportCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(2)));
    await reportCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(2);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await submissionStatus.getByText('Open', { exact: true }).waitFor();
    assert.match(await student.locator('.activity-deadline-hint .deadline-hint-time').innerText(), /^Deadline\s/);
    assert.equal(await student.locator('.activity-deadline-hint .deadline-hint-time time').getAttribute('datetime'), events[1].closes_at);
    assert.doesNotMatch(await student.locator('.activity-deadline-hint .deadline-hint-time time').innerText(), /MYT/);
    assert.match(await student.locator('.activity-deadline-hint .deadline-hint-time time').getAttribute('title'), /MYT \(UTC\+08:00\)$/);
    assert.equal(await editSubmission.isEnabled(), true);

    await student.goto(`${base}/student/application/ranking`, { waitUntil: 'networkidle' });
    await student.getByRole('button', { name: 'Withdraw', exact: true }).waitFor();
    assert.equal(await student.getByRole('button', { name: 'Withdraw', exact: true }).isDisabled(), true);
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).count(), 0);
    assert.equal(await student.getByRole('button', { name: 'Save Draft', exact: true }).count(), 0);
    await student.screenshot({ path: `${output}/student-closed-ranking.png`, fullPage: true });

    const renamedRankingCard = await editEvent(1);
    await renamedRankingCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(2)));
    await renamedRankingCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(1);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.getByRole('button', { name: 'Withdraw', exact: true }).waitFor({ state: 'visible' });
    await student.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === 'Withdraw').disabled);
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).count(), 0);
    assert.equal(await coordinator.getByRole('button', { name: /Start allocation|Reopen rankings/ }).count(), 0);
    assert.equal(await renamedRankingCard.getByRole('button').count(), 1);
    assert.equal(await renamedRankingCard.getByRole('button', { name: 'Edit', exact: true }).isEnabled(), true);
    assert.equal(await renamedRankingCard.getByRole('button', { name: 'Save', exact: true }).count(), 0);
    // A saved lecturer decision still reports an allocation lock; there are no manual controls for it.
    events[0].allocation_locked = true;
    await coordinator.reload({ waitUntil: 'networkidle' });
    await expandEvent(1);
    await renamedRankingCard.locator('.badge').filter({ hasText: 'Closed' }).waitFor();
    assert.equal(await coordinator.getByRole('button', { name: /Start allocation|Reopen rankings/ }).count(), 0);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Withdraw' && button.disabled));
    assert.equal(await student.getByRole('button', { name: 'Withdraw', exact: true }).isDisabled(), true);
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).count(), 0);
    await renamedRankingCard.screenshot({ path: `${output}/ranking-deadline-expanded.png` });

    const lecturer = await pageFor('lecturer');
    await lecturer.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await lecturer.locator('.lecturer-title-list-actions .badge').filter({ hasText: 'Closed' }).waitFor();
    await lecturer.locator('.lecturer-title-list-actions').screenshot({ path: `${output}/lecturer-closed-title-list-actions.png` });
    await lecturer.setViewportSize({ width: 390, height: 844 });
    await lecturer.locator('.lecturer-title-list-actions').screenshot({ path: `${output}/lecturer-title-list-actions-mobile.png` });
    await lecturer.setViewportSize({ width: 1440, height: 1000 });
    await lecturer.getByRole('button', { name: 'Saved title draft', exact: true }).click();
    assert.equal(await lecturer.locator('.activity-deadline-notice').count(), 0);
    assert.equal(await lecturer.getByRole('button', { name: 'Save Draft', exact: true }).isEnabled(), true);
    assert.equal(await lecturer.locator('.sticky-actions .primary-btn').isDisabled(), true);
    await lecturer.locator('.lecturer-title-form-footer').screenshot({ path: `${output}/lecturer-title-form-footer.png` });
    await lecturer.setViewportSize({ width: 390, height: 844 });
    await lecturer.locator('.lecturer-title-form-footer').screenshot({ path: `${output}/lecturer-title-form-footer-mobile.png` });

    // Coordinator settings govern Pathway 2, including revisions and direct form URLs.
    const createForm = coordinator.locator('.deadline-policy-page .card').first();
    await createForm.getByLabel('Event title', { exact: true }).fill('Pathway 2 deadline');
    await createForm.getByLabel('Linked activity', { exact: true }).selectOption('student_own_title_submission');
    await createForm.getByLabel('Opening time', { exact: true }).fill(myInput(at(-24)));
    await createForm.getByLabel('Closing time', { exact: true }).fill(myInput(at(24)));
    await createForm.getByRole('button', { name: 'Add Event', exact: true }).click();
    await waitForCreated(4);
    const ownDeadlineCard = await expandEvent(4);
    rankings = [];
    ownPathwayTest = true;
    await student.goto(`${base}/student/application/proposal/supervisors/3`, { waitUntil: 'networkidle' });
    await student.locator('.activity-deadline-notice .badge').filter({ hasText: /^Open$/ }).waitFor();
    assert.equal(await student.getByRole('button', { name: '+ Resubmit', exact: true }).isEnabled(), true);
    assert.equal(await student.getByText('Submissions are open.', { exact: true }).count(), 0);
    await editEvent(4);
    await ownDeadlineCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(-1)));
    await ownDeadlineCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(4);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.locator('.activity-deadline-notice .badge').filter({ hasText: 'Closed' }).waitFor();
    assert.equal(await student.getByRole('button', { name: '+ Resubmit', exact: true }).isDisabled(), true);
    await student.goto(`${base}/student/application/proposal/supervisors/4`, { waitUntil: 'networkidle' });
    assert.equal(await student.getByRole('button', { name: '+ Submit', exact: true }).isDisabled(), true);
    await student.goto(`${base}/student/application/proposal/supervisors/4/submit`, { waitUntil: 'networkidle' });
    await student.getByLabel('Project title', { exact: true }).fill('New own FYP topic');
    await student.getByLabel('Project description', { exact: true }).fill('A student proposed software system.');
    await student.getByLabel('Expected outcome', { exact: true }).fill('An evaluated prototype.');
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).isDisabled(), true);
    await student.screenshot({ path: `${output}/student-closed-own-title.png`, fullPage: true });
    await editEvent(4);
    await ownDeadlineCard.getByLabel('Closing time', { exact: true }).fill(myInput(at(2)));
    await ownDeadlineCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(4);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.locator('.activity-deadline-notice .badge').filter({ hasText: /^Open$/ }).waitFor();
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).isEnabled(), true);
    assert.equal(await student.getByLabel('Project title', { exact: true }).inputValue(), 'New own FYP topic', 'Deadline refresh must preserve form edits.');
    await editEvent(4);
    await ownDeadlineCard.getByLabel('Opening time', { exact: true }).fill(myInput(at(1)));
    await ownDeadlineCard.getByRole('button', { name: 'Save', exact: true }).click();
    await waitForSaved(4);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.locator('.activity-deadline-notice .badge').filter({ hasText: 'Upcoming' }).waitFor();
    assert.equal(await student.getByRole('button', { name: 'Submit', exact: true }).isDisabled(), true);

    // New events join the compact list; deletion skips confirmation and failures keep the row.
    await createForm.getByLabel('Event title', { exact: true }).fill('Calendar event to delete');
    await createForm.getByLabel('Closing time', { exact: true }).fill(myInput(at(48)));
    await createForm.getByRole('button', { name: 'Add Event', exact: true }).click();
    await waitForCreated(5);
    assert.equal(await eventRow(5).count(), 1);
    assert.equal(await eventRow(5).locator('.deadline-toggle').getAttribute('aria-expanded'), 'false');
    const createdCard = await expandEvent(5);
    assert.equal(await createdCard.getByLabel('Event title', { exact: true }).inputValue(), 'Calendar event to delete');
    assert.equal(await createdCard.getByLabel('Opening time', { exact: true }).isDisabled(), true);
    failNextDelete = true;
    await eventRow(5).getByRole('button', { name: 'Delete Calendar event to delete', exact: true }).click();
    await coordinator.getByRole('alert').filter({ hasText: 'Delete failed. Please try again.' }).waitFor();
    assert.equal(await eventRow(5).count(), 1, 'Failed deletion must keep the event and edit form.');
    await eventRow(5).getByRole('button', { name: 'Delete Calendar event to delete', exact: true }).click();
    await eventRow(5).waitFor({ state: 'hidden' });
    await waitForReady(createForm.getByRole('button', { name: 'Add Event', exact: true }));
    assert.deepEqual(dialogs, [], 'Deadline actions must not open browser dialogs.');
    assert.equal(await coordinator.getByText('Event deleted.', { exact: true }).count(), 0);
    assert.equal(await eventRow(5).count(), 0);
    assert.equal(await coordinator.locator('.deadline-event-details').count(), 0);
    await coordinator.reload({ waitUntil: 'networkidle' });
    assert.equal(await eventRow(5).count(), 0, 'Deleted events must not return on reload.');
    assert.equal(await coordinator.locator('.deadline-events-table tbody').count(), 4);

    await coordinator.setViewportSize({ width: 390, height: 844 });
    await coordinator.screenshot({ path: `${output}/coordinator-mobile-collapsed.png`, fullPage: true });
    assert.equal(await eventRow(1).locator('.deadline-event-row').evaluate(row => row.getBoundingClientRect().height < 110), true,
      'Mobile event rows must remain compact with readable titles.');
    await expandEvent(1);
    await coordinator.screenshot({ path: `${output}/coordinator-mobile.png`, fullPage: true });
    assert.equal(await coordinator.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Deadline page must not overflow mobile width.');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, checks: ['saved events read-only until Edit', 'Cancel restores values without a request', 'Save returns to read-only mode', 'requested deadline wording', 'new own-title activity option', 'coordinator close disables own-title submission and resubmission', 'direct Pathway 2 form enforces closure', 'deadline extension re-enables own-title submit', 'future opening blocks own-title submit', 'deadline refresh preserves proposal edits', 'collapsed event table', 'keyboard arrow expansion', 'one edit form at a time', 'new events join the list', 'no deadline confirmation or success messages', 'failed deletion keeps the event', 'immediate deletion persists on reload', 'MYT inputs in a non-MY browser', 'closing-only forms without due or late-policy controls', 'stable activity on rename', 'editing preserves existing deadline scope', 'coordinator change disables report replacement', 'closing time extension re-enables report action', 'closed ranking disables submit and withdraw', 'deadline extension re-enables ranking actions', 'manual allocation buttons removed', 'saved allocation decisions still lock ranking actions', 'lecturer drafts remain editable', 'mobile layout'], screenshots: output, writes: writes.length }, null, 2));
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
