// Panel workflow UI checks. Every API request is intercepted; no live data changes.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const port = Number(process.env.PANEL_WORKFLOW_CHECK_PORT || 5196);
const base = `http://127.0.0.1:${port}`;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-panel-workflow-'));
const user = { id: 7, role: 'coordinator', first_name: 'Test', last_name: 'Coordinator', email: 'coordinator@example.test' };
const lecturerNames = ['Dr Supervisor', 'Dr Alpha', 'Dr Beta', 'Dr Gamma', 'Dr Delta', 'Dr Epsilon'];
const clone = value => JSON.parse(JSON.stringify(value));

function initialFixture() {
  const lecturers = lecturerNames.map((name, index) => ({
    user_id: index + 1, name, department: 'Department of Software Engineering',
    area: 'Software Engineering', expertise: 'Software quality and allocation systems',
    is_available: true, max_panel_load: 6, assigned_count: 0, published_count: 0,
  }));
  const assignments = ['Published Ada', 'Unassigned Ben', 'Ready Chen'].map((student_name, index) => ({
    id: index === 1 ? null : 501 + index, project_allocation_id: 101 + index,
    student_user_id: 201 + index, student_name, matric_number: `WIA00${index + 1}`,
    project_title: `Panel workflow project ${index + 1}`, project_area: 'Software Engineering',
    supervisor_user_id: 1, supervisor_name: 'Dr Supervisor', source_type: 'ranked_title',
    selected_rank: 1, source_reference: 'Ranked title · Choice 1 allocated',
    panel_one_user_id: index === 0 ? 2 : index === 2 ? 4 : null,
    panel_two_user_id: index === 0 ? 3 : index === 2 ? 5 : null,
    panel_one_name: index === 0 ? 'Dr Alpha' : index === 2 ? 'Dr Gamma' : null,
    panel_two_name: index === 0 ? 'Dr Beta' : index === 2 ? 'Dr Delta' : null,
    published_panel_one_user_id: index === 0 ? 2 : null,
    published_panel_two_user_id: index === 0 ? 3 : null,
    published_panel_one_name: index === 0 ? 'Dr Alpha' : null,
    published_panel_two_name: index === 0 ? 'Dr Beta' : null,
    has_pending_revision: false, issues: [],
    panel_reasons: index === 1 ? [] : ['Matching project area; saved workload 1/6.', 'Matching project area; saved workload 1/6.'],
    status: index === 0 ? 'published' : index === 2 ? 'ready' : 'unassigned',
    allocation_method: index === 1 ? null : 'automatic',
  }));
  return { assignments, lecturers, conflicts: [], issues: [], is_published: false, has_published_assignments: true };
}

function updateWorkload(state) {
  for (const lecturer of state.lecturers) {
    lecturer.assigned_count = state.assignments.reduce((count, row) => count
      + Number(row.panel_one_user_id === lecturer.user_id) + Number(row.panel_two_user_id === lecturer.user_id), 0);
    lecturer.published_count = state.assignments.reduce((count, row) => count
      + Number(row.published_panel_one_user_id === lecturer.user_id) + Number(row.published_panel_two_user_id === lecturer.user_id), 0);
  }
  state.is_published = state.assignments.every(row => row.status === 'published');
  state.has_published_assignments = state.assignments.some(row => row.published_panel_one_user_id != null);
  return state;
}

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
    const context = await browser.newContext({ viewport: { width: 1176, height: 1031 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [], writes = [];
    let fixture = updateWorkload(initialFixture()), failNextWrite = false, failLoad = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(user => {
      sessionStorage.setItem('fypAuthToken', 'panel-ui-test-token');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
    }, user);
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname, method = request.method();
      const send = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      assert.equal(request.headers().authorization, 'Bearer panel-ui-test-token');
      if (endpoint === '/api/auth/me') return send(user);
      if (endpoint.includes('/messages/')) return send({ unread_count: 0 });
      if (endpoint === '/api/panels/coordinator/assignments' && method === 'GET') {
        return failLoad ? send({ detail: 'Panel service is temporarily unavailable.' }, 503) : send(fixture);
      }
      if (endpoint.startsWith('/api/panels/coordinator/') && method !== 'GET') {
        const payload = request.postData() ? request.postDataJSON() : null;
        writes.push({ method, endpoint, payload: clone(payload) });
        if (failNextWrite) {
          failNextWrite = false;
          return send({ detail: 'Dr Alpha exceeds the panel workload limit (7/6). Publish dependent changes together.' }, 409);
        }
        if (endpoint.endsWith('/generate')) {
          for (const row of fixture.assignments) {
            if (row.id != null && (payload.mode === 'missing' || row.published_panel_one_user_id != null)) continue;
            row.id ??= 502;
            row.panel_one_user_id = 2;
            row.panel_two_user_id = 4;
            row.panel_one_name = 'Dr Alpha';
            row.panel_two_name = 'Dr Gamma';
            row.status = 'ready';
            row.allocation_method = 'automatic';
            row.panel_reasons = ['Matching project area; saved workload 2/6.', 'Matching project area; saved workload 2/6.'];
          }
          return send({ ...updateWorkload(fixture), generated_count: 1 });
        }
        if (endpoint.endsWith('/validate')) {
          for (const edit of payload.assignments) {
            const row = fixture.assignments.find(row => edit.assignment_id != null
              ? row.id === edit.assignment_id : row.project_allocation_id === edit.project_allocation_id);
            assert(row, 'Validation must identify a real mocked project.');
            row.id ??= 502;
            row.panel_one_user_id = edit.panel_one_user_id;
            row.panel_two_user_id = edit.panel_two_user_id;
            row.panel_one_name = lecturerNames[edit.panel_one_user_id - 1];
            row.panel_two_name = lecturerNames[edit.panel_two_user_id - 1];
            row.status = 'ready';
            row.allocation_method = 'manual';
            row.has_pending_revision = row.published_panel_one_user_id != null;
          }
          return send(updateWorkload(fixture));
        }
        if (endpoint.endsWith('/publish')) {
          const selected = payload.assignment_ids || fixture.assignments.filter(row => row.status === 'ready').map(row => row.id);
          for (const id of selected) {
            const row = fixture.assignments.find(row => row.id === id);
            assert.equal(row.status, 'ready', 'Only ready rows should be published.');
            row.status = 'published';
            row.has_pending_revision = false;
            for (const suffix of ['one_user_id', 'two_user_id', 'one_name', 'two_name']) row[`published_panel_${suffix}`] = row[`panel_${suffix}`];
          }
          return send({ ...updateWorkload(fixture), published_count: selected.length });
        }
        if (/\/lecturers\/\d+$/.test(endpoint) && method === 'PATCH') {
          const lecturer = fixture.lecturers.find(item => item.user_id === Number(endpoint.split('/').at(-1)));
          assert(lecturer, 'Setting changes must identify a mocked lecturer.');
          Object.assign(lecturer, payload);
          return send(updateWorkload(fixture));
        }
        if (endpoint.endsWith('/conflicts') && method === 'POST') {
          fixture.conflicts.push({ id: 901, ...payload });
          return send(fixture, 201);
        }
        if (/\/conflicts\/\d+$/.test(endpoint) && method === 'DELETE') {
          fixture.conflicts = fixture.conflicts.filter(item => item.id !== Number(endpoint.split('/').at(-1)));
          return send(fixture);
        }
        throw Error(`Unexpected mocked panel write: ${method} ${endpoint}`);
      }
      if (method !== 'GET') throw Error(`Unexpected write: ${method} ${endpoint}`);
      return send([]);
    });
    const open = () => page.goto(`${base}/coordinator/panels`, { waitUntil: 'networkidle' });
    const reset = async () => {
      fixture = updateWorkload(initialFixture());
      writes.length = 0;
      await open();
    };
    const lastWrite = suffix => writes.filter(item => item.endpoint.endsWith(suffix)).at(-1);
    const noOverflow = async () => {
      const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
        outside: [...document.querySelectorAll('body *')].filter(node => {
          if (node.getBoundingClientRect().right <= innerWidth + 1) return false;
          for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            if (['hidden', 'auto', 'scroll', 'clip'].includes(getComputedStyle(parent).overflowX)) return false;
          }
          return true;
        }).slice(0, 20).map(node => ({ tag: node.tagName, className: node.className, right: node.getBoundingClientRect().right })) }));
      assert(geometry.scroll <= geometry.width + 1, `The page should not overflow horizontally: ${JSON.stringify(geometry)}`);
    };

    const row = name => page.locator('.panel-assignment-table tbody tr').filter({ hasText: name });
    const openStudent = name => page.getByRole('button', { name: `Review ${name}'s panel assignment`, exact: true }).click();
    const panel = slot => page.locator('.panel-member-editor').getByRole('combobox', { name: new RegExp(`^Panel ${slot}`) });
    const save = () => page.getByRole('button', { name: 'Save & validate changes', exact: true }).click();
    const saved = () => page.getByRole('status').filter({ hasText: 'Changes saved and validated.' }).waitFor();
    const selectForPublish = name => page.getByRole('checkbox', { name: `Select ${name} for publication`, exact: true }).check();
    const publishPreview = () => page.getByRole('button', { name: /^Publish (selected|ready)/ }).click();
    const dialog = () => page.getByRole('dialog');
    const confirmed = () => page.getByRole('status').filter({ hasText: 'assignment published.' }).waitFor();

    // Ready rows remain publishable when another student has no assignment.
    await open();
    assert(await page.getByRole('button', { name: 'Generate missing assignments', exact: true }).isEnabled());
    await selectForPublish('Ready Chen');
    await publishPreview();
    assert.match(await dialog().innerText(), /Ready Chen/);
    assert.doesNotMatch(await dialog().innerText(), /Unassigned Ben/);
    await dialog().getByRole('button', { name: 'Publish 1 assignment', exact: true }).click();
    await confirmed();
    assert.deepEqual(lastWrite('/publish').payload.assignment_ids, [503]);
    assert.deepEqual(lastWrite('/publish').payload.expected_assignments, [{ assignment_id: 503, panel_one_user_id: 4, panel_two_user_id: 5 }]);
    assert.equal(fixture.assignments[1].status, 'unassigned');

    // Manual creation previews load and saves by project ID; failed saves retain edits.
    await reset();
    await openStudent('Unassigned Ben');
    assert(await panel(1).isEnabled());
    await panel(1).selectOption('2');
    await save();
    await page.locator('.field-error').getByText('Select a lecturer for Panel 2.', { exact: true }).waitFor();
    assert.equal(await panel(2).getAttribute('aria-invalid'), 'true');
    assert(await panel(2).evaluate(element => element === document.activeElement), 'Missing panel member should receive focus.');
    assert.equal(writes.length, 0);
    await panel(2).selectOption('4');
    assert.notEqual(await panel(2).getAttribute('aria-invalid'), 'true', 'Selecting a member should clear the field error.');
    assert.match(await row('Unassigned Ben').innerText(), /Unsaved changes/);
    assert.match(await page.locator('.panel-workload-item').filter({ hasText: 'Dr Alpha' }).innerText(), /1\/6.*2\/6/s);
    assert(await page.getByRole('button', { name: 'Generate missing assignments', exact: true }).isDisabled());
    await page.screenshot({ path: path.join(output, 'desktop-unsaved.png'), fullPage: true });
    failNextWrite = true;
    await save();
    await page.getByRole('alert').filter({ hasText: 'Dr Alpha exceeds' }).waitFor();
    assert.equal(await panel(1).inputValue(), '2');
    assert.match(await row('Unassigned Ben').innerText(), /Unsaved changes/);
    await save();
    await saved();
    assert.deepEqual(lastWrite('/validate').payload.assignments, [{ project_allocation_id: 102, panel_one_user_id: 2, panel_two_user_id: 4 }]);
    assert.match(await row('Unassigned Ben').innerText(), /Ready/);
    await selectForPublish('Unassigned Ben');
    await publishPreview();
    await dialog().getByRole('button', { name: 'Publish 1 assignment', exact: true }).click();
    await confirmed();
    assert.deepEqual(lastWrite('/publish').payload.assignment_ids, [502]);
    assert.equal(fixture.assignments[2].status, 'ready');

    // A replacement keeps the old published pair until the reviewed batch succeeds.
    await reset();
    await openStudent('Published Ada');
    await panel(1).selectOption('6');
    await save();
    await saved();
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 2);
    assert.match(await page.locator('.panel-published-pair').innerText(), /Dr Alpha/);
    await selectForPublish('Published Ada');
    await publishPreview();
    assert.match(await dialog().innerText(), /Replacement/);
    assert.match(await dialog().innerText(), /Dr Alpha/);
    assert.match(await dialog().innerText(), /Dr Epsilon/);
    await page.screenshot({ path: path.join(output, 'desktop-publication-preview.png'), fullPage: true });
    failNextWrite = true;
    await dialog().getByRole('button', { name: 'Publish 1 assignment', exact: true }).click();
    await dialog().getByRole('alert').filter({ hasText: 'Publish dependent changes together' }).waitFor();
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 2);
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    await publishPreview();
    await dialog().getByRole('button', { name: 'Publish 1 assignment', exact: true }).click();
    await confirmed();
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 6);

    // Incremental generation and deliberate rebalance preserve published panels.
    await reset();
    const originalPublished = clone(fixture.assignments[0]);
    await page.getByRole('button', { name: 'Generate missing assignments', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'assignment generated and validated' }).waitFor();
    assert.equal(lastWrite('/generate').payload.mode, 'missing');
    assert.deepEqual(fixture.assignments[0], originalPublished);
    assert.equal(fixture.assignments[1].status, 'ready');
    await page.getByRole('button', { name: 'Rebalance unpublished', exact: true }).click();
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.filter(item => item.endpoint.endsWith('/generate')).length, 1);
    await page.getByRole('button', { name: 'Rebalance unpublished', exact: true }).click();
    await dialog().getByRole('button', { name: 'Rebalance assignments', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'assignment rebalanced and validated' }).waitFor();
    assert.equal(lastWrite('/generate').payload.mode, 'rebalance_unpublished');
    assert.deepEqual(fixture.assignments[0], originalPublished);

    // Configuration is available after publication, with excluded options explained.
    await reset();
    await page.getByText('Manage lecturer availability and capacity', { exact: true }).click();
    const epsilon = page.locator('.panel-setting-row').filter({ hasText: 'Dr Epsilon' });
    await epsilon.getByRole('spinbutton').fill('0');
    await epsilon.getByRole('checkbox').uncheck();
    await epsilon.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Lecturer settings saved.' }).waitFor();
    assert.deepEqual(lastWrite('/lecturers/6').payload, { is_available: false, max_panel_load: 0 });
    assert(await panel(1).locator('option[value="6"]').evaluate(option => option.disabled), await panel(1).locator('option[value="6"]').evaluate(option => option.outerHTML));
    await page.locator('.panel-project-conflicts summary').click();
    await page.locator('.panel-project-conflicts').getByRole('combobox').selectOption('4');
    await page.getByPlaceholder('Describe the conflict').fill('Declared project conflict');
    await page.getByRole('button', { name: 'Add conflict', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Project conflict recorded.' }).waitFor();
    assert.deepEqual(lastWrite('/conflicts').payload, { project_allocation_id: 101, lecturer_user_id: 4, reason: 'Declared project conflict' });
    assert(await panel(1).locator('option[value="4"]').evaluate(option => option.disabled));
    await page.getByRole('button', { name: 'Remove conflict for Dr Gamma', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Project conflict removed.' }).waitFor();
    assert.equal(lastWrite('/conflicts/901').method, 'DELETE');
    assert.equal(fixture.conflicts.length, 0);
    assert.equal(await panel(1).locator('option[value="4"]').evaluate(option => option.disabled), false);

    // A deactivated lecturer's existing published name remains visible for replacement.
    fixture = updateWorkload(initialFixture());
    fixture.lecturers = fixture.lecturers.filter(lecturer => lecturer.user_id !== 2);
    await open();
    assert.match(await row('Published Ada').innerText(), /Dr Alpha/);
    assert.match(await panel(1).locator('option[value="2"]').innerText(), /Dr Alpha.*No longer active/);
    assert(await panel(1).locator('option[value="2"]').evaluate(option => option.disabled));

    // Responsive layouts, modal focus and recoverable load errors.
    await reset();
    await noOverflow();
    await page.screenshot({ path: path.join(output, 'desktop-panels.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile-panels.png'), fullPage: true });
    await noOverflow();
    await publishPreview();
    assert(await dialog().evaluate(node => node.contains(document.activeElement)), 'Focus stays inside the publication dialog.');
    await page.screenshot({ path: path.join(output, 'mobile-publication-preview.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    failLoad = true;
    await open();
    await page.getByRole('alert').filter({ hasText: 'Panel service is temporarily unavailable.' }).waitFor();
    assert(await page.getByRole('button', { name: 'Generate missing assignments', exact: true }).isDisabled());
    failLoad = false;
    await open();
    await row('Published Ada').waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: mocked panel workflow browser checks.');
    console.log(`Screenshots: ${output}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
