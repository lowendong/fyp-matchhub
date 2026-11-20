// All API requests are mocked. Profile saves and photo operations never touch real records.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = Number(process.env.PROFILE_CHECK_PORT || 5192);
const base = `http://127.0.0.1:${port}`;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-staff-profile-ui-'));
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const fields = {
  full_name: ['Full name', 'Dr Aisha Nur Rahman'], staff_id: ['Staff ID', 'STAFF012'],
  phone_number: ['Phone number', '0123456789'],
  department: ['Department', 'Software Engineering'], office_location: ['Office location', 'Block A, Level 3'],
  consultation_hours: ['Consultation hours', 'Tuesday, 2 PM'], expertise_research_area: ['Expertise / Research area', 'Academic allocation systems'],
};

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited: ${code}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const errors = [];
    const geometries = {};
    for (const role of ['coordinator', 'lecturer']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      let user = { id: role === 'coordinator' ? 8 : 7, role, first_name: 'Aisha', last_name: 'Rahman', email: 'aisha@profile.test', profile_picture_url: photo };
      let profile = {
        id: user.id, user_id: user.id, ...Object.fromEntries(Object.entries(fields).map(([key, [, value]]) => [key, value])),
        full_name: 'Aisha Rahman', email: 'contact@profile.test', preferred_scope: 'Web systems', expected_fyp_level: 'AP1',
      };
      let failure = '';
      const writes = [];
      const field = label => page.locator('label.field').filter({ has: page.getByText(label, { exact: true }) }).locator('input, select, textarea');
      await page.addInitScript(({ role, user }) => {
        if (sessionStorage.getItem('fypAuthToken')) return;
        sessionStorage.setItem('fypAuthToken', `${role}-profile-test`);
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', role);
      }, { role, user });
      await page.route('**/api/**', async route => {
        const request = route.request();
        const endpoint = new URL(request.url()).pathname;
        const method = request.method();
        assert.equal(request.headers().authorization, `Bearer ${role}-profile-test`);
        const profilePath = `/api/${role}/me/profile`;
        const send = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
        if (endpoint === '/api/auth/me') return send(user);
        if (endpoint.includes('/messages/')) return send({ unread_count: 0 });
        if (role === 'coordinator' && method === 'GET') {
          if (endpoint === '/api/topic-review/coordinator') return send({ topics: [], approved_topics: [], rejected_topics: [], screening_available: false });
          if (endpoint === '/api/deadlines/coordinator') return send([]);
          if (endpoint === '/api/template-files') return send([]);
          if (endpoint === '/api/panels/coordinator/assignments') return send({ assignments: [], lecturers: [], conflicts: [], issues: [] });
        }
        if (endpoint === profilePath && method === 'GET') {
          if (failure === 'load') return send({ detail: 'Profile temporarily unavailable.' }, 503);
          return send(profile);
        }
        if (method !== 'GET') writes.push({ endpoint, method, payload: method === 'PUT' ? request.postDataJSON() : null });
        if (endpoint === profilePath && method === 'PUT') {
          if (failure === 'save') return send({ detail: 'Profile could not be saved.' }, 503);
          const payload = request.postDataJSON();
          profile = { ...profile, ...payload };
          const names = profile.full_name.trim().split(/\s+/);
          user = { ...user, first_name: names[0], last_name: names.slice(1).join(' ') };
          return send(profile);
        }
        if (endpoint === `${profilePath}/picture` && method === 'POST') {
          if (failure === 'upload') return send({ detail: 'Photo upload failed.' }, 503);
          assert(request.headers()['content-type'].includes('multipart/form-data'));
          assert(request.postDataBuffer().toString().includes('filename="test-photo.png"'));
          user = { ...user, profile_picture_url: photo };
          return send(user);
        }
        if (endpoint === `${profilePath}/picture` && method === 'DELETE') {
          if (failure === 'remove') return send({ detail: 'Photo removal failed.' }, 503);
          user = { ...user, profile_picture_url: null };
          return send(user);
        }
        if (role === 'lecturer' && method === 'GET') return send([]);
        throw Error(`Unexpected API request: ${method} ${endpoint}`);
      });

      await page.goto(`${base}/${role}/dashboard`, { waitUntil: 'networkidle' });
      await page.locator('.profile-chip-button').click();
      await page.waitForURL(`${base}/${role}/profile`);
      await page.getByLabel('Full name', { exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelector('.field input')?.value === 'Aisha Rahman');
      assert.equal(await page.getByRole('heading', { name: 'Student Own-proposed Titles', exact: true }).count(), role === 'lecturer' ? 1 : 0);
      for (const [key, [label, value]] of Object.entries(fields)) assert.equal(await field(label).inputValue(), key === 'full_name' ? 'Aisha Rahman' : value);
      const email = field('Email address');
      assert.equal(await email.inputValue(), profile.email);
      assert(await email.evaluate(element => element.readOnly));
      await email.click();
      assert.equal(await email.evaluate(element => getComputedStyle(element).caretColor), 'rgba(0, 0, 0, 0)');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
        await page.evaluate(() => document.fonts.ready);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Profile must fit the viewport.');
        geometries[`${role}-${width}`] = await page.evaluate(() => {
          const selectors = ['.page-header', '.lecturer-profile-main-card', '.lecturer-profile-sidebar', '.lecturer-profile-form-grid', '.field input'];
          return selectors.map(selector => {
            const element = document.querySelector(selector);
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return { selector, x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, fontSize: style.fontSize, borderRadius: style.borderRadius, background: style.backgroundColor };
          });
        });
        await page.screenshot({ path: path.join(output, `${role}-${width}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      if (role === 'lecturer') { await context.close(); continue; }

      await field('Full name').fill('Unsaved name');
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.waitForURL(`${base}/coordinator/dashboard`);
      await page.locator('.profile-chip-button').click();
      await page.waitForURL(`${base}/coordinator/profile`);
      await page.waitForFunction(() => document.querySelector('.field input')?.value === 'Aisha Rahman');
      assert.deepEqual(writes, [], 'Cancel must discard unsaved changes without a write.');

      for (const [key, [label, value]] of Object.entries(fields)) {
        const input = field(label);
        if (key === 'department') await input.selectOption(value);
        else await input.fill(value);
      }
      failure = 'save';
      await page.getByRole('button', { name: 'Save Profile', exact: true }).first().click();
      await page.getByText('Profile could not be saved.', { exact: true }).waitFor();
      failure = '';
      await page.getByRole('button', { name: 'Save Profile', exact: true }).first().click();
      await page.getByText('Coordinator profile saved successfully.', { exact: true }).waitFor();
      assert((await page.locator('.profile-chip-button').innerText()).includes(fields.full_name[1]));
      const save = writes.findLast(item => item.method === 'PUT');
      assert.deepEqual(Object.keys(save.payload).sort(), Object.keys(fields).sort(), 'Only editable coordinator fields are saved.');
      assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('fypAuthUser')).email), user.email);
      await page.reload({ waitUntil: 'networkidle' });
      for (const [, [label, value]] of Object.entries(fields)) assert.equal(await field(label).inputValue(), value);

      await page.locator('.profile-picture-view-button').click({ position: { x: 30, y: 60 } });
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('dialog').count(), 0);
      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles({ name: 'file.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
      await page.getByText('Please choose a PNG, JPG, JPEG, or WEBP image.', { exact: true }).waitFor();
      await fileInput.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
      await page.getByText('Profile picture size cannot exceed 5 MB.', { exact: true }).waitFor();
      await fileInput.setInputFiles({ name: 'test-photo.png', mimeType: 'image/png', buffer: Buffer.from(photo.split(',')[1], 'base64') });
      await page.getByRole('button', { name: 'Upload photo', exact: true }).waitFor();
      failure = 'upload';
      await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
      await page.getByText('Photo upload failed.', { exact: true }).waitFor();
      failure = '';
      await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
      await page.getByText('Profile picture updated successfully.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Upload photo', exact: true }).count(), 0);
      assert.equal(await page.locator('.profile-chip-button img').getAttribute('src'), photo);
      const removeConfirmation = page.locator('.app-message-dialog');
      const writesBeforeCancel = writes.length;
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await removeConfirmation.waitFor({ state: 'visible' });
      assert.equal(writes.length, writesBeforeCancel, 'Opening photo removal confirmation must not send a request.');
      await removeConfirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
      await removeConfirmation.waitFor({ state: 'hidden' });
      assert.equal(writes.length, writesBeforeCancel, 'Cancelling photo removal must not send a request.');
      assert.equal(await page.locator('.profile-chip-button img').getAttribute('src'), photo);
      failure = 'remove';
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await removeConfirmation.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.getByText('Photo removal failed.', { exact: true }).waitFor();
      failure = '';
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await removeConfirmation.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.getByText('Profile picture removed. Your initials are now shown as the fallback.', { exact: true }).waitFor();
      assert.equal(await page.locator('.profile-chip-button img').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Remove', exact: true }).count(), 0);
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(await page.locator('.profile-chip-button img').count(), 0);
      failure = 'load';
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByText('Profile temporarily unavailable.', { exact: true }).waitFor();
      assert(writes.every(item => item.endpoint.startsWith('/api/coordinator/me/profile')));
      await context.close();
    }
    for (const width of [1440, 390]) {
      const relativeLayout = values => {
        const headerY = values[0].y;
        return values.map(item => {
          // Role labels can wrap in the mobile navbar. Compare the profile layout
          // relative to its header; omitting the proposal card also moves the sidebar up.
          const result = { ...item, y: item.y - headerY };
          if (width === 390 && item.selector === '.lecturer-profile-sidebar') delete result.y;
          return result;
        });
      };
      assert.deepEqual(relativeLayout(geometries[`coordinator-${width}`]), relativeLayout(geometries[`lecturer-${width}`]), `Coordinator and lecturer common profile layout should match at ${width}px.`);
    }
    assert.deepEqual(errors, [], 'No uncaught browser errors.');
    console.log('PASS: coordinator profile navigation, editable fields and read-only email, save/reload, name and avatar updates, photo preview/upload/remove, errors; same lecturer layout at desktop/mobile widths. All APIs mocked.');
    console.log(`Screenshots: ${output}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
