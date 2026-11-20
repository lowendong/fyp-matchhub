// All API calls are intercepted; profile/photo operations never touch live records.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const port = Number(process.env.COLLABORATOR_PROFILE_CHECK_PORT || 5208);
const base = `http://127.0.0.1:${port}`;
const output = process.env.COLLABORATOR_PROFILE_CHECK_OUTPUT || 'tmp/collaborator-profile';
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const fields = {
  full_name: ['Full name', 'Aisha Nur Rahman'], organization: ['Organization', 'Community Farm'],
  job_title: ['Position / Role', 'Project Advisor'], phone_number: ['Phone number', '0123456789'],
  organization_address: ['Organization address', 'Kuala Lumpur'], availability: ['Availability', 'Tuesday, 2 PM'],
  expertise: ['Expertise / Areas of interest', 'Community platforms, project feedback'],
};

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject); server.once('exit', code => reject(Error(`Preview exited ${code}`)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [], writes = [];
    let user = { id: 8, role: 'collaborator', first_name: 'Aisha', last_name: 'Rahman', email: 'partner@example.com', profile_picture_url: null };
    let profile = { id: 1, user_id: 8, email: user.email, ...Object.fromEntries(Object.entries(fields).map(([key, [, value]]) => [key, value])) };
    let failure = '';
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(user => {
      if (sessionStorage.getItem('fypAuthToken')) return;
      sessionStorage.setItem('fypAuthToken', 'collaborator-profile-check');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
      sessionStorage.setItem('fypAuthRole', user.role);
    }, user);
    await page.route('**/api/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
      const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (path === '/api/auth/me') return send(user);
      if (path.includes('/messages/')) return send({ unread_count: 0 });
      if (path === '/api/collaborator/progress') return send({ summary: { total_projects: 0, in_progress: 0, completed: 0 }, projects: [] });
      const profilePath = '/api/collaborator/me/profile';
      if (path === profilePath && method === 'GET') return failure === 'load' ? send({ detail: 'Profile unavailable.' }, 503) : send(profile);
      if (method !== 'GET') writes.push({ path, method, payload: method === 'PUT' ? request.postDataJSON() : null });
      if (path === profilePath && method === 'PUT') {
        if (failure === 'save') return send({ detail: 'Profile could not be saved.' }, 503);
        if (failure === 'field') return send({ detail: [{ loc: ['body', 'full_name'], msg: 'Full name is required.', type: 'value_error' }] }, 422);
        const payload = request.postDataJSON();
        assert.deepEqual(Object.keys(payload).sort(), Object.keys(fields).sort(), 'Only collaborator fields are saved; email and role cannot change.');
        profile = { ...profile, ...payload };
        const names = profile.full_name.trim().split(/\s+/);
        user = { ...user, first_name: names[0], last_name: names.slice(1).join(' ') };
        return send(profile);
      }
      if (path === `${profilePath}/picture` && method === 'POST') {
        if (failure === 'upload') return send({ detail: 'Photo upload failed.' }, 503);
        assert(request.headers()['content-type'].includes('multipart/form-data'));
        user = { ...user, profile_picture_url: photo }; return send(user);
      }
      if (path === `${profilePath}/picture` && method === 'DELETE') {
        user = { ...user, profile_picture_url: null }; return send(user);
      }
      throw Error(`Unexpected API request: ${method} ${path}`);
    });
    const field = label => page.getByRole('textbox', { name: label, exact: true });
    await page.goto(`${base}/collaborator/progress`, { waitUntil: 'networkidle' });
    await page.locator('.profile-chip-button').click();
    await page.waitForURL(`${base}/collaborator/profile`);
    await page.waitForFunction(() => document.querySelector('.field input')?.value === 'Aisha Nur Rahman');
    assert.equal(await page.getByRole('button', { name: 'Save Profile', exact: true }).count(), 1);
    assert.equal(await page.locator('.page-header button').count(), 0, 'No duplicate top save or profile back arrow.');
    for (const [, [label, value]] of Object.entries(fields)) assert.equal(await field(label).inputValue(), value);
    const email = field('Email address');
    assert.equal(await email.inputValue(), user.email);
    assert(await email.evaluate(element => element.readOnly));
    await email.click();
    assert.equal(await email.evaluate(element => getComputedStyle(element).caretColor), 'rgba(0, 0, 0, 0)');
    const organization = field('Organization');
    assert.equal(await organization.getAttribute('aria-required'), 'true');
    assert.equal((await organization.locator('xpath=ancestor::label').locator('.field-required-mark').textContent()).trim(), '*');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Profile must fit the viewport.');
      await page.screenshot({ path: `${output}/profile-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    for (const blankOrganization of ['', '   ']) {
      await organization.fill(blankOrganization);
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Organization is required.', { exact: true }).waitFor();
      assert.equal(writes.length, 0);
    }
    await organization.fill(fields.organization[1]);
    await field('Full name').fill('');
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await page.getByText('Full name is required.', { exact: true }).waitFor();
    assert.equal(writes.length, 0);
    await field('Full name').fill('Updated Collaborator');
    failure = 'field';
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-invalid="true"]') === document.activeElement);
    failure = 'save';
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await page.getByText('Profile could not be saved.', { exact: true }).waitFor();
    failure = '';
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await page.getByText('Collaborator profile saved successfully.', { exact: true }).waitFor();
    assert((await page.locator('.profile-chip-button').innerText()).includes('Updated Collaborator'));
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await field('Full name').inputValue(), 'Updated Collaborator');
    await field('Organization').fill('Unsaved organization');
    const beforeCancel = writes.length;
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForURL(`${base}/collaborator/progress`);
    await page.locator('.profile-chip-button').click();
    await page.waitForURL(`${base}/collaborator/profile`);
    await page.waitForFunction(() => document.querySelectorAll('.field input')[1]?.value === 'Community Farm');
    assert.equal(writes.length, beforeCancel);
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('Invalid') });
    await page.getByText('Please choose a PNG, JPG, JPEG, or WEBP image.', { exact: true }).waitFor();
    await fileInput.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
    await page.getByText('Profile picture size cannot exceed 5 MB.', { exact: true }).waitFor();
    await fileInput.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(photo.split(',')[1], 'base64') });
    failure = 'upload';
    await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
    await page.getByText('Photo upload failed.', { exact: true }).waitFor();
    failure = '';
    await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
    await page.getByText('Profile picture updated successfully.', { exact: true }).waitFor();
    assert.equal(await page.locator('.profile-chip-button img').getAttribute('src'), photo);
    await page.getByRole('button', { name: 'View profile picture', exact: true }).click({ position: { x: 30, y: 60 } });
    await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    const confirmation = page.locator('.app-message-dialog');
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await page.locator('.profile-chip-button img').getAttribute('src'), photo);
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByText('Profile picture removed.', { exact: true }).waitFor();
    assert.equal(await page.locator('.profile-chip-button img').count(), 0);
    failure = 'load';
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('Profile unavailable.', { exact: false }).waitFor();
    assert(await page.getByRole('button', { name: 'Save Profile', exact: true }).isDisabled());
    failure = '';
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.field input')?.value === 'Updated Collaborator');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(`PASS: collaborator profile layout, real-account fields/read-only email, save/reload, name updates, cancellation, photo upload/view/remove, validation and error/retry; desktop/mobile. All APIs mocked.\nScreenshots: ${output}`);
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
