// All API requests are mocked; no published university announcements are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const port = Number(process.env.ANNOUNCEMENTS_CHECK_PORT || 5221);
const base = `http://127.0.0.1:${port}`;
const output = process.env.ANNOUNCEMENTS_CHECK_OUTPUT || 'output/announcements';
const records = [
  { id: 1, title: 'Published reminder', audience: 'All Department' },
  { id: 2, title: 'Legacy reminder', audience: 'Final Year Students' },
  { id: 3, title: 'Department reminder', audience: 'Software Engineering' },
].map(record => ({ ...record, message: 'Important FYP reminder.', published_by_user_id: 7,
  created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z' }));
records[0].message = 'First reminder line.\n\nSecond line: https://example.test/' + 'guide'.repeat(35) + '\n<script>This must display as text.</script>';
const errors = [], writes = [];
let failDelete = false, deleteGate = null, nextId = 4;

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited ${code}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    fs.mkdirSync(output, { recursive: true });
    async function pageFor(role) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(role => {
        sessionStorage.setItem('fypAuthToken', 'announcement-ui-test');
        sessionStorage.setItem('fypAuthRole', role);
        sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role, first_name: 'Test', last_name: role }));
      }, role);
      await page.route('**/api/**', async route => {
        const request = route.request(), endpoint = new URL(request.url()).pathname, method = request.method();
        const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        const match = endpoint.match(/\/announcements\/coordinator\/(\d+)$/);
        if (match) {
          assert.equal(role, 'coordinator');
          assert.equal(method, 'DELETE', 'Published announcements must never be updated.');
          const index = records.findIndex(record => record.id === Number(match[1]));
          writes.push({ method, id: Number(match[1]) });
          if (method === 'DELETE') {
            if (deleteGate) { const gate = deleteGate; deleteGate = null; await gate; }
            if (failDelete) { failDelete = false; return send({ detail: 'Unable to delete announcement. Please try again.' }, 500); }
            if (index === -1) return send({ detail: 'Announcement not found.' }, 404);
            records.splice(index, 1);
            return route.fulfill({ status: 204, body: '' });
          }
        }
        if (endpoint.endsWith('/announcements/coordinator')) {
          if (method === 'POST') {
            const payload = request.postDataJSON();
            writes.push({ method, payload });
            const record = { ...records[0], id: nextId++, ...payload };
            records.unshift(record);
            return send(record, 201);
          }
          return send(records);
        }
        if (endpoint.endsWith('/announcements/student')) return send(records.filter(record => ['All Department', 'Final Year Students', 'Software Engineering'].includes(record.audience)));
        assert.equal(method, 'GET', `Unexpected API write: ${endpoint}`);
        if (endpoint.endsWith('/deadlines/policies/me')) return send({});
        if (endpoint.endsWith('/student/me/profile')) return send({ programme: 'Software Engineering', submission_missing_fields: [] });
        if (endpoint.endsWith('/panels/student/project')) return send({ project: null });
        return send([]);
      });
      return page;
    }

    const page = await pageFor('coordinator');
    await page.goto(`${base}/coordinator/announcements`, { waitUntil: 'networkidle' });
    const editor = page.locator('.announcement-editor-card');
    const row = title => page.locator('.announcement-list-card tbody tr').filter({ has: page.getByText(title, { exact: true }) });
    const audience = page.getByLabel('Target audience', { exact: true });
    assert.deepEqual(await audience.locator('option').allTextContents(), [
      'All Department', 'Software Engineering', 'Artificial Intelligence', 'Information System', 'Computer System & Network', 'Multimedia',
    ]);
    assert.equal(await page.getByRole('heading', { name: 'Create announcement', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: /^(Edit|Update Announcement)$/ }).count(), 0);
    assert.equal(await row('Published reminder').getByRole('button').count(), 2);
    assert.equal(await row('Legacy reminder').locator('td').nth(1).innerText(), 'All Department');
    assert.equal(await page.locator('.announcement-message-details').count(), 0);
    async function expand(title) {
      const toggle = row(title).locator('.deadline-toggle');
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter');
      return page.locator('.announcement-message-details');
    }
    const legacyDetails = await expand('Legacy reminder');
    assert.equal(await legacyDetails.locator('.announcement-published-message').textContent(), records[1].message);
    assert.equal(await legacyDetails.locator('input, textarea, select, button').count(), 0);
    assert.equal(await audience.inputValue(), 'All Department');
    assert.equal(await page.getByLabel('Announcement title', { exact: true }).inputValue(), '');
    await row('Legacy reminder').locator('.deadline-toggle').press('Space');
    assert.equal(await page.locator('.announcement-message-details').count(), 0);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByText('Enter an announcement title.', { exact: true }).waitFor();
    assert.equal(writes.length, 0);
    await page.getByLabel('Announcement title', { exact: true }).fill('New reminder');
    const newMessage = 'A new reminder message.\n\nBring your report.';
    await page.getByLabel('Message', { exact: true }).fill(newMessage);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await row('New reminder').waitFor();
    const notice = page.locator('.coordinator-announcement-notice');
    await notice.getByText('Announcement published successfully.', { exact: true }).waitFor();
    assert.equal(await editor.locator('.form-alert.success').count(), 0);
    assert(await notice.evaluate(element => element.parentElement.classList.contains('coordinator-module-content') && element.nextElementSibling.classList.contains('announcement-editor-card')));
    assert.equal(writes.at(-1).payload.audience, 'All Department');
    const newDetails = await expand('New reminder');
    assert.equal(await newDetails.locator('.announcement-published-message').textContent(), newMessage);
    const publishedDetails = await expand('Published reminder');
    assert.equal(await page.locator('.announcement-message-details').count(), 1);
    assert.equal(await row('New reminder').locator('.deadline-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await publishedDetails.locator('.announcement-published-message').textContent(), records.find(record => record.id === 1).message);
    assert.equal(await publishedDetails.locator('input, textarea, select, script').count(), 0);
    assert.equal(await publishedDetails.locator('.announcement-published-message').evaluate(element => getComputedStyle(element).whiteSpace), 'pre-wrap');
    for (const [name, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
      await page.setViewportSize({ width, height });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const alignment = await publishedDetails.evaluate(element => {
        const body = element.closest('tbody'), title = body.querySelector('.deadline-title-cell');
        const actionRange = document.createRange();
        actionRange.selectNodeContents(body.closest('table').querySelector('thead .deadline-delete-cell'));
        return { detail: element.getBoundingClientRect().left,
          title: title.getBoundingClientRect().left + parseFloat(getComputedStyle(title).paddingLeft),
          borders: [...body.querySelector('.announcement-event-row').children].map(cell => getComputedStyle(cell).borderBottomWidth),
          bottom: getComputedStyle(body.querySelector('.deadline-detail-row > td')).borderBottomWidth,
          actionOnOneLine: actionRange.getClientRects().length === 1 };
      });
      assert(Math.abs(alignment.detail - alignment.title) < 1, `${name}: details must align with the title.`);
      assert(alignment.borders.every(border => border === '0px'));
      assert.equal(alignment.bottom, '1px');
      assert(alignment.actionOnOneLine, `${name}: Action header must fit on one line.`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const student = await pageFor('student');
    await student.goto(`${base}/student/dashboard`, { waitUntil: 'networkidle' });
    await student.getByRole('heading', { name: 'Published reminder', exact: true }).waitFor();
    assert.equal(await student.locator('.announcement-panel .delete-title-icon-btn').count(), 0);

    await page.getByLabel('Announcement title', { exact: true }).fill('Unpublished draft');
    await page.getByLabel('Message', { exact: true }).fill('Unpublished draft message.');
    const trash = row('Published reminder').getByRole('button', { name: 'Delete Published reminder', exact: true });
    failDelete = true;
    await trash.click();
    await page.getByRole('alert').getByText('Unable to delete announcement. Please try again.', { exact: true }).waitFor();
    assert(await trash.isEnabled());
    assert.equal(await publishedDetails.locator('.announcement-published-message').textContent(), records.find(record => record.id === 1).message);
    assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), 'Unpublished draft message.');
    let release;
    deleteGate = new Promise(resolve => { release = resolve; });
    await trash.press('Enter');
    await page.waitForFunction(() => !!document.querySelector('.announcement-list-card button[aria-busy="true"]'));
    assert(await page.getByRole('button', { name: 'Publish', exact: true }).isDisabled());
    assert(await page.locator('.announcement-event-row button').evaluateAll(buttons => buttons.every(button => button.disabled)));
    release();
    await row('Published reminder').waitFor({ state: 'detached' });
    assert.deepEqual(writes.filter(write => write.method === 'DELETE').map(write => write.id), [1, 1]);
    assert.equal(await page.getByLabel('Announcement title', { exact: true }).inputValue(), 'Unpublished draft');
    assert.equal(await page.locator('.announcement-message-details').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Update Announcement', exact: true }).count(), 0);
    assert.equal(await page.getByRole('alert').count(), 0);
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.getByRole('heading', { name: 'Published reminder', exact: true }).waitFor({ state: 'detached' });
    assert(await student.getByRole('heading', { name: 'Department reminder', exact: true }).isVisible());
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await row('Published reminder').count(), 0);
    assert.equal(await page.locator('.announcement-list-card tbody tr').count(), 3);
    for (const record of [...records]) {
      await row(record.title).getByRole('button', { name: `Delete ${record.title}`, exact: true }).click();
      await row(record.title).waitFor({ state: 'detached' });
    }
    await page.getByText('No announcement has been published yet.', { exact: true }).waitFor();
    await student.evaluate(() => window.dispatchEvent(new Event('focus')));
    await student.getByText('No announcement is available for you yet.', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    assert(writes.every(write => ['POST', 'DELETE'].includes(write.method)));
    console.log('PASS: immutable published announcements, keyboard expansion/collapse, single read-only message panel, exact multiline content and escaped text, title alignment/dividers, publishing, deletion failure/retry and draft preservation, persistence/student refresh, desktop/mobile; APIs mocked.');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
