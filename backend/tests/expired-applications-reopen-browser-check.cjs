// Every API request is intercepted. These checks never write live application data.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const port = Number(process.env.REOPEN_CHECK_PORT || 5217);
const base = `http://127.0.0.1:${port}`;
const output = process.env.REOPEN_CHECK_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-reopen-applications-'));
const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
const myInput = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 19);
const user = { id: 1, role: 'coordinator', first_name: 'Coordinator', last_name: 'Test' };
const events = [
  { id: 1, title: 'Round 1 lecturer decisions', activity_id: 'lecturer_ranking_review', application_round: 1,
    closes_at: at(-1), expired_applications_count: 3, reopenable_applications_count: 2 },
  { id: 2, title: 'Student rankings', activity_id: 'student_ranking', closes_at: at(-5) },
  { id: 3, title: 'Own proposal decisions', activity_id: 'lecturer_proposal_review', closes_at: at(3),
    expired_applications_count: 1, reopenable_applications_count: 0,
    reopen_reason: 'These students already have an assigned title, a later ranking round, or an active application in the other pathway.' },
  { id: 4, title: 'Previous own proposal decisions', activity_id: 'lecturer_proposal_review', closes_at: at(3), superseded: true },
  { id: 5, title: 'Round 2 lecturer decisions', activity_id: 'lecturer_ranking_review', application_round: 2, closes_at: at(3),
    expired_applications_count: 1, reopenable_applications_count: 1 },
].map(row => ({ opens_at: at(-4), application_round: 1, academic_period_id: null,
  expired_applications_count: 0, reopenable_applications_count: 0, created_at: at(-24), updated_at: at(-24), ...row }));
events[1].opens_at = at(-10);
const writes = [], errors = [], nativeDialogs = [];
let failReopen = false;
function state(row) {
  const status = Date.now() >= Date.parse(row.closes_at) ? 'Closed'
    : Date.now() < Date.parse(row.opens_at) ? 'Not open yet' : 'Open';
  const canReopen = status === 'Open' && !row.superseded && row.reopenable_applications_count > 0;
  return { ...row, status, can_submit: status === 'Open', reason: 'Saved decision window.',
    can_reopen_expired_applications: canReopen,
    reopen_reason: row.reopen_reason || (status !== 'Open' ? 'Extend the deadline and save an open lecturer decision window before reopening applications.'
      : !row.expired_applications_count ? 'No automatically rejected applications match this deadline.' : '') };
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser, page;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject); server.once('exit', code => reject(Error(`Preview exited ${code}`)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'America/Los_Angeles' });
    await context.addInitScript(authUser => {
      sessionStorage.setItem('fypAuthToken', 'reopen-test');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(authUser));
      sessionStorage.setItem('fypAuthRole', authUser.role);
    }, user);
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => { nativeDialogs.push(dialog.message()); void dialog.dismiss(); });
    await page.route('**/api/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname, method = request.method();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) writes.push({ pathname, method });
      let body = [];
      if (pathname.endsWith('/auth/me')) body = user;
      else if (pathname.endsWith('/deadlines/coordinator')) body = events.map(state);
      else if (/\/deadlines\/coordinator\/\d+\/reopen-expired-applications$/.test(pathname)) {
        const row = events.find(event => event.id === Number(pathname.split('/').at(-2)));
        if (failReopen) {
          failReopen = false;
          return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'The decision deadline has closed. Extend it and save before reopening.' }) });
        }
        const count = row.reopenable_applications_count;
        const skipped = row.expired_applications_count - count;
        row.expired_applications_count = skipped;
        row.reopenable_applications_count = 0;
        body = { reopened_count: count, skipped_count: skipped, message: `${count} applications reopened.` };
      } else if (/\/deadlines\/coordinator\/\d+$/.test(pathname)) {
        const row = events.find(event => event.id === Number(pathname.split('/').at(-1)));
        Object.assign(row, request.postDataJSON());
        body = state(row);
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(`${base}/coordinator/deadlines`, { waitUntil: 'networkidle' });
    const details = id => page.locator(`#deadline-detail-${id}`);
    async function expand(id) {
      const toggle = page.locator(`tbody[data-deadline-id="${id}"] .deadline-toggle`);
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      return details(id);
    }
    const reopenButton = card => card.getByRole('button', { name: 'Reopen expired applications', exact: true });
    const reopenWrites = () => writes.filter(write => write.pathname.endsWith('/reopen-expired-applications'));

    const closed = await expand(1);
    assert.equal(await reopenButton(closed).isDisabled(), true);
    await closed.getByText('Extend and save the closing time to reopen automatically rejected applications.', { exact: true }).waitFor();
    await closed.getByRole('button', { name: 'Edit', exact: true }).click();
    await closed.getByRole('button', { name: 'Save', exact: true }).waitFor();
    assert.equal(writes.length, 0, 'Entering edit mode must not submit or save the existing deadline.');
    assert.equal(await reopenButton(closed).count(), 0, 'Unsaved changes must not offer reopening.');
    await closed.getByText('Save deadline changes before reopening expired applications.', { exact: true }).waitFor();
    await closed.getByLabel('Closing time', { exact: true }).fill(myInput(at(2)));
    await closed.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#deadline-detail-1 .secondary-btn')?.disabled);
    assert.equal(await reopenButton(closed).isEnabled(), true, 'Saving an extension must enable reopening from the update response.');
    assert.equal(reopenWrites().length, 0, 'Extending a deadline must not silently reopen applications.');
    await closed.screenshot({ path: path.join(output, 'reopen-eligible-desktop.png') });

    await reopenButton(closed).click();
    let dialog = page.getByRole('alertdialog');
    await dialog.waitFor();
    await dialog.getByText(/Manual rejections and approvals will be kept/).waitFor();
    await dialog.getByText(/2 applications eligible to reopen/).waitFor();
    await page.screenshot({ path: path.join(output, 'reopen-confirmation-desktop.png') });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#deadline-detail-1 .secondary-btn')?.disabled);
    assert.equal(reopenWrites().length, 0);
    await reopenButton(closed).click();
    await page.getByRole('alertdialog').press('Escape');
    await page.waitForFunction(() => !document.querySelector('#deadline-detail-1 .secondary-btn')?.disabled);
    assert.equal(reopenWrites().length, 0);

    await reopenButton(closed).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen', exact: true }).click();
    dialog = page.getByRole('alertdialog');
    await dialog.getByText('2 applications reopened for review.', { exact: true }).waitFor();
    await dialog.getByText(/1 application was kept unchanged/).waitFor();
    assert.equal(reopenWrites().length, 1);
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(await reopenButton(closed).isDisabled(), true, 'Reloaded counts must disable duplicate reopening.');

    const nonReview = await expand(2);
    assert.equal(await reopenButton(nonReview).count(), 0);
    assert.equal(await page.locator('tbody[data-deadline-id="3"]').count(), 0, 'Retired Pathway 2 review deadlines must be hidden');
    assert.equal(await page.locator('tbody[data-deadline-id="4"]').count(), 0, 'Previous Pathway 2 review deadlines must be hidden');

    const secondRound = await expand(5);
    failReopen = true;
    await reopenButton(secondRound).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen', exact: true }).click();
    await page.getByRole('alertdialog').getByText('The decision deadline has closed. Extend it and save before reopening.', { exact: true }).waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(events[4].reopenable_applications_count, 1, 'Failure must leave eligibility untouched.');
    await page.waitForFunction(() => !document.querySelector('#deadline-detail-5 .secondary-btn')?.disabled);

    await page.setViewportSize({ width: 390, height: 844 });
    await secondRound.screenshot({ path: path.join(output, 'reopen-eligible-mobile.png') });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Mobile page must not overflow horizontally.');
    await reopenButton(secondRound).click();
    dialog = page.getByRole('alertdialog');
    await dialog.waitFor();
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 391, 'Confirmation must fit the mobile viewport.');
    await page.screenshot({ path: path.join(output, 'reopen-confirmation-mobile.png') });
    await dialog.getByRole('button', { name: 'Reopen', exact: true }).click();
    await page.getByRole('alertdialog').getByText('1 application reopened for review.', { exact: true }).waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(reopenWrites().length, 3);
    assert.deepEqual(nativeDialogs, []);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, checks: 13, mockedWrites: writes.length, screenshots: output }, null, 2));
  } catch (error) {
    if (page) {
      await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true });
      console.error(JSON.stringify({ errors, nativeDialogs, writes, screenshot: path.join(output, 'failure.png'),
        footer: await page.locator('.deadline-reopen-actions').textContent().catch(() => '') }));
    }
    throw error;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
