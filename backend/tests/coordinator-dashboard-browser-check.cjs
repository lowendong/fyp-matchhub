// Dashboard checks with every API mocked; no live faculty records are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = Number(process.env.COORDINATOR_DASHBOARD_CHECK_PORT || 5198);
const base = `http://127.0.0.1:${port}`;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-dashboard-'));
const user = { id: 7, role: 'coordinator', first_name: 'Coordinator', last_name: 'A' };
const now = '2026-10-03T12:00:00Z';
const topics = [6, 2, 4, 1, 5, 3].map(id => ({
  id, key: `lecturer:${id}`, title: id === 1 ? 'SmartAR Farm Explorer: An Intelligent Augmented Reality Agrotourism Engagement System for University Students in Malaysia' : `Research project ${id}`,
  status: 'pending', lecturer_name: `Dr Lecturer ${id}`, lecturer_user_id: id,
  department: id % 2 ? 'Software Engineering' : 'Artificial Intelligence',
  submitted_at: `2026-09-${String(20 + id).padStart(2, '0')}T09:00:00`, matches: [],
  description: 'Research project scope.', expected_outcome: 'An evaluated prototype.', quota: 1,
}));
const events = [
  { id: 1, title: 'Expired deadline', activity_id: 'monitoring', closes_at: '2026-10-02T12:00:00Z', status: 'Closed', can_submit: false },
  { id: 2, title: 'Ranking Round 1', activity_id: 'student_ranking', application_round: 1, closes_at: '2026-10-03T13:00:00Z' },
  { id: 3, title: 'Own title decisions', activity_id: 'lecturer_proposal_review', application_round: 1, opens_at: '2026-10-04T00:00:00Z', closes_at: '2026-10-05T12:00:00Z', status: 'Not open yet', can_submit: false },
  { id: 4, title: 'Viva reports', activity_id: 'viva', closes_at: '2026-10-03T18:30:00Z' },
  { id: 5, title: 'FYP briefing', activity_id: 'general', deadline_date: '2026-10-04', closes_at: null, status: 'Informational' },
  { id: 6, title: 'Final reports', activity_id: 'final_report', closes_at: '2026-10-09T12:00:00Z' },
].map(event => ({ status: 'Open', can_submit: true, opens_at: '2026-10-01T00:00:00Z', ...event }));
const assignments = ['unassigned', 'needs_review', 'ready', 'published', 'ready'].map((status, index) => ({
  id: status === 'unassigned' ? null : index + 1, project_allocation_id: index + 10,
  status, student_name: `Student ${index}`, project_title: `Allocated project ${index}`,
  panel_one_user_id: status === 'unassigned' ? null : 20, panel_two_user_id: status === 'unassigned' ? null : 21,
  issues: [],
}));

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', value => { if (value.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited: ${code}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.clock.install({ time: new Date(now) });
    const errors = [], writes = [];
    let mode = 'populated';
    let releaseReview;
    let reviewGate = Promise.resolve();
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(user => {
      sessionStorage.setItem('fypAuthToken', 'dashboard-test-token');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
      sessionStorage.setItem('fypAuthRole', user.role);
    }, user);
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${endpoint}`);
      assert.equal(request.headers().authorization, 'Bearer dashboard-test-token');
      const send = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (endpoint.endsWith('/auth/me')) return send(user);
      if (endpoint.endsWith('/topic-review/coordinator')) {
        if (mode === 'slow') await reviewGate;
        if (mode === 'review-error' || mode === 'all-error') return send({ detail: 'Unavailable' }, 503);
        return send({ topics: mode === 'empty' ? [] : topics, approved_topics: mode === 'empty' ? [] : Array.from({ length: 12 }, (_, id) => ({ id })), screening_available: false });
      }
      if (endpoint.includes('/topic-review/coordinator/proposals/')) return send(topics.find(topic => topic.id === Number(endpoint.split('/').pop())));
      if (mode === 'all-error') return send({ detail: 'Unavailable' }, 503);
      if (endpoint.endsWith('/deadlines/coordinator')) return send(mode === 'empty' ? [] : events);
      if (endpoint.endsWith('/template-files')) return send(mode === 'empty' ? [] : [{ id: 1 }, { id: 2 }]);
      if (endpoint.endsWith('/panels/coordinator/assignments')) return send({ assignments: mode === 'empty' ? [] : assignments, lecturers: [], conflicts: [], issues: [] });
      return send([]);
    });
    const open = async (waitUntil = 'networkidle') => {
      await page.goto(`${base}/coordinator/dashboard`, { waitUntil });
      await page.getByRole('heading', { name: 'Titles awaiting review', exact: true }).waitFor();
    };
    const countIs = async (label, value) => {
      const count = page.getByRole('button', { name: new RegExp(label) }).locator('strong');
      await count.filter({ hasText: new RegExp(`^${value}$`) }).waitFor();
      assert.equal(await count.innerText(), String(value));
    };
    const reviewRows = page.locator('.coordinator-dashboard-review-row');
    const deadlineRows = page.locator('.coordinator-dashboard-deadline-row');
    const noOverflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Dashboard fits the viewport.');

    await open();
    for (const [label, value] of [['Pending title review', 6], ['Approved titles', 12], ['Files uploaded', 2], ['Panels assigned', 4]]) await countIs(label, value);
    assert.equal(await page.getByRole('heading', { name: 'Coordinator tasks', exact: true }).count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Recent records', exact: true }).count(), 0);
    assert.equal(await reviewRows.count(), 5);
    assert.equal(await reviewRows.first().getAttribute('href'), '/coordinator/title-review/titles/1');
    assert.deepEqual(await reviewRows.evaluateAll(rows => rows.map(row => Number(row.getAttribute('href').split('/').pop()))), [1, 2, 3, 4, 5]);
    assert.equal(await deadlineRows.count(), 4);
    assert.deepEqual(await deadlineRows.locator('.coordinator-dashboard-row-copy > strong').allTextContents(), ['Ranking Round 1', 'Viva reports', 'FYP briefing', 'Own title decisions']);
    assert.equal(await page.getByText('Expired deadline', { exact: true }).count(), 0);
    assert.equal(await deadlineRows.filter({ hasText: 'Viva reports' }).locator('.coordinator-dashboard-calendar > strong').innerText(), '04', 'Date tile uses Malaysia time.');
    assert.match(await deadlineRows.filter({ hasText: 'Ranking Round 1' }).innerText(), /09:00 pm/i);
    assert.equal(await deadlineRows.filter({ hasText: 'Own title decisions' }).locator('.badge').innerText(), 'Upcoming');
    await noOverflow();
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });

    await reviewRows.first().focus();
    assert.equal(await reviewRows.first().evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
    await reviewRows.first().click();
    await page.waitForURL(`${base}/coordinator/title-review/titles/1`);
    await open();
    await deadlineRows.first().click();
    await page.waitForURL(`${base}/coordinator/deadlines`);
    await open();
    await page.getByRole('button', { name: /Panels assigned/ }).click();
    await page.waitForURL(`${base}/coordinator/panels`);
    await open();
    for (const width of [1280, 900, 600, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await noOverflow();
    }
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 1000 });
    assert(await page.locator('.coordinator-dashboard-columns').evaluate(node => node.scrollWidth <= node.clientWidth), 'Dashboard panels fit at 320px.');
    await page.setViewportSize({ width: 1440, height: 1000 });

    mode = 'slow';
    reviewGate = new Promise(resolve => { releaseReview = resolve; });
    await open('domcontentloaded');
    await page.locator('.coordinator-dashboard-deadline-row').first().waitFor();
    await countIs('Files uploaded', 2);
    await countIs('Pending title review', '—');
    await page.getByText('Loading submitted titles…', { exact: true }).waitFor();
    releaseReview();
    await reviewRows.first().waitFor();
    await countIs('Pending title review', 6);

    mode = 'review-error';
    await open();
    await page.getByText('Submitted titles could not be loaded.', { exact: true }).waitFor();
    await countIs('Pending title review', '—');
    await countIs('Files uploaded', 2);
    assert.equal(await deadlineRows.count(), 4);
    mode = 'populated';
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await reviewRows.first().waitFor();
    await countIs('Pending title review', 6);

    mode = 'all-error';
    await open();
    for (const label of ['Pending title review', 'Approved titles', 'Files uploaded', 'Panels assigned']) await countIs(label, '—');
    await page.getByRole('alert').filter({ hasText: 'Panel assignment count could not be loaded.' }).waitFor();
    await page.getByText('Deadlines could not be loaded.', { exact: true }).waitFor();
    await page.getByRole('alert').filter({ hasText: 'Uploaded file count could not be loaded.' }).waitFor();
    assert.equal(await page.getByText('No titles awaiting review', { exact: true }).count(), 0, 'An API failure must not look like an empty queue.');

    mode = 'empty';
    await open();
    for (const label of ['Pending title review', 'Approved titles', 'Files uploaded', 'Panels assigned']) await countIs(label, 0);
    await page.getByRole('heading', { name: 'No titles awaiting review', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'No upcoming deadlines', exact: true }).waitFor();
    assert.equal(await reviewRows.count(), 0);
    assert.equal(await deadlineRows.count(), 0);
    await page.screenshot({ path: path.join(output, 'empty.png'), fullPage: true });

    mode = 'populated';
    await open();
    await page.clock.fastForward(3600001);
    assert.equal(await deadlineRows.filter({ hasText: 'Ranking Round 1' }).count(), 0, 'Expired deadlines leave the overview without reloading.');
    assert.deepEqual(writes, [], 'No API mutations.');
    assert.deepEqual(errors, [], 'No browser runtime errors.');
    console.log(`PASS: live counts, review ordering and links, Malaysia deadlines, responsive layout, independent loading, retry, empty/error states, and deadline expiry. Screenshots: ${output}`);
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
