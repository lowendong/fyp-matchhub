// Isolated fixtures: all API requests are intercepted; no live records change.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const port = Number(process.env.COLLABORATOR_DETAIL_CHECK_PORT || 5207);
const base = `http://127.0.0.1:${port}`;
const output = process.env.COLLABORATOR_DETAIL_CHECK_OUTPUT || 'tmp/collaborator-project-details';
const user = { id: 8, role: 'collaborator', first_name: 'Community', last_name: 'Partner', email: 'partner@example.test' };
const at = new Date().toISOString();
function project(id, title, source = 'ranked_title') {
  return { project_allocation_id: id, project_title: title, project_area: 'Software Engineering',
    source_type: source, student_name: `Student ${id}`, matric_number: `M${id}`, student_email: `student${id}@example.test`,
    supervisor_name: 'Lecturer Test', supervisor_email: 'supervisor@example.test',
    description: `Description for project ${id}.\nBuild a useful community platform.`, expected_outcome: `Evaluated prototype ${id}.`,
    tools: 'React, Python', required_skills: source === 'ranked_title' ? 'Database Design, Web Development' : null,
    preferred_skills: source === 'ranked_title' ? 'Data Visualization' : null,
    prerequisite_courses: source === 'ranked_title' ? 'Software Engineering' : null,
    overall_status: id === 41 ? 'Not started' : 'In progress', submitted_count: id === 41 ? 0 : 1,
    total_milestones: 3, progress_percentage: id === 41 ? 0 : 33,
    milestones: ['monitoring', 'viva', 'final_report'].map((type, index) => ({ type, label: ['Monitoring', 'Viva', 'Final Report'][index], is_submitted: id !== 41 && index === 0, submitted_at: id !== 41 && index === 0 ? at : null })),
  };
}
const fixtures = [
  project(41, 'SmartAR Farm Explorer: An Intelligent Augmented Reality Agrotourism Engagement System for University Students in Malaysia'),
  project(42, 'Code Review and Programming Style Feedback System for Student Software Projects'),
  project(43, 'Community Food Recommendation Platform', 'own_proposal'),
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
      const context = await browser.newContext({ viewport, timezoneId: 'America/Los_Angeles' });
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'collaborator-details-ui-check');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, user);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      let rows = [...fixtures], failList = false, failDetails = false, revoked = false;
      let hold = true, release;
      const ready = new Promise(resolve => { release = resolve; });
      await page.route('**/api/**', async route => {
        assert.equal(route.request().method(), 'GET', 'Project browsing must not change data');
        const path = new URL(route.request().url()).pathname;
        let body = [];
        if (path.endsWith('/auth/me')) body = user;
        else if (path.endsWith('/collaborator/progress')) {
          if (hold) await ready;
          if (failList) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Project list temporarily unavailable.' }) });
          body = { summary: { total_projects: rows.length, in_progress: rows.filter(row => row.overall_status === 'In progress').length, completed: 0, not_started: rows.filter(row => row.overall_status === 'Not started').length }, projects: rows };
        } else if (/\/collaborator\/progress\/\d+$/.test(path)) {
          const id = Number(path.split('/').pop());
          if (failDetails) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Project details temporarily unavailable.' }) });
          const selected = rows.find(row => row.project_allocation_id === id);
          if (!selected || revoked) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Project not found or collaboration is no longer approved.' }) });
          body = selected;
        }
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      });

      await page.goto(`${base}/collaborator/progress`, { waitUntil: 'domcontentloaded' });
      await page.getByText('Loading project progress…', { exact: true }).waitFor();
      hold = false; release();
      const table = () => page.getByRole('table', { name: 'My related projects', exact: true });
      await table().getByRole('link', { name: fixtures[0].project_title, exact: true }).waitFor();
      assert.equal(await table().locator('tbody tr').count(), 3);
      assert.deepEqual(await table().getByRole('columnheader').allTextContents(), ['No', 'Project title', 'Student', 'Supervisor']);
      assert.equal(await table().getByRole('link', { name: 'student41@example.test', exact: true }).getAttribute('href'), 'mailto:student41@example.test');
      assert.equal(await table().getByRole('link', { name: 'supervisor@example.test', exact: true }).count(), 3);
      assert.equal(await page.locator('.collaborator-milestone-list').count(), 0, 'Milestones should be on details only');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.screenshot({ path: `${output}/${name}-list.png`, fullPage: true });
      await table().getByRole('link', { name: fixtures[0].project_title, exact: true }).click();
      await page.getByRole('heading', { name: 'Project Details', exact: true }).waitFor();
      await page.getByRole('heading', { name: fixtures[0].project_title, exact: true }).waitFor();
      assert(page.url().endsWith('/collaborator/progress/projects/41'));
      assert.equal(await page.evaluate(() => scrollY), 0);
      assert.match(await page.locator('.collaborator-details-section').first().innerText(), /Description for project 41/);
      assert.equal(await page.getByRole('heading', { name: 'Required skills', exact: true }).count(), 1);
      assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '0');
      assert.equal(await page.locator('.collaborator-milestone').count(), 3);
      assert.equal(await page.getByRole('button', { name: 'Progress Tracking', exact: true }).getAttribute('class'), 'portal-nav-item active');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.screenshot({ path: `${output}/${name}-ranked-details.png`, fullPage: true });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: fixtures[0].project_title, exact: true }).waitFor();
      await page.getByRole('button', { name: 'Back to project list', exact: true }).click();
      await table().getByRole('link', { name: fixtures[2].project_title, exact: true }).waitFor();
      await table().getByRole('link', { name: fixtures[2].project_title, exact: true }).click();
      await page.getByRole('heading', { name: fixtures[2].project_title, exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Required skills', exact: true }).count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Tools', exact: true }).count(), 1);
      assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '33');
      await page.screenshot({ path: `${output}/${name}-own-details.png`, fullPage: true });

      // Direct links, unavailable projects, retries and revoked approvals.
      await page.goto(`${base}/collaborator/progress/projects/43`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: fixtures[2].project_title, exact: true }).waitFor();
      failDetails = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByRole('alert').waitFor();
      failDetails = false;
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await page.getByRole('heading', { name: fixtures[2].project_title, exact: true }).waitFor();
      revoked = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent.includes('Project not found or collaboration is no longer approved.'));
      assert.equal(await page.locator('.collaborator-project-details-card').count(), 0, 'Revoked collaboration must hide cached details');
      revoked = false;
      await page.goto(`${base}/collaborator/progress/projects/99999`, { waitUntil: 'networkidle' });
      await page.getByRole('alert').waitFor();
      await page.getByRole('button', { name: 'Back to project list', exact: true }).click();
      await table().waitFor();

      if (name === 'desktop') {
        rows = [...fixtures, ...Array.from({ length: 18 }, (_, i) => project(100 + i, `Additional project ${i + 1}`))];
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(() => document.querySelectorAll('.collaborator-project-table tbody tr').length === 21);
        const target = table().getByRole('link', { name: 'Additional project 10', exact: true });
        await target.scrollIntoViewIfNeeded();
        const scrollBefore = await page.evaluate(() => scrollY);
        assert(scrollBefore > 300);
        await target.click();
        await page.getByRole('heading', { name: 'Additional project 10', exact: true }).waitFor();
        assert.equal(await page.evaluate(() => scrollY), 0);
        await page.getByRole('button', { name: 'Back to project list', exact: true }).click();
        await table().waitFor();
        assert(Math.abs(await page.evaluate(() => scrollY) - scrollBefore) <= 1, 'Back button should restore list scroll');
        await target.click();
        await page.getByRole('heading', { name: 'Additional project 10', exact: true }).waitFor();
        await page.goBack();
        await table().waitFor();
        assert(Math.abs(await page.evaluate(() => scrollY) - scrollBefore) <= 1, 'Browser Back should restore list scroll');
      }
      rows = [];
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByText('No related projects yet', { exact: true }).waitFor();
      failList = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByRole('alert').waitFor();
      failList = false; rows = [...fixtures];
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await table().waitFor();
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log('PASS: compact project/contact table, both pathways link to full details, refresh/direct links, progress, back scroll restoration, access errors/revocation/retry, desktop/mobile layout.');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
