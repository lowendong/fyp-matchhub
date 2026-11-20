// All API requests are mocked; no real files or visibility settings are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const port = Number(process.env.TEMPLATE_AUDIENCES_CHECK_PORT || 5218);
const base = `http://127.0.0.1:${port}`;
const output = process.env.TEMPLATE_AUDIENCES_CHECK_OUTPUT || 'output/template-audiences';
const audiences = ['Students', 'Lecturers', 'Collaborators'];
const audienceLabel = audience => audience === 'Lecturers' ? 'Supervisors' : audience;
const records = ['Students', 'Lecturers', 'Students & Lecturers'].map((visibility, index) => ({
  id: index + 1, title: `Existing guide ${index + 1}`, visibility,
  original_filename: 'guide.txt', content_type: 'text/plain', size_bytes: 12,
  uploaded_at: '2026-10-01T10:00:00Z',
}));
const writes = [], deletes = [], errors = [];
let rejectNextUpload = false;
let rejectNextDelete = false;
let deleteGate = null;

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
        sessionStorage.setItem('fypAuthToken', 'template-audiences-test');
        sessionStorage.setItem('fypAuthRole', role);
        sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role, first_name: 'Test', last_name: role }));
      }, role);
      await page.route('**/api/**', async route => {
        const request = route.request(), endpoint = new URL(request.url()).pathname;
        assert.equal(request.headers().authorization, 'Bearer template-audiences-test');
        const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        const fileMatch = endpoint.match(/\/template-files\/(\d+)$/);
        if (fileMatch && request.method() === 'DELETE') {
          assert.equal(role, 'coordinator');
          const fileId = Number(fileMatch[1]);
          deletes.push(fileId);
          if (deleteGate) {
            const gate = deleteGate;
            deleteGate = null;
            await gate;
          }
          if (rejectNextDelete) {
            rejectNextDelete = false;
            return send({ detail: 'Failed to delete the uploaded file. Please try again.' }, 500);
          }
          const index = records.findIndex(record => record.id === fileId);
          if (index === -1) return send({ detail: 'Template file not found.' }, 404);
          records.splice(index, 1);
          return route.fulfill({ status: 204, body: '' });
        }
        if (endpoint.endsWith('/template-files') && request.method() === 'POST') {
          assert.equal(role, 'coordinator');
          const multipart = request.postDataBuffer().toString('utf8');
          const field = name => multipart.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`))?.[1];
          const visibility = field('visibility'), title = field('title');
          writes.push({ visibility, title });
          if (rejectNextUpload) {
            rejectNextUpload = false;
            return send({ detail: 'Visible to must include at least one audience.' }, 400);
          }
          const record = { ...records[0], id: records.length + 1, title, visibility };
          records.unshift(record);
          return send(record, 201);
        }
        if (endpoint.endsWith('/template-files')) {
          const audience = { student: 'Students', lecturer: 'Lecturers', collaborator: 'Collaborators' }[role];
          return send(role === 'coordinator' ? records : records.filter(record => record.visibility.split(' & ').includes(audience)));
        }
        if (/\/template-files\/\d+\/(view|download)$/.test(endpoint)) {
          const fileId = Number(endpoint.match(/\/template-files\/(\d+)\//)[1]);
          if (!records.some(record => record.id === fileId)) return send({ detail: 'Template file not found.' }, 404);
          return route.fulfill({ status: 200, contentType: 'text/plain', body: 'FYP template' });
        }
        assert.equal(request.method(), 'GET', `Unexpected API write: ${endpoint}`);
        return send([]);
      });
      return page;
    }

    async function checkFilePreview(page, record) {
      const row = page.getByRole('row').filter({ has: page.getByText(record.title, { exact: true }) });
      const title = row.getByText(record.title, { exact: true });
      const fileName = row.getByRole('button', { name: record.original_filename, exact: true });
      assert.equal(await row.getByRole('button', { name: record.title, exact: true }).count(), 0);
      await title.hover();
      const titleStyle = await title.evaluate(element => {
        const style = getComputedStyle(element);
        return { color: style.color, decoration: style.textDecorationLine };
      });
      assert.deepEqual(titleStyle, { color: 'rgb(0, 0, 0)', decoration: 'none' });
      await fileName.hover();
      const fileStyle = await fileName.evaluate(element => {
        const style = getComputedStyle(element);
        return { color: style.color, decoration: style.textDecorationLine };
      });
      assert.deepEqual(fileStyle, { color: 'rgb(37, 99, 235)', decoration: 'underline' });
      const request = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(`/template-files/${record.id}/view`));
      const popup = page.waitForEvent('popup');
      await fileName.click();
      await request;
      await (await popup).close();
    }

    const page = await pageFor('coordinator');
    await page.goto(`${base}/coordinator/files`, { waitUntil: 'networkidle' });
    const group = page.getByRole('group', { name: 'Visible to', exact: true });
    assert.equal(await page.locator('.file-upload-card select').count(), 0);
    assert.deepEqual(await group.locator('label span').allTextContents(), audiences.map(audienceLabel));
    assert(await group.getByRole('checkbox', { name: 'Students', exact: true }).isChecked());
    await page.getByLabel(/^Title(?: \*)?$/).fill('Audience selection test');
    await page.getByLabel(/^Upload file(?: \*)?$/).setInputFiles({ name: 'guide.txt', mimeType: 'text/plain', buffer: Buffer.from('FYP template') });
    await group.getByRole('checkbox', { name: 'Students', exact: true }).uncheck();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await group.getByRole('alert').getByText('Select at least one audience.', { exact: true }).waitFor({ state: 'attached' });
    assert.equal(writes.length, 0, 'No audience must prevent publishing.');
    assert(await group.getByRole('checkbox', { name: 'Students', exact: true }).evaluate(input => input === document.activeElement));
    await page.keyboard.press('Space');
    assert(await group.getByRole('checkbox', { name: 'Students', exact: true }).isChecked());
    assert.equal(await group.getByRole('alert').count(), 0);

    for (let mask = 1; mask < 8; mask++) {
      const selected = audiences.filter((_, index) => mask & (1 << index));
      const visibility = selected.join(' & '), title = `Guide ${visibility}`;
      await page.getByLabel(/^Title(?: \*)?$/).fill(title);
      await page.getByLabel(/^Upload file(?: \*)?$/).setInputFiles({ name: 'guide.txt', mimeType: 'text/plain', buffer: Buffer.from('FYP template') });
      for (const audience of audiences) await group.getByRole('checkbox', { name: audienceLabel(audience), exact: true }).setChecked(selected.includes(audience));
      await page.getByRole('button', { name: 'Publish', exact: true }).click();
      await page.getByText(title, { exact: true }).waitFor();
      assert.equal(writes.at(-1).visibility, visibility, 'Upload must contain exactly the selected audiences.');
      assert.equal(writes.at(-1).title, title);
      assert(await group.getByRole('checkbox', { name: 'Students', exact: true }).isChecked());
      assert(!(await group.getByRole('checkbox', { name: 'Supervisors', exact: true }).isChecked()));
      assert(!(await group.getByRole('checkbox', { name: 'Collaborators', exact: true }).isChecked()));
    }
    assert.equal(writes.length, 7);
    await checkFilePreview(page, records[0]);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });

    await page.getByLabel(/^Title(?: \*)?$/).fill('Retry audience selection');
    await page.getByLabel(/^Upload file(?: \*)?$/).setInputFiles({ name: 'guide.txt', mimeType: 'text/plain', buffer: Buffer.from('FYP template') });
    await group.getByRole('checkbox', { name: 'Collaborators', exact: true }).check();
    rejectNextUpload = true;
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await group.getByRole('alert').getByText('Visible to must include at least one audience.', { exact: true }).waitFor({ state: 'attached' });
    assert(await group.getByRole('checkbox', { name: 'Collaborators', exact: true }).isChecked(), 'A failed upload must preserve the selected audiences.');
    await group.getByRole('checkbox', { name: 'Collaborators', exact: true }).uncheck();
    await group.getByRole('checkbox', { name: 'Collaborators', exact: true }).check();
    assert.equal(await group.getByRole('alert').count(), 0);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByText('Retry audience selection', { exact: true }).waitFor();
    assert.equal(writes.length, 9, 'A failed upload should be retryable once the selection is corrected.');
    assert.equal(writes.at(-1).visibility, 'Students & Collaborators');
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The checkbox form must fit mobile.');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${output}/mobile.png`, fullPage: true });

    const readers = [];
    for (const [role, audience] of Object.entries({ student: 'Students', lecturer: 'Lecturers', collaborator: 'Collaborators' })) {
      const reader = await pageFor(role);
      await reader.goto(`${base}/${role}/template`, { waitUntil: 'networkidle' });
      await reader.getByRole('heading', { name: 'Template', exact: true }).waitFor();
      const expected = records.filter(record => record.visibility.split(' & ').includes(audience));
      assert.deepEqual(await reader.locator('.template-table .template-file-title').allTextContents(), expected.map(record => record.title));
      assert.deepEqual(await reader.locator('.template-table .template-link').allTextContents(), expected.map(record => record.original_filename));
      await checkFilePreview(reader, expected[0]);
      assert.equal(await reader.locator('.template-table .delete-title-icon-btn').count(), 0, 'Only the coordinator should see trash buttons.');
      assert(await reader.getByRole('button', { name: 'Template', exact: true }).evaluate(button => button.classList.contains('active')));
      const downloadPromise = reader.waitForEvent('download');
      await reader.locator('.template-table tbody tr').first().getByRole('button', { name: 'Download', exact: true }).click();
      assert.equal((await downloadPromise).suggestedFilename(), 'guide.txt');
      if (role === 'collaborator') {
        await reader.screenshot({ path: `${output}/collaborator-template.png`, fullPage: true });
        await reader.setViewportSize({ width: 390, height: 844 });
        assert(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Collaborator templates must fit mobile.');
      }
      readers.push(reader);
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    assert.equal(await page.locator('.coordinator-files-table-card .delete-title-icon-btn').count(), records.length);
    const target = records.find(record => record.visibility === audiences.join(' & '));
    const targetTitle = page.getByText(target.title, { exact: true });
    const trash = page.getByRole('button', { name: `Delete ${target.title}`, exact: true });
    rejectNextDelete = true;
    await trash.click();
    await page.getByRole('alert').getByText('Failed to delete the uploaded file. Please try again.', { exact: true }).waitFor();
    assert(await targetTitle.isVisible(), 'A failed deletion must retain the file row.');
    assert(await trash.isEnabled(), 'Failed deletion must be retryable.');

    let releaseDelete;
    deleteGate = new Promise(resolve => { releaseDelete = resolve; });
    await trash.click();
    await page.waitForFunction(() => !!document.querySelector('.coordinator-files-table-card button[aria-busy="true"]'));
    assert(await trash.isDisabled());
    assert(await page.getByRole('button', { name: 'Publish', exact: true }).isDisabled());
    assert(await page.locator('.coordinator-files-table-card .delete-title-icon-btn').evaluateAll(buttons => buttons.every(button => button.disabled)));
    releaseDelete();
    await targetTitle.waitFor({ state: 'detached' });
    assert.deepEqual(deletes, [target.id, target.id], 'Each click must send a single delete request for the selected row.');
    assert.equal(await page.getByRole('alert').count(), 0);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await targetTitle.count(), 0, 'The removed file must stay deleted after reload.');
    for (const reader of readers) {
      await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
      await reader.getByText(target.title, { exact: true }).waitFor({ state: 'detached' });
      assert(await reader.locator('.template-table .template-link').count(), 'Other files must remain available.');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${output}/after-delete.png`, fullPage: true });

    for (const record of [...records]) {
      await page.getByRole('button', { name: `Delete ${record.title}`, exact: true }).click();
      await page.getByText(record.title, { exact: true }).waitFor({ state: 'detached' });
    }
    await page.getByText('No file has been uploaded yet.', { exact: true }).waitFor();
    assert.equal(await page.locator('.coordinator-files-table-card .delete-title-icon-btn').count(), 0);
    for (const reader of readers) {
      await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
      await reader.getByText('No file.', { exact: true }).waitFor();
      await reader.close();
    }
    assert.deepEqual(errors, [], 'No uncaught browser errors expected.');
    console.log('PASS: filename hover and preview for all four roles, audience combinations, uploads, downloads, mobile layout, deletion, and focus refresh; APIs mocked.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
