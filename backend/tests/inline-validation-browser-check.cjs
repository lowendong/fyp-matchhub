// Every API request uses an isolated fixture; no real accounts or records change.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const port = Number(process.env.INLINE_VALIDATION_CHECK_PORT || 5217);
const base = `http://127.0.0.1:${port}`;
const output = process.env.INLINE_VALIDATION_CHECK_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-inline-validation-'));
const lecturerUser = { id: 3, role: 'lecturer', first_name: 'Lecturer', last_name: 'Test' };
const users = { lecturer: lecturerUser,
  student: { id: 2, role: 'student', first_name: 'Student', last_name: 'Test' },
  coordinator: { id: 1, role: 'coordinator', first_name: 'Coordinator', last_name: 'Test' } };
const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
const titlePolicy = { activity_id: 'lecturer_title_submission', application_round: 1, status: 'Open', can_submit: true,
  opens_at: at(-24), closes_at: at(24), allocation_locked: false, reason: 'Submissions are open.' };
const writes = [], runtimeErrors = [], nativeDialogs = [], screenshots = [], checks = [];
let rejectNextRegistration = false;
let rejectNextTitle = false;
let titles = [];
let studentHasProject = true;
const studentSubmissions = [1, 2].map(() => ({
  project: { id: 1, title: 'Validation project', supervisor_name: 'Lecturer Test' }, submissions: {}, results: {},
}));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      let stderr = '';
      server.stderr.on('data', data => { stderr += data.toString(); });
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited ${code}: ${stderr}`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function pageFor(group) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      if (users[group]) await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'inline-validation-test');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, users[group]);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => runtimeErrors.push(error.message));
      page.on('dialog', async dialog => { nativeDialogs.push(dialog.message()); await dialog.dismiss(); });
      await page.route('**/api/**', async route => {
        const request = route.request(), url = new URL(request.url()), endpoint = url.pathname, method = request.method();
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) writes.push({ group, endpoint, method, payload: request.postDataJSON() });
        let body = [], status = 200;
        if (endpoint.endsWith('/auth/login')) { status = 401; body = { detail: 'Invalid email or password.' }; }
        else if (endpoint.endsWith('/auth/register')) {
          if (rejectNextRegistration) {
            rejectNextRegistration = false;
            status = 422;
            body = { detail: [{ loc: ['body', 'first_name'], msg: 'Use no more than 80 characters.', type: 'string_too_long' }] };
          } else body = { message: 'Account created.' };
        } else if (endpoint.endsWith('/auth/request-password-reset') || endpoint.endsWith('/auth/collaborator-registration-code')) body = { message: 'Verification code sent.' };
        else if (endpoint.endsWith('/auth/reset-password')) body = { message: 'Password reset successfully.' };
        else if (endpoint.endsWith('/auth/me')) body = users[group] || lecturerUser;
        else if (endpoint.endsWith('/deadlines/policies/me')) {
          const academicTypes = ['monitoring', 'viva', 'final_report'];
          const openPolicies = activities => Object.fromEntries(activities.map(activity => [activity, { ...titlePolicy, activity_id: activity }]));
          body = openPolicies(['lecturer_title_submission', 'student_ranking', 'student_own_title_submission', ...academicTypes]);
          body.academic_projects = { 2: openPolicies(academicTypes) };
        }
        else if (endpoint.endsWith('/student/me/profile')) body = { programme: 'Software Engineering', submission_missing_fields: [] };
        else if (endpoint.endsWith('/applications/student/application-state')) body = { application_round: 1, has_title: false, can_apply: true, rounds: [] };
        else if (endpoint.endsWith('/applications/student/own-proposals/lecturers')) body = [{ id: 101, name: 'Lecturer Test', field: 'Software Engineering', department: 'Software Engineering', proposal_quota: 2, submissions: [] }];
        else if (endpoint.includes('/academic-project/student/submissions')) {
          if (!studentHasProject) return route.fulfill({ status: 409, json: { detail: 'No project has been confirmed yet.' } });
          const phase = Number(url.searchParams.get('project_phase') || 1);
          body = studentSubmissions[phase - 1];
          if (method === 'PUT') {
            const kind = endpoint.split('/').at(-1);
            body.submissions[kind] = { id: phase, submission_type: kind, link_url: request.postDataJSON().link_url, updated_at: at(0) };
          }
        }
        else if (endpoint.endsWith('/collaborator-requests/student')) body = { project: { id: 1, title: 'Validation project' }, request: null };
        else if (endpoint.endsWith('/announcements/coordinator') && method === 'POST') body = { id: 1, ...request.postDataJSON(), created_at: at(0) };
        else if (endpoint.endsWith('/fyp-titles/lecturer/mine')) body = titles;
        else if (endpoint.endsWith('/fyp-titles/lecturer') && method === 'POST') {
          if (rejectNextTitle) {
            rejectNextTitle = false;
            status = 422;
            body = { detail: [{ loc: ['body', 'title'], msg: 'Use no more than 255 characters.', type: 'string_too_long' }] };
          } else {
            body = { id: 101 + titles.length, ...request.postDataJSON(), status: request.postDataJSON().submit ? 'pending' : 'draft', allocated_count: 0, updated_at: at(0) };
            titles.push(body);
          }
        }
        return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      });
      return page;
    }
    const writeCount = group => writes.filter(write => write.group === group).length;
    async function noPopup(page) {
      assert.equal(await page.locator('.app-message-dialog:visible').count(), 0, 'Field requirements must not open a popup.');
      assert.equal(nativeDialogs.length, 0, 'Field requirements must not open a browser dialog.');
    }
    async function invalidControl(control, hint) {
      await control.locator('xpath=ancestor::label').locator('.field-error').getByText(hint, { exact: true }).waitFor();
      assert.equal(await control.getAttribute('aria-invalid'), 'true', 'Invalid controls should expose aria-invalid.');
      const descriptions = (await control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      assert(descriptions.length, 'Invalid controls should describe the corrective hint.');
      assert(await control.evaluate((element, ids) => ids.some(id => document.getElementById(id)?.textContent.trim()), descriptions), 'Description must point to a visible hint.');
      const border = await control.evaluate(element => getComputedStyle(element).borderTopColor);
      const channels = border.match(/[\d.]+/g)?.map(Number) || [];
      assert(channels[0] > channels[1] && channels[0] > channels[2], `Invalid controls need a red border, got ${border}.`);
    }
    async function screenshot(page, name) {
      const target = path.join(output, name);
      await page.screenshot({ path: target });
      screenshots.push(target);
    }

    const auth = await pageFor('auth');
    await auth.goto(base);
    const submitAuth = auth.locator('form button[type=submit]');
    await submitAuth.click();
    await invalidControl(auth.locator('input[name=email]'), 'Email address is required.');
    await invalidControl(auth.locator('input[name=password]'), 'Password is required.');
    assert.equal(await auth.evaluate(() => document.activeElement.name), 'email');
    assert.equal(await auth.locator('.auth-message.error-message').count(), 0, 'Client requirements should not create a form-wide error.');
    assert.equal(writeCount('auth'), 0);
    await noPopup(auth);
    await screenshot(auth, 'auth-required-desktop.png');
    await auth.locator('input[name=email]').fill('invalid');
    await invalidControl(auth.locator('input[name=email]'), 'Enter a valid email address.');
    await auth.locator('input[name=email]').fill('valid@example.com');
    await auth.locator('input[name=password]').fill('Password123!');
    assert.equal(await auth.locator('.field-error').count(), 0, 'Correcting both fields should remove hints.');
    await submitAuth.click();
    await auth.getByText('Invalid email or password.', { exact: true }).waitFor();
    assert.equal(await auth.locator('.field-error').count(), 0, 'Credential failures should remain general authentication errors.');
    checks.push('login required/email errors, red borders, focus, correction, no invalid writes, general credential failure');

    await auth.getByRole('button', { name: 'Sign Up', exact: true }).click();
    await submitAuth.click();
    assert.equal(await auth.locator('.field-error').count(), 5);
    assert.equal(await auth.evaluate(() => document.activeElement.name), 'firstName');
    await auth.locator('input[name=firstName]').fill('Test');
    await auth.locator('input[name=lastName]').fill('User');
    await auth.locator('input[name=email]').fill('valid@example.com');
    await auth.locator('input[name=password]').fill('weak');
    await auth.locator('input[name=confirmPassword]').fill('different');
    await submitAuth.click();
    await invalidControl(auth.locator('input[name=password]'), 'Password must be at least 8 characters.');
    await invalidControl(auth.locator('input[name=confirmPassword]'), 'Passwords do not match.');
    assert.equal(writeCount('auth'), 1);
    await auth.locator('input[name=password]').fill('password123');
    await invalidControl(auth.locator('input[name=password]'), 'Password must be at least 8 characters and include uppercase letter, lowercase letter, number, and special symbol.');
    await auth.locator('input[name=password]').fill('Password123!');
    await auth.locator('input[name=confirmPassword]').fill('Password123!');
    await auth.locator('form select').selectOption('collaborator');
    await submitAuth.click();
    await invalidControl(auth.locator('input[name=collaboratorCode]'), 'Enter the verification code sent to your email.');
    assert.equal(await auth.evaluate(() => document.activeElement.name), 'collaboratorCode');
    await auth.locator('input[name=collaboratorCode]').fill('12');
    await invalidControl(auth.locator('input[name=collaboratorCode]'), 'Verification code must be 6 digits.');
    await auth.locator('input[name=collaboratorCode]').fill('123456');
    rejectNextRegistration = true;
    await submitAuth.click();
    await invalidControl(auth.locator('input[name=firstName]'), 'Use no more than 80 characters.');
    assert.equal(await auth.locator('.auth-message.error-message').count(), 0, 'Structured server requirements should appear at their field.');
    assert.equal(await auth.evaluate(() => document.activeElement.name), 'firstName');
    await auth.locator('input[name=firstName]').fill('Corrected');
    await submitAuth.click();
    await auth.getByText('Account created successfully. Please log in with your email, password, and selected role.', { exact: true }).waitFor();
    const registration = writes.filter(write => write.endpoint.endsWith('/auth/register')).at(-1);
    assert.equal(registration.payload.verification_code, '123456');
    assert.equal(registration.payload.role, 'collaborator');
    checks.push('registration required/strength/mismatch/code requirements, structured server errors, valid registration contract');

    await auth.getByRole('button', { name: 'Forgot Password', exact: true }).click();
    await submitAuth.click();
    await invalidControl(auth.locator('input[name=email]'), 'Email address is required.');
    await auth.locator('input[name=email]').fill('valid@example.com');
    await submitAuth.click();
    await auth.getByRole('heading', { name: 'Enter verification code' }).waitFor();
    await submitAuth.click();
    assert.equal(await auth.locator('.field-error').count(), 3);
    assert.equal(await auth.evaluate(() => document.activeElement.name), 'code');
    await auth.locator('input[name=code]').fill('12');
    await invalidControl(auth.locator('input[name=code]'), 'Verification code must be 6 digits.');
    await auth.locator('input[name=code]').fill('123456');
    await auth.locator('input[name=newPassword]').fill('Password123!');
    await auth.locator('input[name=confirmNewPassword]').fill('different');
    await invalidControl(auth.locator('input[name=confirmNewPassword]'), 'New password and confirm password do not match.');
    await auth.locator('input[name=confirmNewPassword]').fill('Password123!');
    await submitAuth.click();
    await auth.getByText('Password reset successfully.', { exact: true }).waitFor();
    assert.equal(await auth.locator('.field-error').count(), 0);
    checks.push('forgot/reset email, code, password matching, correction and successful request');

    // Exercise Field's native invalid event path, used by forms that retain browser constraints.
    const native = await pageFor('native');
    await native.goto(base);
    await native.locator('input[name=password]').fill('Password123!');
    await native.locator('form').evaluate(form => { form.noValidate = false; });
    await native.locator('form button[type=submit]').click();
    await invalidControl(native.locator('input[name=email]'), 'Email address is required.');
    assert.equal(await native.evaluate(() => document.activeElement.name), 'email');
    assert.equal(writeCount('native'), 0);
    await native.locator('input[name=email]').fill('valid@example.com');
    assert.equal(await native.locator('.field-error').count(), 0);
    await noPopup(native);
    checks.push('shared Field intercepts native required validation, focuses invalid control and clears after correction');

    const lecturer = await pageFor('lecturer');
    await lecturer.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await lecturer.getByRole('button', { name: 'Create New Title', exact: true }).click();
    const title = lecturer.getByLabel('Project title *', { exact: true });
    const submitTitle = lecturer.getByRole('button', { name: 'Submit', exact: true });
    const requiredTitleFields = ['Potential collaborator', 'Required skills', 'Preferred skills', 'Prerequisite courses', 'Tools', 'Project description', 'Expected outcome'];
    assert.equal(await lecturer.locator('.lecturer-create-title-page .field-required-mark').count(), 9);
    await title.fill('   ');
    await submitTitle.click();
    await invalidControl(title, 'Please enter a project title.');
    for (const label of requiredTitleFields) {
      await invalidControl(lecturer.getByLabel(`${label} *`, { exact: true }), `${label} is required.`);
    }
    await screenshot(lecturer, 'lecturer-all-required-desktop.png');
    assert(await title.evaluate(element => element === document.activeElement));
    assert.equal(writeCount('lecturer'), 0);
    await noPopup(lecturer);
    await title.fill('');
    await lecturer.getByRole('button', { name: 'Save Draft', exact: true }).click();
    await invalidControl(title, 'Please enter a project title.');
    assert.equal(writeCount('lecturer'), 0, 'Creating an empty draft should respect the existing backend title requirement.');
    await title.fill('Corrected project title');
    assert.equal(await lecturer.locator('.field-error').count(), 0);
    for (const label of requiredTitleFields) await lecturer.getByLabel(`${label} *`, { exact: true }).fill(`Completed ${label.toLowerCase()}`);
    rejectNextTitle = true;
    await submitTitle.click();
    await invalidControl(title, 'Use no more than 255 characters.');
    assert(await title.evaluate(element => element === document.activeElement));
    await noPopup(lecturer);
    await lecturer.setViewportSize({ width: 390, height: 844 });
    await screenshot(lecturer, 'lecturer-requirement-mobile.png');
    await title.fill('Valid project title');
    await submitTitle.click();
    const success = lecturer.getByRole('alertdialog', { name: 'Submitted successfully', exact: true });
    await success.waitFor();
    assert.equal(writeCount('lecturer'), 2, 'The rejected request and corrected submission should each write once.');
    assert.equal(writes.filter(write => write.group === 'lecturer').at(-1).payload.title, 'Valid project title');
    await success.getByRole('button', { name: 'OK', exact: true }).click();
    await lecturer.getByRole('button', { name: 'Create New Title', exact: true }).waitFor();
    checks.push('all lecturer title fields required, whitespace/red borders/focus, draft title requirement, inline API422, mobile display, complete submission');

    const coordinator = await pageFor('coordinator');
    await coordinator.goto(`${base}/coordinator/files`, { waitUntil: 'networkidle' });
    await coordinator.getByRole('button', { name: 'Publish', exact: true }).click();
    await invalidControl(coordinator.getByLabel('File title', { exact: true }), 'Enter a file title.');
    await invalidControl(coordinator.getByLabel('Upload file', { exact: true }), 'Choose a file to upload.');
    assert.equal(writeCount('coordinator'), 0);
    await noPopup(coordinator);
    await coordinator.getByLabel('File title', { exact: true }).fill('Required template');
    await coordinator.getByLabel('Upload file', { exact: true }).setInputFiles({ name: 'invalid.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') });
    await coordinator.getByRole('button', { name: 'Publish', exact: true }).click();
    await invalidControl(coordinator.getByLabel('Upload file', { exact: true }), 'Choose a PDF, DOC, DOCX, PPT, PPTX, XLS, XLSX, TXT, or ZIP file.');
    assert.equal(writeCount('coordinator'), 0, 'Invalid file formats must not upload.');
    await coordinator.goto(`${base}/coordinator/announcements`, { waitUntil: 'networkidle' });
    await coordinator.getByRole('button', { name: 'Publish', exact: true }).click();
    await invalidControl(coordinator.getByLabel('Announcement title', { exact: true }), 'Enter an announcement title.');
    await invalidControl(coordinator.getByLabel('Message', { exact: true }), 'Write an announcement message.');
    assert.equal(writeCount('coordinator'), 0);
    await coordinator.getByLabel('Announcement title', { exact: true }).fill('Upcoming deadline');
    await coordinator.getByLabel('Message', { exact: true }).fill('Please complete your required information.');
    await coordinator.getByRole('button', { name: 'Publish', exact: true }).click();
    await coordinator.getByText('Announcement published successfully.', { exact: true }).waitFor();
    assert.equal(writeCount('coordinator'), 1);
    await coordinator.goto(`${base}/coordinator/deadlines`, { waitUntil: 'networkidle' });
    await coordinator.getByRole('button', { name: 'Add Event', exact: true }).click();
    await invalidControl(coordinator.getByLabel('Event title', { exact: true }), 'Event title is required.');
    await coordinator.getByLabel('Event title', { exact: true }).fill('Submission window');
    await coordinator.getByLabel('Linked activity', { exact: true }).selectOption('student_ranking');
    await coordinator.getByRole('button', { name: 'Add Event', exact: true }).click();
    await invalidControl(coordinator.getByLabel('Opening time', { exact: true }), 'Opening time is required.');
    await invalidControl(coordinator.getByLabel('Closing time', { exact: true }), 'Closing time is required.');
    await coordinator.getByLabel('Linked activity', { exact: true }).selectOption('general');
    await coordinator.getByText('Opening time is required.', { exact: true }).waitFor({ state: 'detached' });
    await coordinator.getByText('Closing time is required.', { exact: true }).waitFor({ state: 'detached' });
    assert.equal(await coordinator.getByLabel('Opening time', { exact: true }).isDisabled(), true, 'Removing a field requirement should clear its hint.');
    await coordinator.getByLabel('Linked activity', { exact: true }).selectOption('student_ranking');
    await coordinator.getByLabel('Opening time', { exact: true }).fill('2026-10-20T12:00');
    await coordinator.getByLabel('Closing time', { exact: true }).fill('2026-10-19T12:00');
    await coordinator.getByRole('button', { name: 'Add Event', exact: true }).click();
    await invalidControl(coordinator.getByLabel('Closing time', { exact: true }), 'Choose a closing time after the opening time.');
    assert.equal(writeCount('coordinator'), 1, 'Invalid deadline ordering must not create an event.');
    await noPopup(coordinator);
    await screenshot(coordinator, 'coordinator-deadline-requirement.png');
    checks.push('coordinator required uploads, invalid format, announcement correction/publish and native/date-order deadline validation');

    const student = await pageFor('student');
    await student.goto(`${base}/student/application/ranking`, { waitUntil: 'networkidle' });
    await student.getByRole('button', { name: 'Submit', exact: true }).click();
    await student.locator('.field-error').getByText('Please select at least 1 FYP title.', { exact: true }).waitFor();
    assert.equal(await student.locator('[data-ranking-choice="0"]').getAttribute('aria-invalid'), 'true');
    assert.equal(writeCount('student'), 0);
    await noPopup(student);
    await student.goto(`${base}/student/application/proposal/supervisors/101/submit`, { waitUntil: 'networkidle' });
    await student.getByRole('button', { name: 'Submit', exact: true }).click();
    await invalidControl(student.getByLabel('Project title *', { exact: true }), 'Please enter a project title.');
    await invalidControl(student.getByLabel('Potential collaborator *', { exact: true }), 'Potential collaborator is required.');
    await invalidControl(student.getByLabel('Tools *', { exact: true }), 'Tools is required.');
    await invalidControl(student.getByLabel('Project description *', { exact: true }), 'Please enter a project description.');
    await invalidControl(student.getByLabel('Expected outcome *', { exact: true }), 'Please enter the expected outcome.');
    assert.equal(await student.locator('.proposal-form-card .field-required-mark').count(), 5);
    assert(await student.locator('.proposal-form-card .field-required-mark').evaluateAll(elements =>
      elements.every(element => getComputedStyle(element).color === 'rgb(220, 38, 38)')));
    assert.equal(await student.locator('.proposal-form-card [required]').count(), 5);
    assert(await student.locator('.proposal-form-card .field-error').evaluateAll(elements =>
      elements.length === 5 && elements.every(element => getComputedStyle(element).clipPath === 'inset(50%)')),
      'Proposal validation text must be hidden visually while remaining available to screen readers.');
    assert.equal(await student.evaluate(() => document.activeElement.name), 'title');
    await screenshot(student, 'proposal-required-fields.png');
    assert.equal(writeCount('student'), 0);
    await noPopup(student);
    await student.goto(`${base}/student/academic-project`, { waitUntil: 'networkidle' });
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    const link = student.getByLabel('Google Drive Link', { exact: true });
    await student.getByText('Please paste a submission link.', { exact: true }).waitFor();
    assert.equal(await link.getAttribute('aria-invalid'), 'true');
    await link.fill('invalid link');
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    await student.getByText('Please enter a valid link, starting with https:// or http://.', { exact: true }).waitFor();
    assert.equal(writeCount('student'), 0);
    await noPopup(student);
    await link.fill('https://example.com/submission');
    assert.equal(await student.locator('.field-error').count(), 0);
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    await student.getByRole('dialog', { name: 'Link saved successfully.', exact: true }).waitFor();
    assert.equal(writeCount('student'), 1);
    checks.push('student ranking/proposal required hints, invalid submission links block requests, correction keeps success feedback');

    await student.getByRole('button', { name: 'OK', exact: true }).click();
    const edit = student.getByRole('button', { name: 'Edit', exact: true });
    await edit.waitFor();
    assert.equal(await link.isEditable(), false);
    await link.click();
    assert.equal(await link.evaluate(element => getComputedStyle(element).caretColor), 'rgba(0, 0, 0, 0)');
    await edit.click();
    assert.equal(await link.isEditable(), true);
    assert.notEqual(await link.evaluate(element => getComputedStyle(element).caretColor), 'rgba(0, 0, 0, 0)');
    assert(await link.evaluate(element => document.activeElement === element));
    assert.equal(writeCount('student'), 1);
    const updatedLink = 'https://example.com/submission-revised';
    await link.fill(updatedLink);
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    await student.getByRole('dialog', { name: 'Link updated successfully.', exact: true }).getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(await link.isEditable(), false);
    assert.equal(writeCount('student'), 2);
    await student.reload({ waitUntil: 'networkidle' });
    await edit.waitFor();
    assert.equal(await link.inputValue(), updatedLink);
    assert.equal(await link.isEditable(), false);
    checks.push('saved submission links require Edit and return to read-only after saving and reloading');

    const projectOne = student.getByRole('button', { name: 'Academic Project 1', exact: true });
    const projectTwo = student.getByRole('button', { name: 'Academic Project 2', exact: true });
    assert.equal(await projectOne.getAttribute('aria-expanded'), 'true');
    assert.equal(await projectTwo.getAttribute('aria-expanded'), 'false');
    await projectTwo.click();
    assert.equal(await projectOne.getAttribute('aria-expanded'), 'false');
    assert.equal(await projectTwo.getAttribute('aria-expanded'), 'true');
    await student.getByRole('button', { name: 'Viva Session', exact: true }).click();
    await link.and(student.getByPlaceholder('Paste viva slide link', { exact: true })).waitFor();
    await student.getByRole('button', { name: 'Final Report Submission', exact: true }).click();
    await link.and(student.getByPlaceholder('Paste final report link', { exact: true })).waitFor();
    await student.getByRole('button', { name: 'Monitoring Session', exact: true }).click();
    assert.equal(await link.inputValue(), '');
    await link.fill('https://example.com/project-two');
    await student.getByRole('button', { name: 'Save', exact: true }).click();
    await student.getByRole('dialog', { name: 'Link saved successfully.', exact: true }).waitFor();
    await student.getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal(studentSubmissions[1].submissions.monitoring.link_url, 'https://example.com/project-two');
    await projectOne.click();
    assert.equal(await link.inputValue(), updatedLink);
    await projectTwo.click();
    assert.equal(await link.inputValue(), 'https://example.com/project-two');
    await screenshot(student, 'academic-project-two.png');
    await student.setViewportSize({ width: 390, height: 844 });
    assert.equal(await student.evaluate(() => document.documentElement.scrollWidth), 390);
    await screenshot(student, 'academic-project-two-mobile.png');
    checks.push('both Academic Project groups expose three sessions and keep their submission links separate');

    studentHasProject = false;
    await student.setViewportSize({ width: 1440, height: 900 });
    await student.reload({ waitUntil: 'networkidle' });
    const noProject = student.getByRole('alert').filter({ hasText: 'No project has been confirmed yet.' });
    await noProject.waitFor();
    const banner = await noProject.boundingBox();
    const hero = await student.locator('.academic-hero').boundingBox();
    assert(banner.y > hero.y + hero.height, 'The notice should sit below the hero.');
    assert.equal(await student.locator('.academic-side-menu, .academic-form-card, .academic-result-card').count(), 0);
    await student.setViewportSize({ width: 390, height: 844 });
    assert(await noProject.isVisible());
    assert.equal(await student.evaluate(() => document.documentElement.scrollWidth), 390);
    checks.push('the unconfirmed Submission page shows only its notice below the hero on desktop and mobile');

    assert.deepEqual(nativeDialogs, [], 'No browser-native dialogs should appear.');
    assert.deepEqual(runtimeErrors, [], 'Checked forms should not emit runtime errors.');
    console.log(JSON.stringify({ passed: true, checks, screenshots, writes: writes.length }, null, 2));
  } catch (error) {
    console.error(error);
    console.error(`Screenshots: ${output}`);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
