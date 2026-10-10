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
  { student_id: 23, student_name: 'Sara Lim', rank_position: 2, cgpa: 3.86, allocation_score: 65, is_allocated_elsewhere: true, review_status: 'Rejected', decision_reason: 'Another application was approved and a FYP title has been assigned.', allocated_supervisor_id: 8 },
  { student_id: 24, student_name: 'LOW EN ZI', rank_position: 1, cgpa: 3.25, allocation_score: 50 },
].map((item, index) => ({
  ranking_id: 201 + index, fyp_title_id: title.id, student_email: `student${index}@test.local`,
  matric_number: `WIA23000${index}`, submitted_at: `2026-09-${String(7 + index).padStart(2, '0')}T12:00:00`,
  technical_skills: 'React, Python', tools_proficiency: 'React', completed_courses: 'Database',
  score_components: [], review_status: 'Pending', is_allocated: false, is_allocated_elsewhere: false,
  ...item,
  application_round: 1,
  project_allocation_id: item.is_allocated ? 501 : null,
  unassign_policy: item.is_allocated ? {
    activity_id: 'lecturer_ranking_review', application_round: 1, status: 'Open', can_submit: true,
    opens_at: '2020-01-01T00:00:00Z', closes_at: '2099-01-01T00:00:00Z', reason: 'Lecturer decisions are open.',
  } : null,
  review_policy: {
    activity_id: 'lecturer_ranking_review', application_round: 1,
    status: item.is_allocated || item.is_allocated_elsewhere ? 'Completed' : 'Open',
    can_submit: !item.is_allocated && !item.is_allocated_elsewhere,
    opens_at: '2020-01-01T00:00:00Z', closes_at: '2099-01-01T00:00:00Z',
    reason: 'Lecturer decisions are open.',
  },
}));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
    let failNextWrite = false, holdWrite = false, releaseWrite, announceWrite, applicantReads = 0, allocationSequence = 501;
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
      if (request.method() === 'POST' || request.method() === 'DELETE') {
        assert.equal(new URL(request.url()).searchParams.get('application_round'), '1');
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
        if (request.method() === 'DELETE') {
          assert.equal(Number(new URL(request.url()).searchParams.get('allocation_id')), student.project_allocation_id);
          student.is_allocated = false;
          student.review_status = 'Pending';
          student.review_policy = { ...student.unassign_policy };
          student.unassign_policy = null;
          student.project_allocation_id = null;
          title.allocated_count--;
          title.student_names = title.student_names.filter(name => name !== student.student_name);
        } else if (match[1]) {
          student.is_allocated = true;
          student.review_status = 'Approved';
          student.project_allocation_id = ++allocationSequence;
          student.unassign_policy = { ...student.review_policy };
          title.allocated_count++;
          title.student_names.push(student.student_name);
        } else {
          student.review_status = 'Rejected';
          student.decision_reason = 'Rejected by lecturer.';
        }
        if (request.method() !== 'DELETE') student.review_policy = { ...student.review_policy, status: 'Completed', can_submit: false, reason: 'This application already has a final decision.' };
        data = { message: 'Decision saved.' };
      } else if (endpoint.endsWith('/fyp-titles/lecturer/mine')) data = [title];
      else if (endpoint.endsWith('/titles/101/applicants')) {
        applicantReads++;
        data = applicants;
      }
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
      await row.locator('.applicant-action-status').getByText(status, { exact: true }).waitFor();
      const assignedRow = page.locator('.assigned-student-table tbody tr').filter({ has: page.getByRole('button', { name, exact: true }) });
      const applicantRow = page.locator('.applicant-review-board-card tbody tr').filter({ has: page.getByRole('button', { name, exact: true }) });
      assert.equal(await assignedRow.count(), status === 'Assigned' ? 1 : 0, 'Only this project\'s assigned students belong in the top table');
      assert.equal(await applicantRow.count(), status === 'Assigned' ? 0 : 1, 'Assigned students must leave the Applicant List');
      assert.equal((await row.locator('td').first().innerText()).trim(), name, 'Student column should contain only the name');
      await noDecisionButtons(name);
    };
    const actionOrder = async () => Promise.all(
      (await page.locator('.applicant-review-board-card tbody tr').all()).map(async row =>
        (await row.locator('td').nth(4).innerText()).trim() || 'Unassigned'),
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
    assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 0);
    assert.equal(await page.locator('.applicant-review-board-card .activity-deadline-notice').count(), 0);
    assert.deepEqual(await page.locator('.applicant-review-board-card thead th').allTextContents(), ['Student', 'Choice No.↕', 'CGPA↕', 'Suggested Allocation↕', 'Action↑', '']);
    assert.equal(await rowFor('Lee Wei Jie').locator('td').count(), 6);
    assert.equal(await page.locator('.applicant-decision-actions').count(), 3);
    await actionStatusIs('Aisyah Nur Adlina Binti Azman', 'Assigned');
    assert.equal(await page.locator('.selected-student-list').count(), 0, 'The table replaces the compact student cards');
    assert.equal(await page.locator('.selected-student-card .badge').innerText(), '1/2');
    assert.equal(await page.locator('.applicant-review-heading .badge').innerText(), '3');
    assert.deepEqual(await page.locator('.assigned-student-table thead th').allTextContents(), ['Student', 'Choice No.', 'CGPA', 'Suggested Allocation', 'Action', '']);
    await actionStatusIs('Sara Lim', 'Assigned to another project');
    const otherRow = rowFor('Sara Lim');
    assert(await otherRow.evaluate(row => row.classList.contains('assigned-applicant-row')));
    assert(!(await otherRow.evaluate(row => row.classList.contains('rejected-applicant-row'))), 'Assigned-elsewhere students should not look rejected');
    assert.equal(await otherRow.locator('.applicant-name-normal-link').evaluate(el => getComputedStyle(el).color), 'rgb(148, 163, 184)');
    const actionSort = page.getByRole('button', { name: 'Sort applicants by Action', exact: true });
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned to another project']);
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned to another project']);
    await page.screenshot({ path: `${output}/applicant-list-assigned-first.png`, fullPage: true });
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned to another project']);
    await page.getByRole('button', { name: 'Sort applicants by CGPA', exact: true }).click();
    assert.equal(await actionSort.locator('.applicant-column-sort-arrow').innerText(), '↕');
    await actionSort.click();
    assert.deepEqual(await actionOrder(), ['Unassigned', 'Unassigned', 'Assigned to another project']);
    await page.screenshot({ path: `${output}/applicant-list.png`, fullPage: true });

    const assertFocusKeepsApplicants = async () => {
      const readsBeforeFocus = applicantReads;
      const list = await page.locator('.applicant-review-board-card table').elementHandle();
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await page.evaluate(async () => {
        // Screenshot tools briefly take focus, then return it to the browser.
        for (let index = 0; index < 3; index++) {
          window.dispatchEvent(new Event('blur'));
          window.dispatchEvent(new Event('focus'));
        }
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await page.waitForLoadState('networkidle');
      assert.equal(applicantReads, readsBeforeFocus, 'Taking a screenshot or returning focus must not reload applicants');
      assert(await list.evaluate(element => element.isConnected), 'Focus must keep the existing applicant table mounted');
      assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'Focus must keep the page scroll position');
    };
    await rowFor('Lee Wei Jie').scrollIntoViewIfNeeded();
    await assertFocusKeepsApplicants();

    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    await centered();
    assert.match(await modal().innerText(), /Lee Wei Jie/);
    assert.equal(await modal().locator('#applicant-decision-project').innerText(), 'Student: Lee Wei Jie');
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
    await modal().getByRole('button', { name: 'Reject', exact: true }).click();
    await modal().getByRole('alert').waitFor();
    assert.match(await modal().getByRole('alert').innerText(), /already has a confirmed/);
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();

    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    holdWrite = true;
    const started = new Promise(resolve => { announceWrite = resolve; });
    await modal().getByRole('button', { name: 'Approve', exact: true }).click();
    await started;
    assert(await modal().getByRole('button', { name: 'Saving…', exact: true }).isDisabled());
    assert(await modal().getByRole('button', { name: 'Cancel', exact: true }).isDisabled());
    await page.keyboard.press('Escape');
    assert.equal(await modal().count(), 1, 'Saving confirmation must stay open');
    releaseWrite();
    await modal().waitFor({ state: 'detached' });
    await actionStatusIs('Lee Wei Jie', 'Assigned');
    assert.equal(await page.locator('.selected-student-card .badge').innerText(), '2/2');
    assert.equal(await page.locator('.applicant-review-heading .badge').innerText(), '2');
    await disabled('Approve LOW EN ZI');
    assert(!(await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).isDisabled()), 'Quota should not prevent rejection');

    // Verify the same confirmation flow from the student profile.
    await page.getByRole('button', { name: 'Review LOW EN ZI', exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Reject LOW EN ZI', exact: true }).click();
    await modal().getByRole('button', { name: 'Reject', exact: true }).click();
    await modal().waitFor({ state: 'detached' });
    await page.locator('.ai-review-card .sticky-actions .badge.red').getByText('Rejected', { exact: true }).waitFor();
    await noDecisionButtons('LOW EN ZI');
    await openList();
    await actionStatusIs('LOW EN ZI', 'Rejected');
    assert.deepEqual(await actionOrder(), ['Rejected', 'Assigned to another project']);
    assert.equal(writes.length, 3, 'Only confirmed actions should send writes, including the simulated error');

    await page.getByRole('button', { name: 'Review Sara Lim', exact: true }).click();
    await page.locator('.ai-review-card .sticky-actions .badge.blue').getByText('Assigned to another project', { exact: true }).waitFor();
    await page.screenshot({ path: `${output}/student-profile-assigned-elsewhere.png`, fullPage: true });
    await noDecisionButtons('Sara Lim');
    const profileReadsBeforeFocus = applicantReads;
    await page.evaluate(async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.waitForLoadState('networkidle');
    assert.equal(applicantReads, profileReadsBeforeFocus, 'Returning focus on the student profile must not reload applicants');
    assert.equal(await page.getByRole('heading', { name: 'Student Profile', exact: true }).count(), 1);

    // Small-screen dialog sizing uses a fresh pending applicant fixture.
    applicants[0].is_allocated = false;
    applicants[0].review_status = 'Pending';
    applicants[0].review_policy = { ...applicants[0].review_policy, status: 'Open', can_submit: true, reason: 'Lecturer decisions are open.' };
    title.allocated_count = 1;
    await page.setViewportSize({ width: 390, height: 844 });
    await openList();
    await page.getByRole('button', { name: 'Approve Lee Wei Jie', exact: true }).click();
    await centered();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page should fit the mobile viewport');
    await page.screenshot({ path: `${output}/approve-confirmation-mobile.png`, fullPage: true });
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();

    // A rejected choice must show the student's active assignment elsewhere.
    applicants[0].is_allocated_elsewhere = true;
    applicants[0].review_status = 'Rejected';
    applicants[0].decision_reason = 'Another application was approved and a FYP title has been assigned.';
    applicants[0].review_policy = { ...applicants[0].review_policy, status: 'Completed', can_submit: false };
    title.student_names = ['Aisyah Nur Adlina Binti Azman'];
    await page.setViewportSize({ width: 1440, height: 1100 });
    await openList();
    await actionStatusIs('Lee Wei Jie', 'Assigned to another project');
    assert(await rowFor('Lee Wei Jie').evaluate(row => row.classList.contains('assigned-applicant-row')));
    assert(!(await rowFor('Lee Wei Jie').evaluate(row => row.classList.contains('rejected-applicant-row'))));
    await actionStatusIs('LOW EN ZI', 'Rejected');
    await page.screenshot({ path: `${output}/applicant-assigned-elsewhere.png`, fullPage: true });
    await page.getByRole('button', { name: 'Review Lee Wei Jie', exact: true }).click();
    await page.locator('.ai-review-card .sticky-actions .badge.blue').getByText('Assigned to another project', { exact: true }).waitFor();
    await noDecisionButtons('Lee Wei Jie');

    // The saved rejection reason, rather than the current clock, identifies expiry.
    applicants[3].review_policy = { ...applicants[3].review_policy, closes_at: '2021-01-01T00:00:00Z' };
    applicants.push({
      ...applicants[3], ranking_id: 999, student_id: 25, student_name: 'Expired Student',
      decision_reason: 'No decision submitted by supervisor before deadline.',
    });
    await openList();
    await actionStatusIs('Expired Student', 'Rejected. Deadline passed');
    await actionStatusIs('LOW EN ZI', 'Rejected');
    await actionStatusIs('Lee Wei Jie', 'Assigned to another project');
    assert(await rowFor('Expired Student').evaluate(row => row.classList.contains('rejected-applicant-row')));
    await page.screenshot({ path: `${output}/applicant-deadline-rejection.png`, fullPage: true });
    await page.getByRole('button', { name: 'Review Expired Student', exact: true }).click();
    await page.locator('.ai-review-card .sticky-actions .badge.red').getByText('Rejected. Deadline passed', { exact: true }).waitFor();
    assert.equal(await page.locator('.student-project-title-card .badge').count(), 0,
      'The rejection badge belongs in the Allocation score panel, not beneath the project title.');
    assert.equal(await page.getByText('Rejected. Deadline passed', { exact: true }).count(), 1,
      'The rejection badge must replace the plain status text without duplicates.');
    assert.equal(await page.getByText('No decision submitted by supervisor before deadline.', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/student-profile-deadline-rejection.png`, fullPage: true });
    await noDecisionButtons('Expired Student');
    assert.equal(writes.length, 3, 'Displaying existing assignments must not change application decisions');

    // Assigned students can be removed from either the list or their profile.
    const assignedName = 'Aisyah Nur Adlina Binti Azman';
    const removeName = `Remove ${assignedName} from this title`;
    await openList();
    const removalButton = page.getByRole('button', { name: removeName, exact: true });
    assert(!(await removalButton.isDisabled()), 'Final approval must still allow removal during review');
    await removalButton.click();
    await centered();
    assert.match(await modal().innerText(), /Remove this student from the project/);
    assert.match(await modal().innerText(), /Aisyah Nur Adlina/);
    await page.screenshot({ path: `${output}/remove-confirmation.png`, fullPage: true });
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, 3, 'Cancel removal must keep the assignment');

    await page.getByRole('button', { name: `Review ${assignedName}`, exact: true }).click();
    await page.locator('.sticky-actions').getByRole('button', { name: removeName, exact: true }).click();
    await modal().getByRole('button', { name: 'Remove', exact: true }).click();
    await modal().waitFor({ state: 'detached' });
    await page.getByRole('button', { name: `Approve ${assignedName}`, exact: true }).waitFor();
    assert(!(await page.getByRole('button', { name: `Approve ${assignedName}`, exact: true }).isDisabled()));
    assert.equal(title.allocated_count, 0, 'Removal must free the project place');
    assert(!title.student_names.includes(assignedName));
    await openList();
    assert.equal(await page.locator('.assigned-student-table').count(), 0, 'Removing the last assigned student must clear the top table');
    assert.equal(await page.locator('.selected-student-card .badge').innerText(), '0/2');
    assert.equal(await page.locator('.applicant-review-board-card tbody tr').filter({ has: page.getByRole('button', { name: assignedName, exact: true }) }).count(), 1, 'Removed students return to the Applicant List');
    await page.getByRole('button', { name: `Approve ${assignedName}`, exact: true }).click();
    await modal().getByRole('button', { name: 'Approve', exact: true }).click();
    await modal().waitFor({ state: 'detached' });
    await actionStatusIs(assignedName, 'Assigned');
    assert.equal(writes.length, 5, 'Removal and reassignment each need a confirmed action');
    assert.equal(title.allocated_count, 1);

    await page.setViewportSize({ width: 390, height: 844 });
    await openList();
    await page.getByRole('button', { name: removeName, exact: true }).click();
    await centered();
    await page.screenshot({ path: `${output}/remove-confirmation-mobile.png`, fullPage: true });
    await modal().getByRole('button', { name: 'Cancel', exact: true }).click();

    // Removal stops at the deadline without waiting for a page reload.
    applicants[1].unassign_policy.closes_at = new Date(Date.now() + 3000).toISOString();
    await page.setViewportSize({ width: 1440, height: 1100 });
    await openList();
    assert(!(await page.getByRole('button', { name: removeName, exact: true }).isDisabled()));
    await page.waitForFunction(name => [...document.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === name && button.disabled), removeName, { timeout: 6000 });
    await actionStatusIs(assignedName, 'Assigned');
    await page.screenshot({ path: `${output}/applicant-removal-deadline.png`, fullPage: true });
    assert.equal(writes.length, 5, 'Deadline must keep existing assignments unchanged');

    // An assigned-only project keeps its approved row above an empty Applicant List.
    applicants.splice(0, applicants.length, applicants[1]);
    await page.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: `View applicants for ${title.title}` }).click();
    await page.locator('.applicant-review-board-card .empty-table-message').waitFor();
    await actionStatusIs(assignedName, 'Assigned');
    assert.equal(await page.locator('.applicant-review-board-card .empty-table-message').innerText(), 'No application');
    assert.equal(await page.locator('.applicant-review-heading .badge').innerText(), '0');
    assert.equal(await page.locator('.selected-student-card .badge').innerText(), '1/2');
    assert.equal(await page.locator('.applicant-review-board-card .empty-table-message').evaluate(cell => getComputedStyle(cell).textAlign), 'center');
    await page.screenshot({ path: `${output}/assigned-table-empty-applicants.png`, fullPage: true });
    assert.deepEqual(errors, []);
    console.log('PASS: Applicant approvals/rejections, removal/reassignment from list and profile, deadline lock without reload, confirmation/cancel, API errors, quota and mobile layout; all requests mocked.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
