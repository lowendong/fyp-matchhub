// All API requests are mocked; no real student proposals are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const port = Number(process.env.STUDENT_PROPOSALS_CHECK_PORT || 5185);
const base = `http://127.0.0.1:${port}`;
const output = process.env.STUDENT_PROPOSALS_CHECK_OUTPUT || 'output/student-proposal-resubmission';
const proposalPath = '/student/application/proposal/supervisors';
const initialProposals = () => Array.from({ length: 5 }, (_, index) => ({
  id: 200 + index, student_id: 20, student_name: 'Student Test', lecturer_user_id: 101 + index,
  lecturer_name: `Lecturer ${index + 1}`, title: `Original topic ${index + 1}`, status: 'Submitted',
  description: 'Academic planning assistant.', outcome: 'Working prototype.', tools: 'React',
  submitted_at: '2026-09-26T10:00:00',
}));
let proposals = initialProposals();
let submissionOpen = true;
let delayLecturerLoad = false;
let lecturerPhotoVersion = 1;
let lecturerHasPhoto = true;
const otherStudentSubmission = {
  id: 900, student_id: 21, student_name: 'Another Student', lecturer_user_id: 101,
  title: 'Another student topic', status: 'Submitted', submitted_at: '2026-09-27T10:00:00',
};
const lecturerData = () => Array.from({ length: 7 }, (_, index) => ({
  id: 101 + index, name: `Lecturer ${index + 1}`, initials: `L${index + 1}`,
  profile_picture_url: index === 0 && lecturerHasPhoto ? `/auth/users/101/profile-picture?v=${lecturerPhotoVersion}` : null,
  field: 'Software Engineering', department: 'Department of Software Engineering',
  email: `lecturer${index + 1}@test.local`, proposal_quota: index === 0 ? 0 : 2,
  accepted_scope: 'Academic software systems.', expected_level: 'An evaluated prototype.',
  submissions: [
    ...proposals.filter(item => item.lecturer_user_id === 101 + index && item.status !== 'Withdrawn'),
    ...(index === 0 ? [otherStudentSubmission] : []),
  ],
  own_submission: proposals.find(item => item.lecturer_user_id === 101 + index) || null,
}));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', chunk => { if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited (${code})`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const writes = [], withdrawals = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'student-proposal-test-token');
      sessionStorage.setItem('fypAuthRole', 'student');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 20, role: 'student', first_name: 'Student', last_name: 'Test' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname;
      let body = [];
      if (endpoint.endsWith('/auth/users/101/profile-picture')) {
        return route.fulfill({ status: 200, contentType: 'image/svg+xml', body:
          `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${lecturerPhotoVersion === 1 ? '#2563eb' : '#16a34a'}"/><circle cx="60" cy="45" r="24" fill="white"/><path d="M20 120a40 40 0 0 1 80 0" fill="white"/></svg>` });
      }
      if (endpoint.endsWith('/student/me/profile')) {
        body = { full_name: 'Student Test', matric_number: 'WIA230001', programme: 'Software Engineering',
          cgpa: 3.5, email: 'student@test.local', technical_skills: 'Python', tools_proficiency: 'React',
          completed_courses: 'Database', submission_missing_fields: [] };
      } else if (endpoint.endsWith('/deadlines/policies/me')) body = {
        student_own_title_submission: { activity_id: 'student_own_title_submission', application_round: 1, status: submissionOpen ? 'Open' : 'Closed', can_submit: submissionOpen, reason: submissionOpen ? 'Submissions are open.' : 'The submission cutoff has been reached.' },
      };
      else if (endpoint.endsWith('/applications/student/application-state')) body = {
        application_round: 1, has_title: false, can_apply: true, selected_pathway: 'pathway2', reason: 'Round 1 applications are open.',
        rounds: [{ application_round: 1, rankings: [], proposals }, { application_round: 2, rankings: [], proposals: [] }],
      };
      else if (endpoint.endsWith('/applications/student/own-proposals/lecturers')) {
        if (delayLecturerLoad) await new Promise(resolve => setTimeout(resolve, 300));
        body = lecturerData();
      }
      else if (/\/applications\/student\/own-proposals\/\d+\/withdraw$/.test(endpoint)) {
        const proposalId = Number(endpoint.split('/').at(-2));
        const existing = proposals.find(item => item.id === proposalId);
        assert(existing && existing.status === 'Submitted');
        assert(submissionOpen);
        withdrawals.push(proposalId);
        Object.assign(existing, { status: 'Withdrawn', decision_reason: 'Withdrawn by student.' });
        body = existing;
      }
      else if (endpoint.endsWith('/applications/student/own-proposals') && request.method() === 'POST') {
        const payload = request.postDataJSON();
        assert.equal(payload.application_round, 1, 'Own proposals must use the single application window');
        writes.push(payload);
        let existing = proposals.find(item => item.lecturer_user_id === payload.lecturer_user_id);
        if (proposals.filter(item => !['Rejected', 'Withdrawn'].includes(item.status)).length >= 5) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ detail: 'Maximum of 5 active proposals.' }) });
        }
        if (!existing) {
          existing = { id: 200 + proposals.length, student_id: 20, student_name: 'Student Test', lecturer_name: 'Lecturer 6' };
          proposals.push(existing);
        }
        Object.assign(existing, payload, { status: 'Submitted', submitted_at: '2026-10-06T14:30:00Z', decision_reason: null });
        body = existing;
      } else if (endpoint.endsWith('/applications/student/own-proposals')) body = proposals;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const open = path => page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    const countIs = value => page.locator('.proposal-count-badge strong').getByText(value, { exact: true }).waitFor();
    const back = () => page.getByRole('button', { name: '←', exact: true }).click();
    const fillProposal = async title => {
      await page.getByLabel('Project title *', { exact: true }).fill(title);
      await page.getByLabel('Potential collaborator *', { exact: true }).fill('Faculty office');
      await page.getByLabel('Tools *', { exact: true }).fill('React, Python');
      await page.locator('.proposal-form-card textarea').nth(0).fill('Revised academic planning project scope.');
      await page.locator('.proposal-form-card textarea').nth(1).fill('An evaluated working prototype.');
    };
    const submit = async lecturerId => {
      const submitButton = page.getByRole('button', { name: 'Submit', exact: true });
      assert(await submitButton.isEnabled(), `Submit disabled at ${page.url()}: ${JSON.stringify({ alerts: await page.locator('.form-alert').allTextContents(), fields: await page.locator('.proposal-form-card input, .proposal-form-card textarea').evaluateAll(elements => elements.map(element => ({ name: element.getAttribute('placeholder'), value: element.value }))), badge: await page.locator('.proposal-form-card .badge').allTextContents() })}`);
      await submitButton.click();
      await page.waitForURL(`${base}${proposalPath}/${lecturerId}`);
      await page.getByRole('button', { name: 'Withdraw', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Submitted', exact: true }).count(), 0);
      assert.equal(await page.locator('.lecturer-proposal-submit-buttons button').count(), 1,
        'A submitted proposal should only show the withdrawal action.');
      assert.equal(await page.getByText('Only one active own FYP title can be submitted to the same lecturer.', { exact: true }).count(), 0);
    };

    const checkListScrollReturn = async useBrowserBack => {
      await open(proposalPath);
      const lastView = page.locator('.proposal-lecturer-table tbody tr').last().getByRole('button', { name: 'View', exact: true });
      await lastView.scrollIntoViewIfNeeded();
      const previousPosition = await page.evaluate(() => ({
        top: window.scrollY, left: window.scrollX,
        tableLeft: document.querySelector('.proposal-lecturer-table-wrap').scrollLeft,
      }));
      assert(previousPosition.top > 100, 'The list should be scrolled before opening a lecturer');
      await lastView.click();
      await page.waitForURL(`${base}${proposalPath}/107`);
      await page.waitForFunction(() => window.scrollY === 0);
      delayLecturerLoad = true;
      if (useBrowserBack) await page.goBack();
      else await back();
      await page.waitForURL(`${base}${proposalPath}`);
      await page.waitForFunction(position => Math.abs(window.scrollY - position.top) <= 1
        && Math.abs(document.querySelector('.proposal-lecturer-table-wrap').scrollLeft - position.tableLeft) <= 1, previousPosition);
      await page.waitForLoadState('networkidle');
      const restoredPosition = await page.evaluate(() => ({
        top: window.scrollY, left: window.scrollX,
        tableLeft: document.querySelector('.proposal-lecturer-table-wrap').scrollLeft,
      }));
      assert.deepEqual(restoredPosition, previousPosition, 'Returning should retain window and table scrolling after the list refresh');
      delayLecturerLoad = false;
    };
    // The uploaded photo opens the shared viewer without triggering row navigation.
    await open(proposalPath);
    const pictureButton = page.getByRole('button', { name: 'View Lecturer 1 profile picture', exact: true });
    const photoDialog = page.getByRole('dialog', { name: 'Lecturer 1 profile picture preview', exact: true });
    const listPhoto = pictureButton.locator('img');
    await listPhoto.waitFor();
    await pictureButton.hover();
    assert.equal(await pictureButton.evaluate(element => getComputedStyle(element).cursor), 'pointer');
    assert.equal(await pictureButton.getAttribute('title'), null, 'Profile pictures must not show a hover tooltip.');
    assert(await listPhoto.evaluate(image => image.complete && image.naturalWidth > 0));
    const originalPhotoUrl = await listPhoto.getAttribute('src');
    assert(originalPhotoUrl.endsWith('/auth/users/101/profile-picture?v=1'));
    assert.equal(await page.locator('.proposal-lecturer-table tbody tr').nth(1).locator('img').count(), 0,
      'Lecturers without an uploaded photo must keep their initials.');
    await pictureButton.click();
    await photoDialog.waitFor();
    assert.equal(page.url(), `${base}${proposalPath}`, 'Clicking the photo must not open lecturer details.');
    assert.equal(await photoDialog.locator('img').getAttribute('src'), originalPhotoUrl);
    await page.screenshot({ path: `${output}/supervisor-photo-viewer-list.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await photoDialog.waitFor({ state: 'hidden' });
    await pictureButton.focus();
    await page.keyboard.press('Enter');
    await photoDialog.waitFor();
    await page.getByRole('button', { name: 'Close profile picture preview', exact: true }).click();
    await photoDialog.waitFor({ state: 'hidden' });
    assert.equal(page.url(), `${base}${proposalPath}`);

    lecturerPhotoVersion = 2;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelector('.lecturer-avatar-small img')?.src.endsWith('v=2'));
    const updatedPhotoUrl = await listPhoto.getAttribute('src');
    assert.notEqual(updatedPhotoUrl, originalPhotoUrl, 'A replacement upload must refresh the photo version.');
    await page.locator('.proposal-lecturer-table tbody tr').first().getByRole('button', { name: 'View', exact: true }).click();
    await page.waitForURL(`${base}${proposalPath}/101`);
    assert.equal(await pictureButton.locator('img').getAttribute('src'), updatedPhotoUrl);
    await pictureButton.click();
    await photoDialog.waitFor();
    assert.equal(await photoDialog.locator('img').getAttribute('src'), updatedPhotoUrl);
    await page.screenshot({ path: `${output}/supervisor-photo-viewer-detail.png`, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: `${output}/supervisor-photo-viewer-mobile.png`, animations: 'disabled' });
    await page.locator('.profile-picture-viewer-backdrop').click({ position: { x: 5, y: 5 } });
    await photoDialog.waitFor({ state: 'hidden' });
    assert.equal(page.url(), `${base}${proposalPath}/101`, 'Closing the viewer must preserve the current details page.');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await back();
    await page.waitForURL(`${base}${proposalPath}`);
    lecturerHasPhoto = false;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pictureButton.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.proposal-lecturer-table tbody tr').first().locator('img').count(), 0);
    lecturerHasPhoto = true;

    await checkListScrollReturn(false);
    await checkListScrollReturn(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await checkListScrollReturn(false);
    await page.screenshot({ path: `${output}/supervisor-list-scroll-restored-mobile.png`, fullPage: false });
    await page.setViewportSize({ width: 1440, height: 1000 });

    await open(`${proposalPath}/101`);
    const withdraw = page.getByRole('button', { name: 'Withdraw', exact: true });
    await withdraw.waitFor();
    const approvalUsage = page.locator('.lecturer-approval-usage');
    await approvalUsage.getByText('0/0', { exact: true }).waitFor();
    assert.equal(await page.locator('.lecturer-submission-list-card .simple-section-heading .badge').count(), 0);
    const pendingTag = page.locator('.proposal-own-submission-row .badge');
    assert.equal(await pendingTag.innerText(), 'Pending');
    assert.equal(await pendingTag.evaluate(element => getComputedStyle(element).borderRadius), '6px');
    assert(await withdraw.isEnabled());
    await page.screenshot({ path: `${output}/withdraw-application.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await withdraw.isEnabled());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Withdrawal controls should fit mobile');
    await page.screenshot({ path: `${output}/withdraw-application-mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await withdraw.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(withdrawals.length, 0, 'Cancelling must leave the application submitted');
    await withdraw.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.getByRole('button', { name: '+ Resubmit', exact: true }).waitFor();
    assert.equal(withdrawals.length, 1);
    assert.equal(await page.locator('.proposal-own-submission-row').count(), 0, 'Withdrawn applications leave the submitted-title table');
    await open('/student/status');
    assert.equal(await page.locator('.own-proposal-detail-table').getByText('Withdrawn', { exact: true }).count(), 1, 'Withdrawn applications remain in student history');
    await open(`${proposalPath}/101`);
    await back();
    await countIs('4/5');
    await open(`${proposalPath}/101`);
    await page.getByRole('button', { name: '+ Resubmit', exact: true }).click();
    assert.equal(await page.getByLabel('Project title *', { exact: true }).inputValue(), 'Original topic 1');
    await fillProposal('A better revised title');
    await submit(101);
    assert.equal(proposals.length, 5, 'Resubmission must reuse the withdrawn application');
    assert.equal(proposals[0].title, 'A better revised title');
    assert.match(await page.locator('.proposal-own-submission-row td').nth(3).innerText(), /6 Oct 2026.*22:30/, 'The table must use the latest submission time in Malaysia');
    submissionOpen = false;
    await open(`${proposalPath}/101`);
    assert(await withdraw.isDisabled(), 'Withdrawal closes with the submission window');
    submissionOpen = true;
    proposals[0].status = 'Approved';
    await open(`${proposalPath}/101`);
    assert.equal(await withdraw.count(), 0, 'An approved application cannot be withdrawn');
    assert.equal(await approvalUsage.innerText(), '1/0');
    assert.equal(await approvalUsage.locator('strong').innerText(), '0');

    proposals = initialProposals();
    writes.length = 0;
    await open(proposalPath);
    await countIs('5/5');
    // Rejection in another lecturer session refreshes the count when the student returns.
    proposals[0].status = 'Rejected';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await countIs('4/5');
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
    await page.getByRole('button', { name: '+ Resubmit', exact: true }).waitFor();
    await page.locator('.proposal-own-submission-row').waitFor();
    assert.equal(await page.locator('.proposal-own-submission-row').count(), 1, 'Only the signed-in student proposal is highlighted');
    assert.equal(await page.locator('.proposal-own-submission-row').getByText('Original topic 1', { exact: true }).count(), 1);
    assert.equal(await page.locator('.proposal-own-submission-label').count(), 0, 'The highlight should not include a label');
    assert.equal(await page.locator('.proposal-submission-table tbody tr').filter({ hasText: 'Another Student' }).evaluate(element => element.classList.contains('proposal-own-submission-row')), false);
    assert.equal(await page.locator('.proposal-own-submission-row td').first().evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(234, 246, 255)');
    await back();
    await countIs('4/5');
    await page.screenshot({ path: `${output}/four-active-proposals.png`, fullPage: true });
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
    await page.getByRole('button', { name: '+ Resubmit', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('input[placeholder="Enter your proposed FYP title"]')?.value === 'Original topic 1');
    assert.equal(await page.getByLabel('Project title *', { exact: true }).inputValue(), 'Original topic 1');
    await fillProposal('Revised topic for the same lecturer');
    await submit(101);
    assert.equal(writes[0].lecturer_user_id, 101);
    assert.equal(proposals.length, 5);
    assert.equal(proposals[0].status, 'Submitted');
    await back();
    await countIs('5/5');
    await open(`${proposalPath}/106`);
    assert(await page.getByRole('button', { name: '+ Submit', exact: true }).isDisabled());
    await open(`${proposalPath}/106/submit`);
    await fillProposal('Another title');
    assert(await page.getByRole('button', { name: 'Submit', exact: true }).isDisabled(), 'Direct form URLs must respect the limit');

    // Alternatively, use the released slot for a different lecturer while keeping the rejected proposal.
    proposals = initialProposals();
    proposals[0].status = 'Rejected';
    await open(`${proposalPath}/106`);
    await page.getByRole('button', { name: '+ Submit', exact: true }).click();
    await fillProposal('New topic for another lecturer');
    await submit(106);
    assert.equal(writes[1].lecturer_user_id, 106);
    assert.equal(proposals.length, 6);
    assert.equal(proposals[0].status, 'Rejected');
    await back();
    await countIs('5/5');
    await open(`${proposalPath}/101`);
    assert(await page.getByRole('button', { name: '+ Resubmit', exact: true }).isDisabled(), 'A used replacement slot must prevent a sixth active proposal');
    await open(`${proposalPath}/101/submit`);
    await fillProposal('Late revised topic');
    assert(await page.getByRole('button', { name: 'Submit', exact: true }).isDisabled());
    assert.equal(writes.length, 2);

    await open('/student/status');
    await page.getByRole('heading', { name: 'Pathway 2 · Propose Own Title', exact: true }).waitFor();
    assert.equal(await page.getByLabel('View application round').count(), 0);
    assert.equal(await page.getByText(/\([0-9]\/5 supervisors\)/).count(), 0);
    assert.equal(await page.locator('.own-proposal-detail-table tbody tr').count(), 6, 'Rejected proposals remain visible in status history');
    assert.equal(await page.locator('.own-proposal-detail-table').getByText('Rejected', { exact: true }).count(), 1);
    await page.screenshot({ path: `${output}/status-with-history.png`, fullPage: true });

    proposals[1].status = 'Rejected';
    await page.setViewportSize({ width: 390, height: 844 });
    await open(proposalPath);
    await countIs('4/5');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The supervisor list should fit mobile');
    await open(`${proposalPath}/101`);
    assert(await page.getByRole('button', { name: '+ Resubmit', exact: true }).isEnabled());
    await page.screenshot({ path: `${output}/resubmit-mobile.png`, fullPage: true });
    const mobileTable = await page.locator('.proposal-submission-table-wrap').evaluate(element => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, tableWidth: element.querySelector('table').getBoundingClientRect().width, pageWidth: document.documentElement.scrollWidth, overflow: getComputedStyle(element).overflowX }));
    assert(mobileTable.scrollWidth > mobileTable.clientWidth, `Mobile submission history should scroll horizontally: ${JSON.stringify(mobileTable)}`);
    const mobileArrow = await page.getByRole('button', { name: '←', exact: true }).boundingBox();
    const mobileHeadingLines = await page.getByRole('heading', { name: 'Application', exact: true }).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return Array.from(range.getClientRects(), rectangle => ({ x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height }));
    });
    assert(mobileHeadingLines.every(line => mobileArrow.x + mobileArrow.width <= line.x || line.x + line.width <= mobileArrow.x || mobileArrow.y + mobileArrow.height <= line.y || line.y + line.height <= mobileArrow.y), `Mobile back arrow must not cover title text: ${JSON.stringify({ mobileArrow, mobileHeadingLines })}`);
    assert.deepEqual(errors, []);
    console.log('PASS: Supervisor photos match the uploaded URL, refresh after replacement/removal, and open the shared viewer by click/keyboard in list/detail/mobile without row navigation; supervisor scrolling, proposal resubmission, deadlines, active slots and history pass; all APIs mocked.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
