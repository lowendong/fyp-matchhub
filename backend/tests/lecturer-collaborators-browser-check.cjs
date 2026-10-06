// All API calls are intercepted. No real faculty accounts or records are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const port = Number(process.env.COLLABORATOR_CHECK_PORT || 5206);
const base = `http://127.0.0.1:${port}`;
const output = process.env.COLLABORATOR_CHECK_OUTPUT || 'tmp/lecturer-collaborators-browser';
const fixtures = [
  { id: 1, source_type: 'ranked_title', student_name: 'Ranked Student One', matric_number: 'R001', project_title: 'SmartAR Farm Explorer: An Intelligent Augmented Reality Agrotourism Engagement System for University Students in Malaysia', name: 'Community Partner', email: 'community@example.test' },
  { id: 2, source_type: 'ranked_title', student_name: 'Ranked Student Two', matric_number: 'R002', project_title: 'Software Project Risk Tracking and Mitigation Planning System', name: 'Industry Partner', email: 'industry@example.test' },
  { id: 3, source_type: 'own_proposal', student_name: 'Own Title Student', matric_number: null, project_title: 'Community Recipe Recommendation Platform', name: 'Local Food Community', email: 'food.community@example.test' },
];
const errors = [];

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout. Run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject);
      server.once('exit', code => reject(Error(`Preview exited ${code}`)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const [name, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport });
      const user = { id: 15, role: 'lecturer', first_name: 'Lecturer', last_name: 'Test', email: 'supervisor@example.test' };
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'collaboration-ui-check');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, user);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      let rows = [...fixtures], fail = false, hold = true, release;
      const responseReady = new Promise(resolve => { release = resolve; });
      await page.route('**/api/**', async route => {
        assert.equal(route.request().method(), 'GET', 'Collaboration list must be read-only');
        const path = new URL(route.request().url()).pathname;
        assert(!path.endsWith('/collaborator/progress'), 'Lecturer must use their supervised collaborator list');
        let body = [];
        if (path.endsWith('/auth/me')) body = user;
        else if (path.endsWith('/collaborator-requests/lecturer')) {
          if (hold) await responseReady;
          if (fail) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Collaborator list temporarily unavailable.' }) });
          body = { requests: rows };
        }
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.goto(`${base}/lecturer/collaboration`, { waitUntil: 'domcontentloaded' });
      await page.getByText('Loading approved collaborators…', { exact: true }).waitFor();
      hold = false;
      release();
      const table = page.getByRole('table');
      await table.getByText('Ranked Student One', { exact: true }).waitFor();
      assert.equal(await table.locator('tbody tr').count(), 2);
      assert.equal(await table.getByText('Own Title Student', { exact: true }).count(), 0);
      assert.equal(await table.getByText('R001', { exact: true }).count(), 1);
      assert.equal(await table.getByRole('link', { name: 'community@example.test', exact: true }).getAttribute('href'), 'mailto:community@example.test');
      assert.equal(await page.locator('.collaborator-progress-overview').count(), 0);
      const first = page.getByRole('button', { name: 'Pathway 1 · Ranked title', exact: true });
      const second = page.getByRole('button', { name: 'Pathway 2 · Propose Own Title', exact: true });
      assert.equal(await first.getAttribute('aria-pressed'), 'true');
      await page.screenshot({ path: `${output}/${name}-pathway-1.png`, fullPage: true });
      await second.click();
      assert.equal(await second.getAttribute('aria-pressed'), 'true');
      assert.equal(await first.getAttribute('aria-pressed'), 'false');
      assert.equal(await table.locator('tbody tr').count(), 1);
      assert.equal(await table.getByText('Community Recipe Recommendation Platform', { exact: true }).count(), 1);
      assert.equal(await table.getByText('Ranked Student One', { exact: true }).count(), 0);
      assert.match(await table.getAttribute('aria-label'), /Pathway 2/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Page must fit its viewport');
      const buttonBox = await second.boundingBox();
      assert(buttonBox.x >= 0 && buttonBox.x + buttonBox.width <= viewport.width, 'Pathway buttons must fit mobile');
      await page.screenshot({ path: `${output}/${name}-pathway-2.png`, fullPage: true });
      await first.focus();
      await first.press('Space');
      assert.equal(await table.locator('tbody tr').count(), 2);

      // Re-fetch on focus so coordinator revocations disappear promptly.
      rows = [];
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await table.getByText('No approved collaborators for Pathway 1 yet.', { exact: true }).waitFor();
      await second.click();
      await table.getByText('No approved collaborators for Pathway 2 yet.', { exact: true }).waitFor();
      fail = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByRole('alert').waitFor();
      assert.equal(await page.getByRole('table').count(), 0, 'Failed refresh must not show stale approvals');
      fail = false;
      rows = [...fixtures];
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await page.getByRole('table').getByText('Own Title Student', { exact: true }).waitFor();
      assert.equal(await page.getByRole('alert').count(), 0);
      await context.close();
    }

    // Collaborator accounts still use their existing progress page.
    const context = await browser.newContext();
    const partner = { id: 8, role: 'collaborator', first_name: 'Partner', last_name: 'Test' };
    await context.addInitScript(user => {
      sessionStorage.setItem('fypAuthToken', 'collaboration-ui-check');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
      sessionStorage.setItem('fypAuthRole', user.role);
    }, partner);
    const page = await context.newPage();
    const calls = [];
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      calls.push(path);
      const body = path.endsWith('/auth/me') ? partner : path.endsWith('/collaborator/progress')
        ? { summary: { total_projects: 0, in_progress: 0, completed: 0, not_started: 0 }, projects: [] } : [];
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(`${base}/collaborator/progress`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Project Progress', exact: true }).waitFor();
    assert(calls.some(path => path.endsWith('/collaborator/progress')));
    assert(!calls.some(path => path.endsWith('/collaborator-requests/lecturer')));
    assert.deepEqual(errors, []);
    console.log('PASS: lecturer tables switch by pathway, real contact fields, desktop/mobile layout, loading/empty/error/retry states, approval refresh, and collaborator progress remains available.');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
