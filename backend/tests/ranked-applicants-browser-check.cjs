// API requests are mocked; this check never changes real student records.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const port = Number(process.env.APPLICANTS_CHECK_PORT || 5183);
const base = `http://127.0.0.1:${port}`;
const output = process.env.APPLICANTS_CHECK_OUTPUT || 'output/ranked-applicants';
const title = {
  id: 101, lecturer_user_id: 7,
  title: 'SmartAR Farm Explorer: An Intelligent Augmented Reality Agrotourism Engagement System for University Students in Malaysia',
  status: 'approved', quota: 2, allocated_count: 1, applicant_count: 4,
  student_names: ['Aisyah Nur Adlina Binti Azman'], required_skills: 'React, Python', tools: 'React',
};
const applicants = [
  { student_id: 21, student_name: 'Lee Wei Jie', rank_position: 5, cgpa: 3.73, allocation_score: 50 },
  { student_id: 22, student_name: 'Aisyah Nur Adlina Binti Azman', rank_position: 1, cgpa: 3.48, allocation_score: 27, is_allocated: true, review_status: 'Approved', allocated_supervisor_id: 7 },
  { student_id: 23, student_name: 'Sara Lim', rank_position: 2, cgpa: 3.86, allocation_score: 65, is_allocated_elsewhere: true, allocated_supervisor_id: 8 },
  { student_id: 24, student_name: 'LOW EN ZI', rank_position: 1, cgpa: 3.25, allocation_score: 50 },
].map((item, index) => ({
  ranking_id: 201 + index, fyp_title_id: title.id, student_email: `student${index}@test.local`,
  matric_number: `WIA23000${index}`, submitted_at: `2026-09-${String(7 + index).padStart(2, '0')}T12:00:00`,
  technical_skills: 'React, Python', tools_proficiency: 'React', completed_courses: 'Database',
  score_components: [], review_status: 'Pending', is_allocated: false, is_allocated_elsewhere: false,
  ...item,
}));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', chunk => {
        if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); }
      });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited (${code})`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [], writes = [];
    let failNextWrite = false, holdWrite = false, releaseWrite, announceWrite;
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'applicant-ui-test-token');
      sessionStorage.setItem('fypAuthRole', 'lecturer');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Lecturer', last_name: 'E' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      let data = [];
      if (request.method() === 'POST') {
        writes.push(endpoint);
        if (holdWrite) {
          holdWrite = false;
          const gate = new Promise(resolve => { releaseWrite = resolve; });
          announceWrite();
          await gate;
        }
        if (failNextWrite) {
          failNextWrite = false;
          return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'This student already has a confirmed FYP project allocation.' }) });
        }
        const match = endpoint.match(/(?:allocations\/(\d+)|applicants\/(\d+)\/reject)$/);
        assert(match, `Unexpected write: ${endpoint}`);
        const student = applicants.find(item => item.student_id === Number(match[1] || match[2]));
        assert(student);
        if (match[1]) {
          student.is_allocated = true;
          student.review_status = 'Approved';
          title.allocated_count++;
          title.student_names.push(student.student_name);
        } else {
          student.review_status = 'Rejected';
        }
        data = { message: 'Decision saved.' };
      } else if (endpoint.endsWith('/fyp-titles/lecturer/mine')) data = [title];
      else if (endpoint.endsWith('/titles/101/applicants')) data = applicants;
      else if (endpoint.endsWith('/lecturer-profile/me')) data = { full_name: 'Lecturer E' };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });

    const openList = async () => {
      await page.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: `View applicants for ${title.title}` }).click();
      await page.getByRole('button', { name: 'Lee Wei Jie', exact: true }).waitFor();
    };
    const disabled = async name => assert(await page.getByRole('button', { name, exact: true }).isDisabled(), `${name} should be disabled`);
    const rowFor = name => page.locator('tr').filter({ has: page.getByRole('button', { name, exact: true }) });
    const noDecisionButtons = async name => {
      assert.equal(await page.getByRole('button', { name: `Approve ${name}`, exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: `Reject ${name}`, exact: true }).count(), 0);
    };
    const actionStatusIs = async (name, status) => {
      const row = rowFor(name);
      await row.locator('td').nth(5).getByText(status, { exact: true }).waitFor();
      assert.equal((await row.locator('td').first().innerText()).trim(), name, 'Student column should contain only the name');
      await noDecisionButtons(name);
    };
    const actionOrder = async () => Promise.all(
      (await page.locator('.applicant-review-board-card tbody tr').all()).map(async row =>
        (await row.locator('td').nth(5).innerText()).trim() || 'Unassigned'),
    );
    const modal = () => page.getByRole('alertdialog');
    const centered = async () => {
      const bounds = await modal().boundingBox();
      const viewport = page.viewportSize();
      assert(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) < 2, 'Confirmation should be horizontally centered');
      assert(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) < 2, `Confirmation should be vertically centered: ${JSON.stringify({ bounds, viewport })}`);
      assert(bounds.width <= viewport.width - 16, 'Confirmation should fit the viewport');
    };

    await openList();
    assert.equal(await page.locator('.applicant-decision-actions').count(), 2);
    await actionStatusIs('Aisyah Nur Adlina Binti Azman', 'Assigned');
    await actionStatusIs('Sara Lim', 'Assigned to another project');
    const otherRow = rowFor('Sara Lim');
    assert(await otherRow.evaluate(row => row.classList.contains('assigned-applicant-row')));
    assert.equal(await otherRow.locator('.applicant-name-normal-link').evaluate(el => getComputedStyle(el).color), 'rgb(148, 163, 184)');
    const actionSort = page.getByRole('button', { name: 'Sort applicants by Action', exact: true });
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned', 'Assigned to another project']);
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Assigned', 'Unassigned', 'Unassigned', 'Assigned to another project']);
    await page.screenshot({ path: `${output}/applicant-list-assigned-first.png`, fullPage: true });
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned', 'Assigned to another project']);
    await page.getByRole('button', { name: 'Sort applicants by CGPA', exact: true }).click();
    assert.equal(await actionSort.locator('.applicant-column-sort-arrow').innerText(), '↕');
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned', 'Assigned to another project']);
    await page.screenshot({ path: `${output}/applicant-list.png`, fullPage: true });

    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    await centered();
    assert.match(await modal().innerText(), /Lee Wei Jie/);
    assert.match(await modal().innerText(), /SmartAR Farm Explorer/);
    assert.equal(writes.length, 0, 'Opening confirmation must not save anything');
    assert(await modal().getByRole('button', { name: 'Cancel', exact: true }).evaluate(el => el === document.activeElement));
    await page.screenshot({ path: `${output}/approve-confirmation.png`, fullPage: true });
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await modal().count(), 0);
    assert.equal(writes.length, 0);

    await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).click();
    await centered();
    await page.screenshot({ path: `${output}/reject-confirmation.png`, fullPage: true });
    await page.keyboard.press('Escape');
    assert.equal(await modal().count(), 0);
    assert.equal(writes.length, 0);

    await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).click();
    failNextWrite = true;
    await modal().getByRole('button', { name: 'Yes, reject', exact: true }).click();
    await modal().getByRole('alert').waitFor();
    assert.match(await modal().getByRole('alert').innerText(), /already has a confirmed/);
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();

    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    holdWrite = true;
    const started = new Promise(resolve => { announceWrite = resolve; });
    await modal().getByRole('button', { name: 'Yes, approve', exact: true }).click();
    await started;
    assert(await modal().getByRole('button', { name: 'Saving…', exact: true }).isDisabled());
    assert(await modal().getByRole('button', { name: 'Cancel', exact: true }).isDisabled());
    await page.keyboard.press('Escape');
    assert.equal(await modal().count(), 1, 'Saving confirmation must stay open');
    releaseWrite();
    await page.getByRole('status').filter({ hasText: "Lee Wei Jie's application was approved." }).waitFor();
    await actionStatusIs('Lee Wei Jie', 'Assigned');
    await disabled('Approve LOW EN ZI');
    assert(!(await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).isDisabled()), 'Quota should not prevent rejection');

    // Verify the same confirmation flow from the student profile.
    await page.getByRole('button', { name: 'Review LOW EN ZI', exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).click();
    await modal().getByRole('button', { name: 'Yes, reject', exact: true }).click();
    await page.getByRole('status').filter({ hasText: "LOW EN ZI's application was rejected." }).waitFor();
    await page.locator('.sticky-actions .applicant-action-status').getByText('Rejected', { exact: true }).waitFor();
    await noDecisionButtons('LOW EN ZI');
    await openList();
    await actionStatusIs('LOW EN ZI', 'Rejected');
    assert.deepEqual(await actionOrder(), ['Assigned', 'Assigned', 'Rejected', 'Assigned to another project']);
    assert.equal(writes.length, 3, 'Only confirmed actions should send writes, including the simulated error');

    await page.getByRole('button', { name: 'Review Sara Lim', exact: true }).click();
    await page.locator('.sticky-actions .applicant-action-status').getByText('Assigned to another project', { exact: true }).waitFor();
    await noDecisionButtons('Sara Lim');

    // Small-screen dialog sizing uses a fresh pending applicant fixture.
    applicants[0].is_allocated = false;
    applicants[0].review_status = 'Pending';
    title.allocated_count = 1;
    await page.setViewportSize({ width: 390, height: 844 });
    await openList();
    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    await centered();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page should fit the mobile viewport');
    await page.screenshot({ path: `${output}/approve-confirmation-mobile.png`, fullPage: true });
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(errors, []);
    console.log('PASS: Action sorting toggles unassigned/assigned first and keeps other-project assignments last, tick/cross actions, status placement, confirmations, busy state, API errors, quota checks, rejection, profile actions, mobile layout; all requests mocked.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
