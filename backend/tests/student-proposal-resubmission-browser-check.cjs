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
const otherStudentSubmission = {
  id: 900, student_id: 21, student_name: 'Another Student', lecturer_user_id: 101,
  title: 'Another student topic', status: 'Submitted', submitted_at: '2026-09-27T10:00:00',
};
const lecturerData = () => Array.from({ length: 7 }, (_, index) => ({
  id: 101 + index, name: `Lecturer ${index + 1}`, initials: `L${index + 1}`,
  field: 'Software Engineering', department: 'Department of Software Engineering',
  email: `lecturer${index + 1}@test.local`, proposal_quota: 2,
  accepted_scope: 'Academic software systems.', expected_level: 'An evaluated prototype.',
  submissions: [
    ...proposals.filter(item => item.lecturer_user_id === 101 + index),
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
    const writes = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'student-proposal-test-token');
      sessionStorage.setItem('fypAuthRole', 'student');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 20, role: 'student', first_name: 'Student', last_name: 'Test' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname;
      let body = [];
      if (endpoint.endsWith('/student/me/profile')) {
        body = { full_name: 'Student Test', matric_number: 'WIA230001', programme: 'Software Engineering',
          cgpa: 3.5, email: 'student@test.local', technical_skills: 'Python', tools_proficiency: 'React',
          completed_courses: 'Database', submission_missing_fields: [] };
      } else if (endpoint.endsWith('/deadlines/policies/me')) body = {
        student_own_title_submission: { activity_id: 'student_own_title_submission', status: 'Open', can_submit: true, reason: 'Submissions are open.' },
      };
      else if (endpoint.endsWith('/applications/student/own-proposals/lecturers')) body = lecturerData();
      else if (endpoint.endsWith('/applications/student/own-proposals') && request.method() === 'POST') {
        const payload = request.postDataJSON();
        writes.push(payload);
        let existing = proposals.find(item => item.lecturer_user_id === payload.lecturer_user_id);
        if (proposals.filter(item => item.status !== 'Rejected').length >= 5) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ detail: 'Maximum of 5 active proposals.' }) });
        }
        if (!existing) {
          existing = { id: 200 + proposals.length, student_id: 20, student_name: 'Student Test', lecturer_name: 'Lecturer 6' };
          proposals.push(existing);
        }
        Object.assign(existing, payload, { status: 'Submitted', submitted_at: '2026-09-30T10:00:00' });
        body = existing;
      } else if (endpoint.endsWith('/applications/student/own-proposals')) body = proposals;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const open = path => page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    const countIs = value => page.locator('.proposal-count-badge strong').getByText(value, { exact: true }).waitFor();
    const back = () => page.getByRole('button', { name: '←', exact: true }).click();
    const fillProposal = async title => {
      await page.getByLabel('Project title', { exact: true }).fill(title);
      await page.locator('.proposal-form-card textarea').nth(0).fill('Revised academic planning project scope.');
      await page.locator('.proposal-form-card textarea').nth(1).fill('An evaluated working prototype.');
    };
    const submit = async lecturerId => {
      const submitButton = page.getByRole('button', { name: 'Submit proposal', exact: true });
      assert(await submitButton.isEnabled(), `Submit disabled at ${page.url()}: ${JSON.stringify({ alerts: await page.locator('.form-alert').allTextContents(), fields: await page.locator('.proposal-form-card input, .proposal-form-card textarea').evaluateAll(elements => elements.map(element => ({ name: element.getAttribute('placeholder'), value: element.value }))), badge: await page.locator('.proposal-form-card .badge').allTextContents() })}`);
      await submitButton.click();
      await page.waitForURL(`${base}${proposalPath}/${lecturerId}`);
      await page.getByRole('button', { name: 'Submitted', exact: true }).waitFor();
    };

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
    assert.equal(await page.getByLabel('Project title', { exact: true }).inputValue(), 'Original topic 1');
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
    assert(await page.getByRole('button', { name: 'Submit proposal', exact: true }).isDisabled(), 'Direct form URLs must respect the limit');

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
    assert(await page.getByRole('button', { name: 'Submit proposal', exact: true }).isDisabled());
    assert.equal(writes.length, 2);

    await open('/student/status');
    await page.getByText('Submit Own FYP Title', { exact: true }).waitFor();
    assert.equal(await page.getByText(/\([0-9]\/5 supervisors\)/).count(), 0);
    await page.getByRole('button', { name: 'View Details', exact: true }).click();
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
    const mobileHeadingLines = await page.getByRole('heading', { name: 'Lecturer Proposal Details', exact: true }).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return Array.from(range.getClientRects(), rectangle => ({ x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height }));
    });
    assert(mobileHeadingLines.every(line => mobileArrow.x + mobileArrow.width <= line.x || line.x + line.width <= mobileArrow.x || mobileArrow.y + mobileArrow.height <= line.y || line.y + line.height <= mobileArrow.y), `Mobile back arrow must not cover title text: ${JSON.stringify({ mobileArrow, mobileHeadingLines })}`);
    assert.deepEqual(errors, []);
    console.log('PASS: rejection changes 5/5 to 4/5, both resubmission paths restore 5/5, own row is highlighted by proposal ID, shortened button labels render, direct forms enforce the limit, rejected history remains, and mobile layout fits; all APIs mocked.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
