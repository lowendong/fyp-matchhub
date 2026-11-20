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
    user_id: index + 1, name, department: ['Department of Software Engineering', 'Software Engineering', 'software engineering', 'Multimedia', 'Department of Information Systems', 'Research Computing'][index],
    area: 'Software Engineering', expertise: 'Software quality and allocation systems',
    is_available: true, max_panel_load: 6, assigned_count: 0, published_count: 0,
  }));
  const assignments = ['Published Ada', 'Unassigned Ben', 'Ready Chen'].map((student_name, index) => ({
    id: index === 1 ? null : 501 + index, project_allocation_id: 101 + index,
    student_user_id: 201 + index, student_name, matric_number: `WIA00${index + 1}`,
    project_title: `Panel workflow project ${index + 1}`, project_area: 'Software Engineering',
    student_programme: ['Multimedia', 'Software Engineering', null][index],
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
          const limitIssue = 'Dr Alpha is over the panel limit (7/6).';
          const detail = endpoint.endsWith('/publish') ? `Publish related changes together or adjust the panels. ${limitIssue}` : limitIssue;
          return send({ detail }, 409);
        }
        if (endpoint.endsWith('/generate')) {
          let generatedCount = 0;
          for (const row of fixture.assignments) {
            if (payload.mode === 'missing' ? row.id != null : row.status !== 'ready') continue;
            if (payload.assignment_ids && !payload.assignment_ids.includes(row.id)) continue;
            row.id ??= 502;
            row.panel_one_user_id = 2;
            row.panel_two_user_id = 4;
            row.panel_one_name = 'Dr Alpha';
            row.panel_two_name = 'Dr Gamma';
            row.status = 'ready';
            row.allocation_method = row.has_pending_revision ? 'manual' : 'automatic';
            row.panel_reasons = ['Matching project area; saved workload 2/6.', 'Matching project area; saved workload 2/6.'];
            generatedCount++;
          }
          return send({ ...updateWorkload(fixture), generated_count: generatedCount });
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
          for (const row of fixture.assignments) {
            if (['needs_review', 'draft'].includes(row.status)) row.status = 'ready';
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
        throw Error(`Unexpected mocked panel write: ${method} ${endpoint}`);
      }
      if (method !== 'GET') throw Error(`Unexpected write: ${method} ${endpoint}`);
      return send([]);
    });
    const open = () => page.goto(`${base}/coordinator/panels`, { waitUntil: 'networkidle' });
    const status = page.getByRole('combobox', { name: 'Status', exact: true });
    const reset = async () => {
      fixture = updateWorkload(initialFixture());
      writes.length = 0;
      await open();
      await status.selectOption('All assignments');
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
    const editor = page.locator('.panel-assignment-editor');
    const save = () => editor.getByRole('button', { name: 'Save changes', exact: true }).click();
    const saved = () => page.getByRole('status').getByText('Changes saved', { exact: true }).waitFor();
    const selectAssignment = name => page.getByRole('checkbox', { name: `Select ${name}`, exact: true }).check();
    const publishPreview = () => page.locator('.panel-workflow-actions').getByRole('button', { name: /^Publish(?:$| selected)/ }).click();
    const dialog = () => page.getByRole('dialog');
    const confirmed = () => page.getByRole('status').getByText('1 assignment published.', { exact: true }).waitFor();

    // Ready rows remain publishable when another student has no assignment.
    await open();
    await row('Ready Chen').waitFor();
    assert.equal(await page.locator('.page-breadcrumb-text').innerText(), 'Panel Allocation');
    assert.equal(await page.getByRole('searchbox', { name: 'Search assignments' }).getAttribute('placeholder'), 'Student, matric no, project or supervisor');
    assert.equal(await status.inputValue(), 'Ready');
    assert.equal(await row('Published Ada').count(), 0);
    assert.equal(await row('Unassigned Ben').count(), 0);
    await status.selectOption('All assignments');
    const workloadCard = page.locator('.panel-workload-card');
    await workloadCard.getByRole('heading', { name: 'Supervisor workload', exact: true }).waitFor();
    const person = name => workloadCard.locator('.panel-workload-person').filter({ hasText: name });
    const departmentToggle = name => workloadCard.getByRole('button', { name, exact: true });
    const editDepartment = name => workloadCard.getByRole('button', { name: `Edit ${name} lecturer limits`, exact: true });
    const closeEditing = name => workloadCard.getByRole('button', { name: `Close ${name} lecturer settings`, exact: true });
    const expandDepartment = async name => {
      if (await departmentToggle(name).getAttribute('aria-expanded') === 'false') await departmentToggle(name).click();
    };
    const assertLecturerColumns = async (group, columns) => {
      const boxes = await group.locator('.panel-workload-person').evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }));
      assert.equal(new Set(boxes.map(box => box.x)).size, columns, 'Lecturer cards use the expected number of columns.');
      boxes.forEach((box, index) => {
        if (index % columns > 0) {
          const previous = boxes[index - 1];
          assert(Math.abs(box.y - previous.y) <= 1 && box.x >= previous.x + previous.width, 'Cards align side by side without overlap.');
        }
        if (index >= columns) {
          const above = boxes[index - columns];
          assert(box.x === above.x && box.y >= above.y + above.height, 'Cards wrap into aligned rows without overlap.');
        }
      });
    };
    // Keep fixed page chrome out of the isolated component captures.
    const captureWorkload = name => workloadCard.screenshot({ path: path.join(output, name), animations: 'disabled',
      style: '.portal-topbar, .panel-publish-bar { display: none !important; }' });
    assert.deepEqual(await workloadCard.locator('.panel-department-toggle').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))),
      ['Software Engineering', 'Information System', 'Multimedia', 'Research Computing']);
    const softwareGroup = workloadCard.locator('.panel-department-group').filter({ has: page.getByRole('button', { name: 'Software Engineering', exact: true }) });
    assert.equal(await softwareGroup.locator('.panel-workload-person').count(), 3, 'Department name variants belong to one group.');
    assert.deepEqual(await softwareGroup.locator('.panel-workload-name').allTextContents(), ['Dr Alpha', 'Dr Beta', 'Dr Supervisor']);
    for (const name of lecturerNames) assert.equal(await workloadCard.getByText(name, { exact: true }).count(), 1, 'Each lecturer appears once.');
    assert.equal(await workloadCard.getByRole('spinbutton').count(), 0, 'Settings start hidden.');
    assert.equal(await workloadCard.getByText('Assignments / limit', { exact: true }).count(), 0);
    assert.equal(await editDepartment('Software Engineering').count(), 0, 'Collapsed departments hide the pencil.');
    assert.equal(await page.locator('.panel-publish-summary').innerText(), '1 assignment ready to publish');
    assert.equal(await workloadCard.locator('.panel-department-toggle[aria-expanded="false"]').count(), 4, 'All departments start collapsed.');
    assert.equal(await workloadCard.getByRole('meter').count(), 0, 'Collapsed lecturer lists are hidden from accessibility navigation.');
    await captureWorkload('workload-collapsed-desktop.png');
    await departmentToggle('Software Engineering').press('Enter');
    assert.equal(await departmentToggle('Software Engineering').getAttribute('aria-expanded'), 'true');
    assert(await person('Dr Alpha').isVisible());
    await assertLecturerColumns(softwareGroup, 3);
    await departmentToggle('Multimedia').click();
    assert.equal(await departmentToggle('Software Engineering').getAttribute('aria-expanded'), 'true', 'Departments expand independently.');
    assert(await person('Dr Gamma').isVisible());
    await departmentToggle('Software Engineering').press('Space');
    assert.equal(await departmentToggle('Software Engineering').getAttribute('aria-expanded'), 'false');
    assert(await person('Dr Alpha').isHidden());
    assert(await person('Dr Gamma').isVisible(), 'Collapsing one department keeps other departments open.');
    await departmentToggle('Multimedia').click();
    await expandDepartment('Software Engineering');
    assert.equal(writes.length, 0, 'Department disclosure controls do not save data.');
    await captureWorkload('workload-desktop.png');
    assert.deepEqual((await page.getByRole('columnheader').allTextContents()).map(label => label.trim()), ['Select ready', 'Student & project', 'Department', 'Supervisor', 'Panels', 'Status']);
    assert.equal(await row('Published Ada').locator('.panel-department-cell').innerText(), 'Multimedia');
    assert.equal(await row('Ready Chen').locator('.panel-department-cell').innerText(), '—');
    assert.equal(await row('Published Ada').locator('.panel-student-name small').innerText(), 'WIA001');
    assert.equal(await row('Published Ada').locator('.panel-student-name + span').innerText(), 'Panel workflow project 1');
    assert.doesNotMatch(await page.locator('.panel-assignment-list-card').innerText(), /Select ready rows to publish a smaller batch/);
    await row('Ready Chen').getByText('Ready Chen', { exact: true }).press('Enter');
    assert.equal(await editor.getAttribute('aria-label'), 'Edit panels for Ready Chen');
    await row('Published Ada').getByText('Dr Supervisor', { exact: true }).click();
    assert.equal(await editor.getAttribute('aria-label'), 'Edit panels for Published Ada');
    assert.doesNotMatch(await editor.innerText(), /Published Ada|WIA001|Panel workflow project 1|Panel members/);
    assert.doesNotMatch(await page.locator('.panel-assignment-editor').innerText(), /Choose two different lecturers|saved workload|Currently published|Project conflicts/);
    assert(await page.getByRole('button', { name: 'Fill missing panels', exact: true }).isEnabled());
    await selectAssignment('Ready Chen');
    await publishPreview();
    await page.getByRole('dialog', { name: 'Publish 1 assignment?', exact: true }).waitFor();
    assert(await dialog().evaluate(node => node.matches('.applicant-decision-dialog')));
    assert.deepEqual(await dialog().getByRole('button').allTextContents(), ['Cancel', 'Publish']);
    assert.doesNotMatch(await dialog().innerText(), /Ready Chen|Unassigned Ben/);
    await dialog().getByRole('button', { name: 'Publish', exact: true }).click();
    await confirmed();
    assert.deepEqual(lastWrite('/publish').payload.assignment_ids, [503]);
    assert.deepEqual(lastWrite('/publish').payload.expected_assignments, [{ assignment_id: 503, panel_one_user_id: 4, panel_two_user_id: 5 }]);
    assert.equal(fixture.assignments[1].status, 'unassigned');

    // Manual creation updates the table and workload only after a successful save.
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
    assert.equal(await row('Unassigned Ben').locator('td:last-child').innerText(), 'Pending');
    assert.match(await row('Unassigned Ben').innerText(), /Choose or generate panels/);
    assert.doesNotMatch(await row('Unassigned Ben').innerText(), /Unsaved edits/);
    await expandDepartment('Software Engineering');
    assert.equal(await person('Dr Alpha').locator('.panel-workload-value').innerText(), '1/6');
    assert.equal(await person('Dr Alpha').getByRole('meter').getAttribute('aria-valuenow'), '1');
    await editDepartment('Software Engineering').click();
    assert(await person('Dr Alpha').getByRole('spinbutton').isEnabled());
    assert(await person('Dr Alpha').getByRole('checkbox').isEnabled());
    assert.equal(await person('Dr Alpha').locator('.panel-workload-identity').innerText(), 'Dr Alpha');
    assert.equal(await person('Dr Alpha').locator('.panel-workload-identity > input + strong').count(), 1);
    assert.equal(await closeEditing('Software Engineering').innerText(), '');
    assert.equal(await closeEditing('Software Engineering').getAttribute('title'), null);
    await closeEditing('Software Engineering').click();
    assert(await page.getByRole('button', { name: 'Fill missing panels', exact: true }).isEnabled());
    failNextWrite = true;
    await save();
    await page.getByRole('alert').getByText('Dr Alpha is over the panel limit (7/6).', { exact: true }).waitFor();
    assert.equal(await panel(1).inputValue(), '2');
    assert.match(await row('Unassigned Ben').innerText(), /Choose or generate panels/);
    await save();
    await saved();
    assert.deepEqual(lastWrite('/validate').payload.assignments, [{ project_allocation_id: 102, panel_one_user_id: 2, panel_two_user_id: 4 }]);
    assert.match(await row('Unassigned Ben').innerText(), /Ready/);
    assert.equal(await person('Dr Alpha').locator('.panel-workload-value').innerText(), '2/6');
    await selectAssignment('Unassigned Ben');
    await publishPreview();
    await dialog().getByRole('button', { name: 'Publish', exact: true }).click();
    await confirmed();
    assert.deepEqual(lastWrite('/publish').payload.assignment_ids, [502]);
    assert.equal(fixture.assignments[2].status, 'ready');

    // A replacement keeps the old published pair until the reviewed batch succeeds.
    await reset();
    await openStudent('Published Ada');
    await panel(1).selectOption('6');
    assert.match(await row('Published Ada').locator('.panel-member-stack').innerText(), /Dr Alpha/);
    assert.doesNotMatch(await row('Published Ada').locator('.panel-member-stack').innerText(), /Dr Epsilon/);
    await openStudent('Ready Chen');
    await panel(1).selectOption('6');
    await openStudent('Published Ada');
    assert.equal(await panel(1).inputValue(), '2');
    assert(await editor.getByRole('button', { name: 'Save changes', exact: true }).isDisabled());
    assert.equal(writes.length, 0);
    await panel(1).selectOption('6');
    await save();
    await saved();
    assert.deepEqual(lastWrite('/validate').payload.assignments, [{ assignment_id: 501, panel_one_user_id: 6, panel_two_user_id: 3 }]);
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 2);
    assert.equal(fixture.assignments[2].panel_one_user_id, 4);
    assert.match(await row('Published Ada').locator('.panel-member-stack').innerText(), /Dr Epsilon/);
    assert.equal(await row('Published Ada').locator('td:last-child').innerText(), 'Ready');
    assert.doesNotMatch(await editor.innerText(), /The current panel stays published/);
    await selectAssignment('Published Ada');
    await publishPreview();
    assert.doesNotMatch(await dialog().innerText(), /Replacement|Dr Alpha|Dr Epsilon/);
    await page.screenshot({ path: path.join(output, 'desktop-publication-preview.png'), fullPage: true });
    failNextWrite = true;
    await dialog().getByRole('button', { name: 'Publish', exact: true }).click();
    await dialog().getByRole('alert').filter({ hasText: 'Publish related changes together or adjust the panels.' }).waitFor();
    assert.equal(await page.getByRole('alert').count(), 1, 'Show the publish error only in the open dialog.');
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 2);
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    await publishPreview();
    await dialog().getByRole('button', { name: 'Publish', exact: true }).click();
    await confirmed();
    assert.equal(fixture.assignments[0].published_panel_one_user_id, 6);

    // Fill missing panels leaves existing rows alone. Rebalance uses the checked rows when selected.
    await reset();
    const originalPublished = clone(fixture.assignments[0]);
    await page.getByRole('button', { name: 'Fill missing panels', exact: true }).click();
    await page.getByRole('status').getByText('1 assignment generated. Review and publish the ready assignments.', { exact: true }).waitFor();
    assert.equal(lastWrite('/generate').payload.mode, 'missing');
    assert.deepEqual(fixture.assignments[0], originalPublished);
    assert.equal(fixture.assignments[1].status, 'ready');
    await openStudent('Published Ada');
    await panel(1).selectOption('6');
    await save();
    await saved();
    const otherAssignments = clone(fixture.assignments.slice(0, 2));
    await selectAssignment('Ready Chen');
    await status.selectOption('Published');
    await page.getByRole('button', { name: 'Rebalance selected (1)', exact: true }).click();
    await dialog().getByText('Rebalance panels for 1 selected Ready assignment.', { exact: true }).waitFor();
    await dialog().getByRole('button', { name: 'Rebalance', exact: true }).click();
    await page.getByRole('status').getByText('1 assignment rebalanced. Review and publish the ready assignments.', { exact: true }).waitFor();
    assert.deepEqual(lastWrite('/generate').payload, { mode: 'rebalance_ready', assignment_ids: [503] });
    assert.deepEqual(fixture.assignments.slice(0, 2), otherAssignments);
    assert.equal(fixture.assignments[2].panel_one_user_id, 2);
    await page.getByRole('button', { name: 'Publish selected (1)', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page.getByRole('button', { name: 'Rebalance', exact: true }).click();
    await dialog().getByText('Rebalance panels for all 3 Ready assignments.', { exact: true }).waitFor();
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.filter(item => item.endpoint.endsWith('/generate')).length, 2);
    await page.getByRole('button', { name: 'Rebalance', exact: true }).click();
    await dialog().getByRole('button', { name: 'Rebalance', exact: true }).click();
    await page.getByRole('status').getByText('3 assignments rebalanced. Review and publish the ready assignments.', { exact: true }).waitFor();
    assert.deepEqual(lastWrite('/generate').payload, { mode: 'rebalance_ready', assignment_ids: [501, 502, 503] });
    assert.equal(fixture.assignments[0].panel_one_user_id, 2);
    assert.equal(fixture.assignments[0].panel_two_user_id, 4);
    assert.equal(fixture.assignments[0].published_panel_one_user_id, originalPublished.published_panel_one_user_id);
    assert.equal(fixture.assignments[0].published_panel_two_user_id, originalPublished.published_panel_two_user_id);

    // Configuration is available after publication, with excluded options explained.
    await reset();
    fixture.conflicts = [{ id: 901, project_allocation_id: 101, lecturer_user_id: 4, reason: 'Declared project conflict' }];
    await expandDepartment('Software Engineering');
    await expandDepartment('Research Computing');
    await editDepartment('Research Computing').click();
    assert.equal(await softwareGroup.getByRole('spinbutton').count(), 0, 'The pencil only opens settings for its own department.');
    await captureWorkload('workload-edit-desktop.png');
    const epsilon = person('Dr Epsilon');
    await epsilon.getByRole('spinbutton').fill('501');
    await epsilon.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal(writes.length, 0, 'Invalid capacity cannot be saved.');
    await epsilon.getByRole('spinbutton').fill('0');
    await epsilon.getByRole('checkbox').uncheck();
    await departmentToggle('Research Computing').click();
    assert(await epsilon.isHidden());
    await departmentToggle('Research Computing').click();
    assert.equal(await epsilon.getByRole('spinbutton').inputValue(), '0', 'Collapsing a department preserves pending capacity.');
    assert.equal(await epsilon.getByRole('checkbox').isChecked(), false, 'Collapsing a department preserves pending availability.');
    assert.equal(writes.length, 0, 'Toggling a department never saves pending lecturer settings.');
    await closeEditing('Research Computing').click();
    await editDepartment('Research Computing').click();
    assert.equal(await epsilon.getByRole('spinbutton').inputValue(), '0', 'Toggling settings preserves pending input.');
    await epsilon.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('status').getByText('Supervisor workload save successfully.', { exact: true }).waitFor();
    assert.deepEqual(lastWrite('/lecturers/6').payload, { is_available: false, max_panel_load: 0 });
    assert.match(await epsilon.innerText(), /Unavailable/);
    assert(await panel(1).locator('option[value="6"]').evaluate(option => option.disabled), await panel(1).locator('option[value="6"]').evaluate(option => option.outerHTML));
    const conflictOption = panel(1).locator('option[value="4"]');
    assert(await conflictOption.evaluate(option => option.disabled));
    assert.match(await conflictOption.innerText(), /Declared project conflict/);

    // A deactivated lecturer's existing published name remains visible for replacement.
    fixture = updateWorkload(initialFixture());
    fixture.lecturers = fixture.lecturers.filter(lecturer => lecturer.user_id !== 2);
    await open();
    await status.selectOption('Published');
    assert.match(await row('Published Ada').innerText(), /Dr Alpha/);
    assert.match(await panel(1).locator('option[value="2"]').innerText(), /Dr Alpha.*No longer active/);
    assert(await panel(1).locator('option[value="2"]').evaluate(option => option.disabled));

    // Responsive layouts, modal focus and recoverable load errors.
    await reset();
    await noOverflow();
    await page.screenshot({ path: path.join(output, 'desktop-panels.png'), fullPage: true });
    await page.setViewportSize({ width: 800, height: 900 });
    await expandDepartment('Software Engineering');
    await assertLecturerColumns(softwareGroup, 2);
    await departmentToggle('Software Engineering').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await captureWorkload('workload-collapsed-mobile.png');
    await expandDepartment('Software Engineering');
    await assertLecturerColumns(softwareGroup, 1);
    await captureWorkload('workload-mobile.png');
    await editDepartment('Software Engineering').click();
    await captureWorkload('workload-edit-mobile.png');
    await noOverflow();
    await closeEditing('Software Engineering').click();
    await page.screenshot({ path: path.join(output, 'mobile-panels.png'), fullPage: true });
    await noOverflow();
    await publishPreview();
    assert(await dialog().evaluate(node => node.contains(document.activeElement)), 'Focus stays inside the publication dialog.');
    await page.screenshot({ path: path.join(output, 'mobile-publication-preview.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
    failLoad = true;
    await open();
    await page.getByRole('alert').getByText('Something went wrong. Try again.', { exact: true }).waitFor();
    assert(await page.getByRole('button', { name: 'Fill missing panels', exact: true }).isDisabled());
    failLoad = false;
    await open();
    await row('Ready Chen').waitFor();

    fixture.assignments[2].status = 'needs_review';
    fixture.assignments[2].issues = [{}];
    fixture.issues = [{ message: 'Dr Alpha is over the panel limit (7/6).' }, {}];
    await open();
    await page.getByText('1 allocation issue to review', { exact: true }).waitFor();
    await page.getByText('Dr Alpha is over the panel limit (7/6).', { exact: true }).waitFor();
    assert.deepEqual(await status.locator('option').allTextContents(), ['All assignments', 'Pending', 'Ready', 'Published']);
    await status.selectOption('Pending');
    assert.equal(await row('Published Ada').count(), 0);
    assert.equal(await row('Unassigned Ben').locator('td:last-child').innerText(), 'Pending');
    assert.equal(await row('Ready Chen').locator('td:last-child').innerText(), 'Pending');
    await openStudent('Ready Chen');
    assert(await page.getByRole('checkbox', { name: 'Select Ready Chen', exact: true }).isDisabled());
    assert.equal(await editor.locator('.panel-inline-issues').count(), 0);
    await save();
    await saved();
    assert.equal(await row('Ready Chen').count(), 0);
    await status.selectOption('Ready');
    assert.equal(await row('Ready Chen').locator('td:last-child').innerText(), 'Ready');

    // The scrollable list keeps whole-cohort search, drafts and publication selection working.
    fixture = initialFixture();
    const [, unassigned, ready] = fixture.assignments;
    for (let number = 4; number <= 400; number++) {
      const isReady = number <= 12 || number === 400;
      fixture.assignments.push({
        ...(isReady ? ready : unassigned),
        id: isReady ? 500 + number : null,
        project_allocation_id: 100 + number,
        student_user_id: 200 + number,
        student_name: `Student ${number}`,
        matric_number: `WIA${String(number).padStart(4, '0')}`,
        project_title: `Panel workflow project ${number}`,
      });
    }
    fixture.lecturers.forEach(lecturer => { lecturer.max_panel_load = 25; });
    updateWorkload(fixture);
    await page.setViewportSize({ width: 1176, height: 1031 });
    await open();
    await status.selectOption('All assignments');
    await row('Student 400').waitFor();
    const tableRows = page.locator('.panel-assignment-table tbody tr');
    const list = page.getByRole('region', { name: 'Assignment list' });
    const selectMatching = page.getByRole('checkbox', { name: 'Select all matching ready assignments' });
    const search = page.getByRole('searchbox', { name: 'Search assignments' });
    const assertListFits = async () => {
      const bounds = await list.evaluate(node => ({ width: node.clientWidth, scrollWidth: node.scrollWidth, height: node.clientHeight, scrollHeight: node.scrollHeight }));
      assert(bounds.scrollWidth <= bounds.width + 1, `All columns must fit: ${JSON.stringify(bounds)}`);
      assert(bounds.scrollHeight > bounds.height, 'Long lists must scroll vertically');
    };

    assert.equal(await tableRows.count(), 400);
    assert.equal(await page.getByRole('navigation', { name: 'Assignment pages' }).count(), 0);
    await assertListFits();
    await list.focus();
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('.panel-assignment-table-shell').scrollTop > 0);
    const headingOffset = await list.evaluate(node => node.querySelector('th').getBoundingClientRect().top - node.getBoundingClientRect().top);
    assert(Math.abs(headingOffset) <= 2, 'The table header stays visible as the list scrolls');

    await selectMatching.check();
    await publishPreview();
    await page.getByRole('dialog', { name: 'Publish 11 assignments?', exact: true }).waitFor();
    assert.equal(await dialog().locator('article').count(), 0);
    await dialog().getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Clear selection' }).click();

    await search.fill('WIA0400');
    assert.equal(await tableRows.count(), 1);
    assert.match(await tableRows.first().innerText(), /Student 400/);
    await search.clear();
    assert.equal(await list.evaluate(node => node.scrollTop), 0);
    await status.selectOption('Ready');
    assert.equal(await tableRows.count(), 11);
    await selectAssignment('Student 400');
    await publishPreview();
    await dialog().getByRole('button', { name: 'Publish', exact: true }).click();
    await confirmed();
    assert.deepEqual(lastWrite('/publish').payload.assignment_ids, [900]);
    assert.equal(await tableRows.count(), 10);

    await status.selectOption('All assignments');
    await openStudent('Student 399');
    assert(await list.evaluate(node => node.scrollTop > 0));
    await panel(1).selectOption('2');
    await search.fill('Ready Chen');
    assert.equal(await editor.getAttribute('aria-label'), 'Edit panels for Ready Chen');
    await search.clear();
    assert.equal(await editor.getAttribute('aria-label'), 'Edit panels for Student 399');
    assert.equal(await panel(1).inputValue(), '');
    assert(await editor.getByRole('button', { name: 'Save changes', exact: true }).isDisabled());

    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow();
    await assertListFits();
    await openStudent('Student 399');
    assert.match(await row('Student 399').innerText(), /Choose or generate panels/);
    assert.deepEqual(errors, []);
    console.log('PASS: mocked panel workflow browser checks.');
    console.log(`Screenshots: ${output}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
