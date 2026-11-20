// Isolated UI fixtures: every API call is intercepted; no real accounts or data change.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const port = Number(process.env.APP_DIALOG_CHECK_PORT || 5201);
const base = `http://127.0.0.1:${port}`;
const output = process.env.APP_DIALOG_CHECK_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-app-dialogs-'));
const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
const policy = activity => ({ activity_id: activity, application_round: 1, status: 'Open', can_submit: true,
  opens_at: at(-24), closes_at: at(24), allocation_locked: false, reason: 'Submissions are open.' });
const policies = { lecturer_title_submission: policy('lecturer_title_submission'),
  student_ranking: policy('student_ranking'), student_own_title_submission: policy('student_own_title_submission') };
const users = { lecturer: { id: 3, role: 'lecturer', first_name: 'Lecturer', last_name: 'Test' },
  student: { id: 2, role: 'student', first_name: 'Student', last_name: 'Test' } };
const fixtureTitle = { id: 101, lecturer_user_id: 3, title: 'Dialog verification project', status: 'pending',
  quota: 1, allocated_count: 0, applicant_count: 0, student_names: [], updated_at: at(-2), submitted_at: at(-2),
  required_skills: 'Web development', preferred_skills: 'UI design', potential_collaborator: 'Faculty',
  tools: 'Python', prerequisite_courses: 'Databases', description: 'Build a timetable planner.', expected_outcome: 'A tested prototype.' };
let titles = [fixtureTitle];
const approvedTitles = [
  { id: 11, title: 'Testing student project', department: 'Software Engineering', quota: 1, allocated_count: 0, lecturer_name: 'Lecturer Test' },
  { id: 12, title: 'Full student project', department: 'Software Engineering', quota: 1, allocated_count: 1, lecturer_name: 'Lecturer Test' },
  { id: 13, title: 'Replacement student project', department: 'Software Engineering', quota: 1, allocated_count: 0, lecturer_name: 'Lecturer Test' },
];
let rankings = [{ id: 1, rank_position: 1, fyp_title_id: 11, application_round: 1,
  project_title: approvedTitles[0].title, submitted_at: at(-2), review_status: 'Pending' },
{ id: 2, rank_position: 2, fyp_title_id: 12, application_round: 1,
  project_title: approvedTitles[1].title, submitted_at: at(-2), review_status: 'Pending' }];
let failNextSave = false;
const writes = [], errors = [], nativeDialogs = [], screenshots = [];

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      let stderr = '';
      server.stderr.on('data', data => { stderr += data.toString(); });
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited ${code}: ${stderr}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function pageFor(role) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'app-dialog-test');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, users[role]);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('dialog', async dialog => { nativeDialogs.push({ type: dialog.type(), message: dialog.message() }); await dialog.dismiss(); });
      await page.route('**/api/**', async route => {
        const request = route.request(), endpoint = new URL(request.url()).pathname, method = request.method();
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) writes.push({ role, endpoint, method, payload: request.postDataJSON() });
        let body = [];
        if (endpoint.endsWith('/auth/me')) body = users[role];
        else if (endpoint.endsWith('/deadlines/policies/me')) body = { ...policies, student_ranking: { ...policies.student_ranking, has_submission: rankings.length > 0 } };
        else if (endpoint.endsWith('/fyp-titles/lecturer/mine')) body = titles;
        else if (endpoint.endsWith('/fyp-titles/lecturer') && method === 'POST') {
          if (failNextSave) {
            failNextSave = false;
            return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Draft service temporarily unavailable.' }) });
          }
          body = { id: 102, ...request.postDataJSON(), status: 'draft', updated_at: at(0), allocated_count: 0 };
          titles.push(body);
        } else if (endpoint.endsWith(`/fyp-titles/lecturer/${fixtureTitle.id}/return-to-draft`) && method === 'PATCH') {
          const title = titles.find(item => item.id === fixtureTitle.id);
          body = Object.assign(title, { status: 'draft', submitted_at: null, updated_at: at(0) });
        } else if (endpoint.endsWith(`/fyp-titles/lecturer/${fixtureTitle.id}`) && method === 'PUT') {
          const title = titles.find(item => item.id === fixtureTitle.id);
          assert.equal(title.status, 'draft');
          const payload = request.postDataJSON();
          assert.equal(payload.submit, true);
          body = Object.assign(title, payload, { status: 'pending', submitted_at: at(0) });
        } else if (/\/fyp-titles\/lecturer\/\d+$/.test(endpoint) && method === 'DELETE') {
          titles = titles.filter(title => title.id !== Number(endpoint.split('/').pop()));
          return route.fulfill({ status: 204 });
        } else if (endpoint.endsWith('/student/me/profile')) body = { programme: 'Software Engineering', submission_missing_fields: [] };
        else if (endpoint.endsWith('/fyp-titles/student/approved')) body = approvedTitles;
        else if (endpoint.endsWith('/fyp-titles/student/titles/11')) body = approvedTitles[0];
        else if (endpoint.endsWith('/applications/student/rankings')) {
          if (method === 'DELETE') {
            body = { deleted_count: rankings.length, rankings };
            rankings = [];
          } else if (method === 'POST') {
            assert.equal(rankings.length, 0);
            rankings = request.postDataJSON().ranked_title_ids.map((id, index) => ({
              id: index + 1, rank_position: index + 1, fyp_title_id: id, application_round: 1,
              project_title: approvedTitles.find(title => title.id === id).title, submitted_at: at(0), review_status: 'Pending',
            }));
            body = { rankings };
          } else body = rankings;
        } else if (endpoint.endsWith('/applications/student/application-state')) body = {
          application_round: 1, has_title: false, can_apply: true, selected_pathway: rankings.length ? 'ranking' : null,
          reason: 'Applications are open.', ranking_policy: policies.student_ranking, proposal_policy: policies.student_own_title_submission,
          rounds: [{ application_round: 1, rankings, proposals: [] }],
        };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      return page;
    }
    const writeCount = (role, method) => writes.filter(write => write.role === role && (!method || write.method === method)).length;
    const dialogFor = (page, message) => page.getByRole('alertdialog', { name: message, exact: true });
    async function checkGeometry(page, dialog) {
      await dialog.waitFor({ state: 'visible' });
      const box = await dialog.boundingBox(), viewport = page.viewportSize();
      assert(box && box.width > 100 && box.height > 100, 'A visible dialog should have usable dimensions.');
      assert(Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 2, 'Dialog should be horizontally centered.');
      assert(Math.abs(box.y + box.height / 2 - viewport.height / 2) <= 2, 'Dialog should be vertically centered.');
      assert(box.x >= 8 && box.x + box.width <= viewport.width - 8, 'Dialog should fit within the viewport with side spacing.');
    }
    async function checkKeyboardContainment(page, dialog) {
      assert(await dialog.evaluate(element => element.contains(document.activeElement)), 'Initial focus should be inside the dialog.');
      for (let index = 0; index < 6; index += 1) {
        await page.keyboard.press('Tab');
        assert(await dialog.evaluate(element => element.contains(document.activeElement)), `Tab should keep focus inside the modal; active element: ${await page.evaluate(() => document.activeElement?.tagName)}.`);
      }
      await page.keyboard.press('Shift+Tab');
      assert(await dialog.evaluate(element => element.contains(document.activeElement)), 'Shift+Tab should keep focus inside the modal.');
    }
    async function screenshot(page, filename) {
      const target = path.join(output, filename);
      await page.screenshot({ path: target });
      screenshots.push(target);
    }

    const lecturer = await pageFor('lecturer');
    await lecturer.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await lecturer.getByRole('button', { name: 'Create New Title', exact: true }).click();
    const submit = lecturer.getByRole('button', { name: 'Submit', exact: true });
    await submit.click();
    const titleInput = lecturer.getByLabel('Project title *', { exact: true });
    const validation = lecturer.locator('.field-error').getByText('Please enter a project title.', { exact: true });
    await validation.waitFor();
    assert.equal(await titleInput.getAttribute('aria-invalid'), 'true');
    assert.equal(await lecturer.locator('.app-message-dialog').count(), 0, 'Required fields use inline hints.');
    assert.equal(writeCount('lecturer'), 0, 'Blank-title validation must not write data.');
    await screenshot(lecturer, 'lecturer-validation-desktop.png');
    assert(await titleInput.evaluate(element => element === document.activeElement), 'Validation should focus the affected field.');

    await lecturer.getByLabel('Project title *', { exact: true }).fill('Saved dialog draft');
    await lecturer.getByRole('button', { name: 'Save Draft', exact: true }).click();
    const saved = dialogFor(lecturer, 'FYP title saved as draft.');
    await checkGeometry(lecturer, saved);
    await checkKeyboardContainment(lecturer, saved);
    assert.equal(writeCount('lecturer', 'POST'), 1, 'Saving should send one POST.');
    assert.equal(await lecturer.locator('.lecturer-create-title-page').count(), 1, 'Keep the form until success is acknowledged.');
    await screenshot(lecturer, 'lecturer-save-success.png');
    await saved.getByRole('button', { name: 'OK', exact: true }).click();
    await lecturer.getByRole('button', { name: 'Create New Title', exact: true }).waitFor();
    assert.equal(await lecturer.locator('.lecturer-create-title-page').count(), 0, 'Acknowledging success should return to the list.');

    const withdrawTitle = lecturer.getByRole('button', { name: 'Withdraw submitted title', exact: true });
    const confirmation = dialogFor(lecturer, 'Withdraw this submitted FYP title?');
    const draftTrash = lecturer.getByRole('button', { name: 'Delete draft', exact: true }).locator('svg path');
    assert.equal(await withdrawTitle.locator('svg path').getAttribute('d'), await draftTrash.getAttribute('d'));
    await withdrawTitle.click();
    await checkGeometry(lecturer, confirmation);
    assert.equal(await confirmation.getByText(fixtureTitle.title, { exact: true }).count(), 1, 'Confirmation should retain the project title as context.');
    assert(await confirmation.getByRole('button', { name: 'Cancel', exact: true }).evaluate(element => element === document.activeElement), 'Confirmation should initially focus Cancel.');
    await checkKeyboardContainment(lecturer, confirmation);
    await screenshot(lecturer, 'lecturer-withdraw-confirmation.png');
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await confirmation.waitFor({ state: 'detached' });
    assert.equal(writeCount('lecturer', 'PATCH'), 0, 'Cancel must leave the title pending.');
    assert(await withdrawTitle.evaluate(element => element === document.activeElement), 'Cancel should restore focus to the withdrawal trigger.');
    await withdrawTitle.click();
    await confirmation.waitFor({ state: 'visible' });
    await lecturer.keyboard.press('Escape');
    await confirmation.waitFor({ state: 'detached' });
    assert.equal(writeCount('lecturer', 'PATCH'), 0, 'Escape must leave the title pending.');
    await withdrawTitle.click();
    await confirmation.waitFor({ state: 'visible' });
    // Simulate a client-side route change while a confirmation is pending.
    await lecturer.evaluate(() => {
      history.pushState({ usr: null, key: 'app-dialog-route-check', idx: (history.state?.idx || 0) + 1 }, '', '/lecturer/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await lecturer.waitForURL(`${base}/lecturer/dashboard`);
    await confirmation.waitFor({ state: 'detached' });
    assert.equal(writeCount('lecturer', 'PATCH'), 0, 'Leaving the route must cancel the move.');
    await lecturer.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await withdrawTitle.click();
    await confirmation.getByRole('button', { name: 'Yes', exact: true }).click();
    const moved = dialogFor(lecturer, 'Withdrawn successfully');
    await moved.getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(writeCount('lecturer', 'PATCH'), 1);
    assert.equal(writeCount('lecturer', 'DELETE'), 0);
    const drafts = lecturer.locator('.draft-project-list-card');
    await drafts.getByRole('button', { name: `Edit draft ${fixtureTitle.title}`, exact: true }).click();
    const draftTitle = lecturer.getByLabel('Project title *', { exact: true });
    assert.equal(await draftTitle.inputValue(), fixtureTitle.title);
    assert.equal(await lecturer.getByLabel('Project description *', { exact: true }).inputValue(), fixtureTitle.description);
    await draftTitle.fill('Revised dialog project');
    await lecturer.getByRole('button', { name: 'Submit', exact: true }).click();
    await dialogFor(lecturer, 'Submitted successfully').getByRole('button', { name: 'OK', exact: true }).click();
    await lecturer.getByRole('row').filter({ hasText: 'Revised dialog project' }).getByText('Pending', { exact: true }).waitFor();
    assert.equal(writeCount('lecturer', 'PUT'), 1);
    assert.equal(await drafts.getByText('Revised dialog project', { exact: true }).count(), 0);

    const savedDraftRow = drafts.getByRole('row').filter({ hasText: 'Saved dialog draft' });
    await savedDraftRow.getByRole('button', { name: 'Delete draft', exact: true }).click();
    await dialogFor(lecturer, 'Are you sure you want to delete this FYP title?').getByRole('button', { name: 'Delete', exact: true }).click();
    const deleted = dialogFor(lecturer, 'FYP title deleted successfully.');
    await deleted.waitFor({ state: 'visible' });
    assert.equal(writeCount('lecturer', 'DELETE'), 1, 'Confirmed deletion should send exactly one DELETE.');
    await deleted.getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(titles.some(title => title.title === 'Saved dialog draft'), false);

    await lecturer.getByRole('button', { name: 'Create New Title', exact: true }).click();
    await lecturer.getByLabel('Project title *', { exact: true }).fill('Draft retained after failure');
    failNextSave = true;
    await lecturer.getByRole('button', { name: 'Save Draft', exact: true }).click();
    const failure = dialogFor(lecturer, 'Draft service temporarily unavailable.');
    await checkGeometry(lecturer, failure);
    await screenshot(lecturer, 'lecturer-save-error.png');
    await failure.getByRole('button', { name: 'OK', exact: true }).click();
    await failure.waitFor({ state: 'detached' });
    assert.equal(await lecturer.getByLabel('Project title *', { exact: true }).inputValue(), 'Draft retained after failure', 'Failure should preserve entered data.');
    await lecturer.getByLabel('Project title *', { exact: true }).fill('');
    await lecturer.setViewportSize({ width: 390, height: 844 });
    await submit.click();
    await validation.waitFor();
    assert.equal(await lecturer.locator('.app-message-dialog').count(), 0);
    assert(await lecturer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Inline validation should fit the mobile viewport.');
    await screenshot(lecturer, 'lecturer-validation-mobile.png');

    const student = await pageFor('student');
    await student.goto(`${base}/student/application/ranking`, { waitUntil: 'networkidle' });
    const withdraw = student.getByRole('button', { name: 'Withdraw', exact: true });
    const submitRanking = student.getByRole('button', { name: 'Submit', exact: true });
    const saveDraft = student.getByRole('button', { name: 'Save Draft', exact: true });
    const rankingBadge = student.locator('.preference-heading .badge');
    const draftSaved = rankingBadge.filter({ hasText: /^Draft saved$/ });
    const firstChoice = student.getByRole('button', { name: 'Choice 1: Testing student project', exact: true });
    const secondChoice = student.getByRole('button', { name: 'Choice 2: Full student project', exact: true });
    await student.getByText('Submitted', { exact: true }).waitFor();
    assert.equal(await student.getByText('Ready to submit', { exact: true }).count(), 0);
    assert.equal(await submitRanking.count(), 0);
    assert.equal(await saveDraft.count(), 0);
    assert(await firstChoice.isDisabled());
    assert(await secondChoice.isDisabled());
    await withdraw.click();
    const withdrawDialog = dialogFor(student, 'Withdraw your submitted preference list?');
    await checkGeometry(student, withdrawDialog);
    await withdrawDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await withdrawDialog.waitFor({ state: 'detached' });
    assert.equal(writeCount('student'), 0, 'Cancelling ranking withdrawal must not write data.');
    assert(await firstChoice.isDisabled());
    await withdraw.click();
    await withdrawDialog.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const withdrawn = student.getByRole('dialog', { name: 'Ranking withdrawn successfully.', exact: true });
    await withdrawn.waitFor({ state: 'visible' });
    assert.equal(writeCount('student', 'DELETE'), 1, 'Withdrawal should send exactly one DELETE.');
    assert.equal(rankings.length, 0);
    await screenshot(student, 'student-withdraw-success.png');
    await withdrawn.getByRole('button', { name: 'OK', exact: true }).click();
    assert(await firstChoice.isEnabled());
    assert(await secondChoice.isEnabled());
    await student.reload({ waitUntil: 'networkidle' });
    await draftSaved.waitFor();
    await secondChoice.click();
    await student.getByRole('button', { name: 'Clear choice', exact: true }).click();
    await student.getByRole('button', { name: 'Choice 2: Select project title', exact: true }).click();
    await student.getByRole('button', { name: /Replacement student project/ }).click();
    await rankingBadge.filter({ hasText: /^Ready to submit$/ }).waitFor();
    await saveDraft.click();
    await student.getByRole('dialog', { name: 'Draft saved successfully.', exact: true }).getByRole('button', { name: 'OK', exact: true }).click();
    await draftSaved.waitFor();
    await student.reload({ waitUntil: 'networkidle' });
    await draftSaved.waitFor();
    await submitRanking.click();
    await student.getByRole('dialog', { name: 'Submitted successfully.', exact: true }).getByRole('button', { name: 'OK', exact: true }).click();
    await student.getByText('Submitted', { exact: true }).waitFor();
    assert.deepEqual(rankings.map(ranking => ranking.fyp_title_id), [11, 13]);
    assert(await firstChoice.isDisabled());
    assert.equal(await submitRanking.count(), 0);
    await student.goto(`${base}/student/projects/11`, { waitUntil: 'networkidle' });
    await student.getByText('Withdraw your submitted preference list before editing it.', { exact: true }).waitFor();
    assert.equal(await student.getByRole('button', { name: 'Add to ranking', exact: true }).count(), 0);
    rankings = [];
    await student.goto(`${base}/student/application/ranking`, { waitUntil: 'networkidle' });
    assert(await saveDraft.isEnabled());
    assert.equal(await rankingBadge.count(), 0, 'An empty ranking should have no badge.');
    await student.goto(`${base}/student/status`, { waitUntil: 'networkidle' });
    const emptyApplication = student.getByRole('cell', { name: 'No application.', exact: true });
    assert.equal(await emptyApplication.evaluate(cell => getComputedStyle(cell).textAlign), 'center');
    assert.deepEqual(nativeDialogs, [], 'No browser-native alerts or confirmations should appear.');
    assert.deepEqual(errors, [], 'The tested UI should not emit runtime errors.');
    console.log(JSON.stringify({ passed: true, checks: ['blank-title validation without writes', 'centered desktop dialogs', 'focus stays within modal', 'focus restored on dismissal', 'success waits for acknowledgement before leaving form', 'Cancel and Escape leave title pending', 'route change cancels pending confirmation', 'pending title moves to Draft and can be edited and resubmitted', 'confirmed draft delete exactly once', 'failed save retains form data', '390px mobile dialog sizing', 'submitted rankings are read-only until withdrawn', 'withdrawn rankings can be edited, saved, and submitted again', 'no native dialogs or runtime errors'], screenshots, writes: writes.length }, null, 2));
  } catch (error) {
    console.error(error);
    console.error(`Screenshots: ${output}`);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
