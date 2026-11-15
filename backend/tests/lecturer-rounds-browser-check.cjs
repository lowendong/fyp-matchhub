// All API calls are mocked; this check never changes student records.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const port = Number(process.env.LECTURER_ROUNDS_CHECK_PORT || 5193);
const base = `http://127.0.0.1:${port}`;
const output = process.env.LECTURER_ROUNDS_CHECK_OUTPUT || 'output/lecturer-rounds';
const expiredDecisionReason = 'Decision deadline passed without a lecturer decision.';
const policy = (round, state = 'Open') => ({
  activity_id: 'lecturer_ranking_review', application_round: round,
  status: state, can_submit: state === 'Open',
  reason: state === 'Completed' ? 'This application already has a final decision.' : state === 'Closed' ? 'The decision deadline has passed.' : 'Decisions are open.',
  opens_at: '2020-01-01T00:00:00Z', closes_at: state === 'Closed' ? '2021-01-01T00:00:00Z' : '2099-01-01T00:00:00Z',
});
const title = { id: 101, title: 'Round-aware allocation portal', status: 'approved', quota: 2, allocated_count: 0, applicant_count: 5, pending_applicant_count: 3, student_names: [] };
const ranked = (studentId, name, round, extras = {}) => ({
  student_id: studentId, student_name: name, student_email: 'student@test.local', matric_number: `WIA${studentId}`,
  fyp_title_id: 101, application_round: round, rank_position: 1, review_status: 'Pending',
  submitted_at: '2026-09-01T00:00:00Z', review_policy: policy(round), score_components: [], ...extras,
});
const applicants = [
  ranked(21, 'Returning Student', 1, { review_status: 'Rejected', review_policy: policy(1, 'Completed'), decision_reason: expiredDecisionReason }),
  ranked(21, 'Returning Student', 2),
  ranked(22, 'Overdue Student', 2, { review_policy: policy(2, 'Closed') }),
  ranked(23, 'Missing Policy Student', 2, { review_policy: null }),
  ranked(24, 'Manually Rejected Student', 1, { review_status: 'Rejected', review_policy: policy(1, 'Completed'), decision_reason: 'Rejected by supervising lecturer.' }),
];
const proposal = (id, round, status = 'Submitted', state = 'Open') => ({
  id, student_id: 30, student_name: 'Proposal Student', student_email: 'proposal@test.local', student_matric_number: 'WIA30',
  title: `Student proposal round ${round}`, application_round: round, status,
  submitted_at: '2026-09-01T00:00:00Z', description: 'A useful student project.', outcome: 'Working prototype.',
  can_review: status === 'Submitted',
  review_policy: { ...policy(round, state), activity_id: 'lecturer_proposal_review' },
  decision_reason: status === 'Rejected' ? 'Rejected at the Round 1 deadline.' : null,
  similarity_review: { screening_available: true, review_token: `token-${id}`, content_hash: `hash-${id}`, matches: [] },
});
const proposals = [
  proposal(301, 1, 'Rejected', 'Completed'), proposal(302, 2),
  { ...proposal(303, 2, 'Submitted', 'Closed'), student_name: 'Overdue Proposal Student', title: 'Overdue proposal' },
  { ...proposal(304, 1, 'Rejected', 'Completed'), student_id: 31, student_name: 'Expired Proposal Student',
    title: 'Deadline expired proposal', decision_reason: expiredDecisionReason, lecturer_response: expiredDecisionReason },
];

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
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'lecturer-round-check');
      sessionStorage.setItem('fypAuthRole', 'lecturer');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Review', last_name: 'Lecturer' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url()), endpoint = url.pathname;
      let body = [];
      if (request.method() === 'POST' && endpoint.endsWith('/allocations/21')) {
        writes.push({ path: endpoint, round: url.searchParams.get('application_round') });
        assert.equal(url.searchParams.get('application_round'), '2');
        Object.assign(applicants[1], { review_status: 'Approved', is_allocated: true, review_policy: policy(2, 'Completed') });
        title.allocated_count = 1;
        body = { message: 'Decision saved.' };
      } else if (request.method() === 'PATCH' && endpoint.endsWith('/own-proposals/302')) {
        writes.push({ path: endpoint, decision: request.postDataJSON().status });
        Object.assign(proposals[1], { status: 'Approved', review_policy: { ...policy(1, 'Completed'), activity_id: 'lecturer_proposal_review' }, reviewed_at: '2026-10-02T10:00:00Z' });
        body = proposals[1];
      } else if (endpoint.endsWith('/fyp-titles/lecturer/mine')) body = [title];
      else if (endpoint.endsWith('/titles/101/applicants')) body = applicants;
      else if (endpoint.endsWith('/lecturer/own-proposals/quota')) body = { proposal_quota: 2 };
      else if (endpoint.endsWith('/lecturer/own-proposals')) body = proposals;
      else if (endpoint.endsWith('/lecturer/submissions')) body = { submissions: [] };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: `View applicants for ${title.title}` }).click();
    await page.getByRole('button', { name: 'Approve Returning Student', exact: true }).waitFor();
    const historicalRow = page.locator('.applicant-review-board-card tbody tr')
      .filter({ has: page.getByRole('button', { name: 'Returning Student', exact: true }) })
      .filter({ has: page.locator('.applicant-action-status').getByText('Rejected. Deadline passed', { exact: true }) });
    await historicalRow.locator('.applicant-action-status').getByText('Rejected. Deadline passed', { exact: true }).waitFor();
    assert.equal(await historicalRow.getByRole('button', { name: /^Approve / }).count(), 0, 'Historical rejection must never gain actions after a later allocation');
    const manuallyRejectedRow = page.locator('.applicant-review-board-card tbody tr')
      .filter({ has: page.getByRole('button', { name: 'Manually Rejected Student', exact: true }) });
    await manuallyRejectedRow.locator('.applicant-action-status').getByText('Rejected', { exact: true }).waitFor();
    assert.equal(await manuallyRejectedRow.getByText('Rejected. Deadline passed', { exact: true }).count(), 0, 'Manual rejection must not be presented as deadline expiry');
    assert.equal(await manuallyRejectedRow.getByRole('button', { name: /^Approve |^Reject / }).count(), 0);
    assert(await page.getByRole('button', { name: 'Approve Overdue Student', exact: true }).isDisabled());
    assert(await page.getByRole('button', { name: 'Reject Overdue Student', exact: true }).isDisabled());
    assert(await page.getByRole('button', { name: 'Approve Missing Policy Student', exact: true }).isDisabled());
    await page.screenshot({ path: `${output}/ranked-round-history.png`, fullPage: true });
    await page.getByRole('button', { name: 'Approve Returning Student', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    await historicalRow.locator('.applicant-action-status').getByText('Rejected. Deadline passed', { exact: true }).waitFor();
    assert.equal(writes[0].round, '2');

    await page.goto(`${base}/lecturer/student-titles`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Rejected', exact: true }).waitFor();
    assert.equal(await page.getByText('Pathway 2 lecturer decisions', { exact: true }).count(), 0, 'The proposal workload panel should be removed');
    assert.equal(await page.locator('.activity-deadline-notice').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 0, 'The proposal list Refresh button should be removed');
    assert.equal(await page.getByRole('columnheader', { name: 'Round', exact: true }).count(), 0);
    const expiredProposalRow = page.locator('.own-proposal-inbox-card tbody tr')
      .filter({ has: page.getByRole('button', { name: 'Deadline expired proposal', exact: true }) });
    await expiredProposalRow.getByText('Rejected. Deadline passed', { exact: true }).waitFor();
    assert.equal(await expiredProposalRow.getByText(expiredDecisionReason, { exact: true }).count(), 0, 'The short expiry status should replace the duplicate generated reason');
    const manualProposalRow = page.locator('.own-proposal-inbox-card tbody tr')
      .filter({ has: page.getByRole('button', { name: 'Student proposal round 1', exact: true }) });
    await manualProposalRow.getByText('Rejected', { exact: true }).waitFor();
    const manualDecisionCell = manualProposalRow.locator('td').nth(3);
    assert.equal((await manualDecisionCell.innerText()).trim(), 'Rejected', 'Manual rejection history should show only its status');
    assert.equal(await manualDecisionCell.locator('.table-subtext').count(), 0, 'Manual rejection history should not show a supplemental reason');
    const expiredDecisionCell = expiredProposalRow.locator('td').nth(3);
    assert.equal((await expiredDecisionCell.innerText()).trim(), 'Rejected. Deadline passed');
    assert.equal(await expiredDecisionCell.locator('.table-subtext').count(), 0, 'Deadline rejection history should show only its short status');
    await page.getByRole('button', { name: 'Student proposal round 1', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Approve proposal from Proposal Student', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Reject proposal from Proposal Student', exact: true }).count(), 0);
    assert.equal(await page.getByText('Pathway 2 application', { exact: true }).count(), 0, 'The proposal detail application panel should be removed');
    assert.equal(await page.locator('.activity-deadline-notice').count(), 0);
    await page.goto(`${base}/lecturer/student-titles`, { waitUntil: 'networkidle' });
    assert(await page.getByRole('button', { name: 'Approve proposal from Overdue Proposal Student', exact: true }).isEnabled(), 'Retired deadlines cannot disable proposal approval');
    assert(await page.getByRole('button', { name: 'Reject proposal from Overdue Proposal Student', exact: true }).isEnabled(), 'Retired deadlines cannot disable proposal rejection');
    assert.equal(await page.locator('.own-proposal-inbox-card .review-deadline').count(), 0);
    assert.equal(await page.getByRole('columnheader', { name: 'Submitted / decision deadline' }).count(), 0);
    await page.getByRole('button', { name: 'Approve proposal from Proposal Student', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Approve', exact: true }).click();
    await page.locator('.approved-own-proposal-card').getByRole('button', { name: 'Student proposal round 2', exact: true }).waitFor();
    assert.equal(writes[1].path.endsWith('/302'), true);
    await page.screenshot({ path: `${output}/proposal-round-history.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${output}/proposal-round-history-mobile.png`, fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Proposal history should fit mobile viewport');
    assert.deepEqual(errors, []);
    console.log('PASS: Deadline-expired ranked choices use Rejected. Deadline passed while manual rejection stays Rejected; removed Pathway 2 workload/application panels and Refresh button; round-specific mutations, historical decisions, overdue and missing-policy controls, proposal history and mobile layout; all requests mocked.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
