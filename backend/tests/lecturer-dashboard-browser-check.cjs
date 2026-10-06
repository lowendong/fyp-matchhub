// Focused dashboard UI verification. Every API request is mocked; no records are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const port = Number(process.env.DASHBOARD_CHECK_PORT || 5182);
const base = `http://127.0.0.1:${port}`;
const output = process.env.DASHBOARD_CHECK_OUTPUT || 'output/lecturer-dashboard';
const titles = [
  { id: 101, title: 'Accessible Campus Navigation Platform', status: 'approved', allocated_count: 1, student_names: ['Sara Lim'] },
  { id: 102, title: 'Research Dataset Discovery Portal', status: 'approved', allocated_count: 0, student_names: [] },
  { id: 103, title: 'Energy Usage Analytics for University Buildings', status: 'pending', allocated_count: 0, student_names: [] },
  { id: 104, title: 'Community Equipment Lending System', status: 'draft', allocated_count: 0, student_names: [] },
].map((item, index) => ({
  ...item, lecturer_user_id: 7, quota: 1, similarity_score: 0, duplicate_risk: 'Low', pending_applicant_count: 0,
  description: 'A focused academic project with an evaluated prototype.',
  required_skills: 'React, Python', preferred_skills: '', tools: 'React, FastAPI',
  created_at: `2026-09-${14 - index}T09:00:00`, updated_at: `2026-09-${14 - index}T09:00:00`,
}));
const proposals = [
  { id: 201, title: 'Interactive Revision Planner', student_name: 'Amir Hassan', status: 'Submitted' },
  { id: 202, title: 'Library Space Availability Assistant', student_name: 'Mei Tan', status: 'Submitted' },
  { id: 203, title: 'Approved Student Project', student_name: 'Sara Lim', status: 'Approved' },
  { id: 204, title: 'Archived Student Proposal', student_name: 'Daniel Lee', status: 'Rejected' },
].map((item, index) => ({
  ...item, student_id: 20 + index, lecturer_user_id: 7,
  application_round: 1,
  review_policy: {
    activity_id: 'lecturer_proposal_review', application_round: 1,
    status: ['Approved', 'Rejected'].includes(item.status) ? 'Completed' : 'Open',
    can_submit: !['Approved', 'Rejected'].includes(item.status),
    opens_at: '2020-01-01T00:00:00Z', closes_at: '2099-01-01T00:00:00Z',
    reason: 'Lecturer decisions are open.',
  },
  submitted_at: `2026-09-${14 - index}T10:00:00`, originality_status: 'pending',
  description: 'A student-proposed academic project.', outcome: 'An evaluated prototype.',
}));
const submissions = [
  { id: 301, submission_type: 'monitoring', student_name: 'Sara Lim', can_evaluate: true, evaluation: null, relationship: 'Panel 1' },
  { id: 302, submission_type: 'viva', student_name: 'Harith Ismail', can_evaluate: true, evaluation: { status: 'draft', criteria: [] }, relationship: 'Panel 1' },
  { id: 303, submission_type: 'viva', student_name: 'Nina Chong', can_evaluate: true, evaluation: { status: 'published', criteria: [] }, relationship: 'Panel 2' },
  { id: 304, submission_type: 'final_report', student_name: 'Arjun Kumar', can_evaluate: false, evaluation: null, relationship: 'Supervisor' },
].map((item, index) => ({
  ...item, project_allocation_id: 401 + index, student_user_id: 20 + index,
  project_title: titles[index].title, matric_number: `WIA23000${index}`,
  file_name: 'project-report.pdf', status: 'Submitted', rubric: [],
  submitted_at: `2026-09-${14 - index}T12:00:00`, updated_at: `2026-09-${14 - index}T12:00:00`,
  rating_options: [], overall_result_options: [],
}));

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      let stderr = '';
      server.stderr.on('data', chunk => { stderr += chunk.toString(); });
      server.stdout.on('data', chunk => {
        if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); }
      });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited (${code}): ${stderr}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [], writes = [], requested = new Set();
    let fixtureMode = 'populated';
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'lecturer-ui-test-token');
      sessionStorage.setItem('fypAuthRole', 'lecturer');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Aisha', last_name: 'Rahman' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      requested.add(endpoint);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${endpoint}`);
      assert.equal(request.headers().authorization, 'Bearer lecturer-ui-test-token');
      let data = [];
      if (endpoint.endsWith('/fyp-titles/lecturer/mine')) data = fixtureMode === 'empty' ? [] : titles;
      if (endpoint.endsWith('/applications/lecturer/own-proposals')) {
        if (fixtureMode === 'partial-error') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Proposal service temporarily unavailable.' }) });
        data = fixtureMode === 'empty' ? [] : proposals;
      }
      if (endpoint.endsWith('/academic-project/lecturer/submissions')) data = { submissions: fixtureMode === 'empty' ? [] : submissions };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });

    const metric = label => page.getByRole('button', { name: new RegExp(label) });
    const countIs = async (label, expected) => {
      const text = await metric(label).innerText();
      assert.match(text, new RegExp(`(^|\\s)${expected}(\\s|$)`), `${label} should display ${expected}: ${text}`);
    };
    const openDashboard = async () => {
      await page.goto(`${base}/lecturer/dashboard`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Welcome Aisha Rahman!', exact: true }).waitFor();
    };
    const noOverflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Dashboard must fit the viewport without horizontal scrolling.');

    await openDashboard();
    await countIs('FYP titles', 4);
    assert.equal(await page.getByRole('heading', { name: 'At a glance', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Manage projects', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 0);
    assert.equal(await page.locator('.ld-metric-bottom').count(), 0);
    assert.equal(await page.locator('.ld-panel-heading p').count(), 0);
    await countIs('Student title to review', 2);
    await countIs('Evaluations to complete', 2);
    await page.getByRole('heading', { name: 'My FYP titles', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Needs your review', exact: true }).waitFor();
    assert((await page.locator('body').innerText()).includes(titles[0].title));
    assert.equal(await page.getByText('AI-Based Student Project Recommendation System', { exact: true }).count(), 0);
    assert.equal(await page.getByText(/Fit \d+%/).count(), 0);
    await noOverflow();
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow();
    assert.equal(await page.getByRole('button', { name: 'Open Q&A Chatbot Agent' }).count(), 0, 'Student-only chatbot shortcut should not cover lecturer content.');
    await page.screenshot({ path: `${output}/mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.getByRole('region', { name: 'My FYP titles' }).getByRole('button', { name: new RegExp(titles[0].title) }).click();
    await page.waitForURL(`${base}/lecturer/projects`);
    await openDashboard();
    await page.getByRole('region', { name: 'Needs your review' }).getByRole('button', { name: new RegExp(proposals[0].title) }).click();
    await page.waitForURL(`${base}/lecturer/student-titles`);
    await openDashboard();
    await page.getByRole('region', { name: 'Needs your review' }).getByRole('button', { name: new RegExp(`Monitoring evaluation ${titles[0].title}`) }).click();
    await page.waitForURL(`${base}/lecturer/academic-project/evaluations/301`);
    await openDashboard();
    await metric('Evaluations to complete').click();
    await page.waitForURL(`${base}/lecturer/academic-project/submissions`);

    fixtureMode = 'partial-error';
    await openDashboard();
    assert.match(await metric('Student title to review').getAttribute('aria-label'), /Unavailable/i);
    assert.match(await metric('Student title to review').innerText(), /—/);
    await page.getByRole('alert').filter({ hasText: 'Unable to load: Student proposals.' }).waitFor();
    await countIs('FYP titles', 4);
    await countIs('Evaluations to complete', 2);
    await page.screenshot({ path: `${output}/partial-error.png`, fullPage: true });

    fixtureMode = 'empty';
    await openDashboard();
    await countIs('FYP titles', 0);
    await countIs('Student title to review', 0);
    await countIs('Evaluations to complete', 0);
    await page.getByRole('heading', { name: 'No FYP titles yet', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'You’re up to date', exact: true }).waitFor();
    assert.equal(await page.getByText(titles[0].title, { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/empty.png`, fullPage: true });

    for (const endpoint of ['/fyp-titles/lecturer/mine', '/applications/lecturer/own-proposals', '/academic-project/lecturer/submissions']) {
      assert([...requested].some(path => path.endsWith(endpoint)), `Dashboard should fetch ${endpoint}.`);
    }
    assert.deepEqual(writes, [], 'Dashboard verification must not write data.');
    assert.deepEqual(errors, [], 'No uncaught browser errors expected.');
    console.log('PASS: live dashboard counts, status filtering, navigation, partial-error and empty states, desktop/mobile layout; all APIs mocked and no writes.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
