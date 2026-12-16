// Coordinator review UI checks; all APIs and review decisions are mocked.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const port = Number(process.env.COORDINATOR_REVIEW_CHECK_PORT || 5193);
const base = `http://127.0.0.1:${port}`;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-coordinator-review-'));
const match = (id, score) => ({ key: `lecturer:${id}`, title: `Published research project ${id}`, source: 'lecturer', score, lecturer_name: 'Dr Reference' });
const topic = (id, department) => ({
  key: `lecturer:${id}`, id, status: 'pending', department, staff_id: `STAFF00${id}`, lecturer_user_id: id,
  lecturer_name: `Dr Lecturer ${id}`, title: `Academic Project Allocation and Automated Matching System ${id}`,
  description: 'A specific academic allocation workflow.', expected_outcome: 'An evaluated prototype.',
  submitted_at: `2026-09-${id === 1 ? '10' : '12'}T09:00:00`, content_hash: `hash-${id}`, review_token: `token-${id}`,
  matches: [match(10, .93), match(11, .784), match(12, .61)],
});
const approved = (id, department) => ({ ...topic(id, department), title: `Approved lecturer project ${id}`, status: 'approved', approved_at: '2026-09-29T17:47:00' });
let fixture = {
  topics: [topic(1, 'Department of Software Engineering'), topic(2, 'Software Engineering'), topic(3, 'Artificial Intelligence')],
  approved_topics: [approved(20, 'Software Engineering'), approved(21, 'Artificial Intelligence')],
  threshold: .5, screening_available: true, screening_error: null,
};
const decided = new Map();
function savedDetails(id) {
  const record = [...fixture.topics, ...fixture.approved_topics].find(item => item.id === id)
    || decided.get(id)
    || ([10, 11, 12].includes(id) ? { ...approved(id, 'Software Engineering'), title: `Published research project ${id}` } : null);
  return record && {
    ...record, quota: 3, allocated_count: 1, potential_collaborator: id === 10 ? 'Reference Research Centre' : 'UM Digital Library',
    required_skills: 'Python, SQL', preferred_skills: 'React; Data Analysis',
    prerequisite_courses: 'Database, Software Engineering', tools: 'MySQL\nFastAPI',
    ...(id === 80 ? { description: 'A detailed project scope covering the complete workflow and its validation. '.repeat(60), expected_outcome: 'A working prototype with documented evaluation results. '.repeat(30) } : {}),
    ...(id === 2 ? { potential_collaborator: null, required_skills: null, preferred_skills: null, prerequisite_courses: null, tools: null, description: null, expected_outcome: null } : {}),
  };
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
    const errors = [], writes = [], deleteRequests = [];
    let lecturerTitleIds = [1];
    let stale = false, failLoad = false, failDetails = false, reviewReads = 0, detailsReads = 0;
    let releaseDecision;
    async function authenticatedPage(role) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      const user = { id: 7, role, first_name: 'Test', last_name: role, email: 'test@example.com' };
      await page.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'review-ui-test-token');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
      }, user);
      await page.route('**/api/**', async route => {
        const request = route.request(), endpoint = new URL(request.url()).pathname;
        const send = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
        assert.equal(request.headers().authorization, 'Bearer review-ui-test-token');
        if (endpoint === '/api/auth/me') return send(user);
        if (endpoint.includes('/messages/')) return send({ unread_count: 0 });
        if (endpoint === '/api/topic-review/coordinator') {
          reviewReads++;
          return failLoad ? send({ detail: 'Review service unavailable.' }, 503) : send(fixture);
        }
        if (endpoint.includes('/topic-review/coordinator/proposals/') && request.method() === 'GET') {
          detailsReads++;
          const details = savedDetails(Number(endpoint.split('/').at(-1)));
          return failDetails ? send({ detail: 'Project details service unavailable.' }, 503)
            : details ? send(details) : send({ detail: 'Submitted FYP title not found.' }, 404);
        }
        if (endpoint.includes('/topic-review/coordinator/proposals/') && request.method() === 'DELETE') {
          const id = Number(endpoint.split('/').at(-1));
          deleteRequests.push(id);
          if (id === 21) return send({ detail: 'Resolve the confirmed student assignments before deleting this title.' }, 409);
          const selected = fixture.approved_topics.find(topic => topic.id === id);
          assert(selected);
          fixture.approved_topics = fixture.approved_topics.filter(topic => topic.id !== id);
          decided.set(id, { ...selected, status: 'rejected' });
          return send({ message: "Title returned to the lecturer's Draft section as Rejected." });
        }
        if (endpoint.includes('/topic-review/published/')) return send({ title: 'Published research project 10', lecturer_name: 'Dr Reference', description: 'Published project scope.', expected_outcome: 'A working project.' });
        if (endpoint.includes('/topic-review/coordinator/proposals/') && request.method() === 'POST') {
          const payload = request.postDataJSON();
          writes.push(payload);
          const key = decodeURIComponent(endpoint.split('/').at(-1));
          if (releaseDecision) await new Promise(resolve => { releaseDecision = resolve; });
          if (stale) {
            stale = false;
            fixture.topics.find(topic => topic.key === key).review_token = 'fresh-token';
            return send({ detail: 'Approved projects changed. Review the latest matches.' }, 409);
          }
          const selected = fixture.topics.find(topic => topic.key === key);
          fixture.topics = fixture.topics.filter(topic => topic.key !== key);
          assert(['approved', 'rejected'].includes(payload.decision), 'Only approval and rejection are supported.');
          const resolved = { ...selected, status: payload.decision, approved_at: '2026-09-30T18:00:00' };
          decided.set(selected.id, resolved);
          if (payload.decision === 'approved') fixture.approved_topics.unshift(resolved);
          return send({ decision: payload.decision });
        }
        if (role === 'lecturer' && endpoint.endsWith('/applications/lecturer/own-proposals/quota')) return send({ proposal_quota: 2 });
        if (role === 'lecturer' && endpoint.endsWith('/applications/lecturer/own-proposals')) return send([{
          id: 8, student_id: 20, title: topic(1, 'Software Engineering').title,
          description: 'A specific allocation workflow.', outcome: 'A prototype.', student_name: 'Student B',
          matric_number: 'WIA001', status: 'Submitted', submitted_at: '2026-09-10T09:00:00',
          application_round: 1,
          review_policy: { activity_id: 'lecturer_proposal_review', application_round: 1,
            status: 'Open', can_submit: true, reason: 'Lecturer decisions are open.',
            opens_at: '2020-01-01T00:00:00Z', closes_at: '2099-01-01T00:00:00Z' },
          similarity_review: { screening_available: true, review_token: 'student-token', matches: topic(1, '').matches },
        }]);
        if (role === 'lecturer' && endpoint.endsWith('/fyp-titles/lecturer/mine')) return send(lecturerTitleIds.map(savedDetails));
        if (request.method() !== 'GET') throw Error(`Unexpected write: ${request.method()} ${endpoint}`);
        return send([]);
      });
      return page;
    }
    const page = await authenticatedPage('coordinator');
    const pending = page.getByRole('region', { name: 'Pending', exact: true });
    const approvedList = page.getByRole('region', { name: 'Approved', exact: true });
    const departments = page.getByRole('group', { name: 'Lecturer departments' });
    const approveDialog = page.getByRole('dialog', { name: 'Are you sure you want to approve this FYP title?', exact: true });
    async function checkConfirmation(dialog, action) {
      await dialog.waitFor();
      assert.equal(await dialog.locator('h1, h2, h3, input, textarea').count(), 0, 'Confirmations have no separate heading or reason entry.');
      assert.deepEqual(await dialog.getByRole('button').allTextContents(), ['Cancel', action]);
      const question = await dialog.getByText(`Are you sure you want to ${action.toLowerCase()} this FYP title?`, { exact: true }).boundingBox();
      const project = await dialog.locator('.applicant-decision-project').boundingBox();
      assert(question.y + question.height <= project.y, 'The confirmation sentence must appear above the project title box.');
      const bounds = await dialog.boundingBox(), viewport = page.viewportSize();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, 'The popup must fit the viewport.');
    }
    const openList = async () => page.goto(`${base}/coordinator/title-review`, { waitUntil: 'networkidle' });
    if (process.argv.includes('--approved-title-deletion')) {
      await checkApprovedTitleDeletion();
      assert.deepEqual(errors, []);
      console.log('PASS: Approved title deletion and both rejected draft paths in the browser.');
      return;
    }
    await openList();
    assert.equal(await page.getByRole('button', { name: 'Request revision', exact: true }).count(), 0);
    assert.equal(await page.getByRole('textbox', { name: 'Search title or lecturer' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Refresh proposals', exact: true }).count(), 0);
    assert.equal(await departments.getByRole('button').count(), 5);
    assert.deepEqual(await pending.locator('tbody tr').evaluateAll(rows => rows.map(row => row.dataset.topicKey)), ['lecturer:1', 'lecturer:2']);
    assert.deepEqual(await approvedList.locator('tbody tr').evaluateAll(rows => rows.map(row => row.dataset.approvedTopicKey)), ['lecturer:20']);
    assert.equal(await pending.locator('.similarity-matches').count(), 0, 'Pending rows use compact summaries.');
    assert.equal(await pending.getByText('Lecturer proposed topics (3)', { exact: true }).count(), 2);
    for (const list of [pending, approvedList]) {
      const title = list.locator('.proposal-title-normal-link').first();
      assert.equal(await title.evaluate(element => getComputedStyle(element).textDecorationLine), 'none');
      await title.hover();
      assert.equal(await title.evaluate(element => getComputedStyle(element).textDecorationLine), 'underline', 'Title links should show an underline on hover.');
    }
    const hero = await page.locator('.project-browser-hero').boundingBox(), tabs = await departments.boundingBox();
    assert(Math.abs(tabs.y - (hero.y + hero.height - 56)) <= 1, 'Department card must occupy the old toolbar location.');
    assert((await approvedList.boundingBox()).y > (await pending.boundingBox()).y);
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });

    const rowStyles = async (target, selector) => target.locator(selector).first().evaluate(element => {
      const s = getComputedStyle(element);
      return Object.fromEntries(['fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderRadius', 'borderTopColor', 'paddingTop', 'paddingLeft', 'width', 'height'].map(property => [property, s[property]]));
    });
    const lecturer = await authenticatedPage('lecturer');
    await lecturer.goto(`${base}/lecturer/student-titles`, { waitUntil: 'networkidle' });
    for (const selector of ['.applicant-decision-btn.approve', '.applicant-decision-btn.reject', '.row-arrow-btn', '.proposal-similarity-trigger']) {
      const c = await rowStyles(pending, selector), l = await rowStyles(lecturer.locator('.own-proposal-inbox-card'), selector);
      // Button and link share the same summary style; the containing table determines its width.
      if (selector === '.proposal-similarity-trigger') { delete c.width; delete l.width; }
      assert.deepEqual(c, l, `Coordinator ${selector} should match the lecturer submission list.`);
    }
    const student = await authenticatedPage('student');
    await student.goto(`${base}/student/projects`, { waitUntil: 'networkidle' });
    for (const selector of ['.project-category-item.active', '.project-category-symbol']) {
      assert.deepEqual(await rowStyles(departments, selector), await rowStyles(student.locator('.project-category-card'), selector), 'Department tabs should match the student project tabs.');
    }
    await student.context().close();

    await departments.getByRole('button', { name: 'Artificial Intelligence', exact: true }).click();
    assert.deepEqual(await pending.locator('tbody tr').evaluateAll(rows => rows.map(row => row.dataset.topicKey)), ['lecturer:3']);
    assert.deepEqual(await approvedList.locator('tbody tr').evaluateAll(rows => rows.map(row => row.dataset.approvedTopicKey)), ['lecturer:21']);
    await departments.getByRole('button', { name: 'Multimedia', exact: true }).click();
    await pending.getByText('No pending FYP titles', { exact: true }).waitFor();
    await approvedList.getByText('No approved FYP titles', { exact: true }).waitFor();
    await departments.getByRole('button', { name: 'Software Engineering', exact: true }).click();
    await pending.locator('[data-topic-key="lecturer:2"] .proposal-title-normal-link').click();
    await page.getByRole('heading', { name: 'Pending FYP Title', exact: true }).waitFor();
    assert.equal(await page.locator('.submitted-title-details').getByText('—', { exact: true }).count(), 7, 'Missing optional submission values should remain empty, with no sample content.');
    await page.getByRole('alert').filter({ hasText: 'The project details changed.' }).waitFor();
    assert(await page.getByRole('button', { name: 'Approve proposal', exact: true }).isDisabled(), 'A review snapshot must not approve different scope from the displayed project details.');
    assert(await page.getByRole('button', { name: 'Reject proposal', exact: true }).isDisabled());
    await page.getByRole('link', { name: 'Back to title review', exact: true }).click();
    await pending.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1100 });
    await pending.locator('.proposal-similarity-trigger').first().click();
    await page.getByRole('heading', { name: 'Topic Similarity Review', exact: true }).waitFor();
    await lecturer.goto(`${base}/lecturer/student-titles/8/matches/lecturer?from=list`, { waitUntil: 'networkidle' });
    for (const selector of ['.page-header h1', '.proposal-page-back', '.proposal-similarity-context-card h2', '.proposal-comparison-title', '.proposal-match-categories [aria-current="page"]', '.proposal-match-table th', '.proposal-match-table td', '.proposal-match-title', '.proposal-match-score']) {
      assert.deepEqual(await rowStyles(page, selector), await rowStyles(lecturer, selector), `Coordinator review ${selector} should match the lecturer similarity page.`);
    }
    for (const selector of ['.proposal-similarity-context-card', '.proposal-match-list-card', '.proposal-page-back']) {
      assert.deepEqual(await page.locator(selector).boundingBox(), await lecturer.locator(selector).boundingBox(), `Coordinator ${selector} should occupy the same position as the lecturer page.`);
    }
    assert.deepEqual(await page.locator('.proposal-match-score').allTextContents(), ['93.0%', '78.4%', '61.0%']);
    assert.deepEqual(await page.locator('.proposal-match-table th').allTextContents(), ['Title', 'Supervisor', 'Similarity (%)']);
    assert.equal(await page.getByRole('heading', { name: 'Proposal details', exact: true }).count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Review decision', exact: true }).count(), 0);
    assert.equal(await page.locator('.proposal-similarity-page-grid .card').count(), 2, 'The similarity page should contain only submitted title and matches cards.');
    await page.screenshot({ path: path.join(output, 'review-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Students proposed topics 0', exact: true }).click();
    await page.getByText('No similar titles found.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lecturer proposed topics 3', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await lecturer.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(await page.locator('.proposal-page-back').boundingBox(), await lecturer.locator('.proposal-page-back').boundingBox());
    await page.screenshot({ path: path.join(output, 'review-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.locator('.proposal-comparison-title').click();
    await page.getByRole('heading', { name: 'Pending FYP Title', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/coordinator/title-review/titles/1');
    await page.getByText('UM Digital Library', { exact: true }).waitFor();
    await lecturer.setViewportSize({ width: 1440, height: 1100 });
    await lecturer.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
    await lecturer.getByRole('button', { name: topic(1, '').title, exact: true }).click();
    assert.equal(await page.locator('.submitted-title-details').innerHTML(), await lecturer.locator('.submitted-title-details').innerHTML(), 'Coordinator details must show the same saved fields and layout as lecturer details.');
    for (const selector of ['.page-header h1', '.submitted-title-panel', '.submitted-title-panel h2', '.submitted-title-tags.required span', '.submitted-title-tags.preferred span', '.submitted-title-count']) {
      const coordinatorStyle = await rowStyles(page, selector), lecturerStyle = await rowStyles(lecturer, selector);
      if (selector === '.page-header h1') { delete coordinatorStyle.width; delete lecturerStyle.width; }
      assert.deepEqual(coordinatorStyle, lecturerStyle, `Coordinator details ${selector} should match lecturer details.`);
    }
    const coordinatorBounds = await page.locator('.submitted-title-details').boundingBox(), lecturerBounds = await lecturer.locator('.submitted-title-details').boundingBox();
    for (const dimension of ['x', 'y', 'width', 'height']) assert(Math.abs(coordinatorBounds[dimension] - lecturerBounds[dimension]) <= 1, `Project detail ${dimension} should match the lecturer page.`);
    assert.equal(await page.locator('input, textarea, select').count(), 0, 'Project details are read only.');
    assert.equal(writes.length, 0, 'Viewing details must not approve or edit a proposal.');
    const similarityCard = page.locator('.coordinator-title-similarity-card');
    assert.equal(await similarityCard.getByRole('button', { name: 'Request revision', exact: true }).count(), 0);
    await similarityCard.locator('.proposal-similarity-trigger').waitFor();
    assert((await similarityCard.boundingBox()).y >= (await page.locator('.lecturer-create-form-card').boundingBox()).y + (await page.locator('.lecturer-create-form-card').boundingBox()).height, 'The compact similarity card belongs below project details.');
    await lecturer.goto(`${base}/lecturer/student-titles/8`, { waitUntil: 'networkidle' });
    for (const selector of ['h2', '.applicant-decision-btn.approve', '.applicant-decision-btn.reject', '.proposal-similarity-trigger']) {
      const c = await rowStyles(similarityCard, selector), l = await rowStyles(lecturer.locator('.own-proposal-similarity-card'), selector);
      if (selector === 'h2' || selector === '.proposal-similarity-trigger') { delete c.width; delete l.width; }
      assert.deepEqual(c, l, `Compact similarity card ${selector} must match the lecturer card.`);
    }
    await page.screenshot({ path: path.join(output, 'project-details-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const summaryGrid = await page.locator('.submitted-title-summary-grid').evaluate(element => getComputedStyle(element).gridTemplateColumns);
    assert.equal(summaryGrid.trim().split(/\s+/).length, 1, 'Detail fields should stack on mobile.');
    await page.screenshot({ path: path.join(output, 'project-details-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1100 });
    const beforeReload = reviewReads;
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('UM Digital Library', { exact: true }).waitFor();
    assert.equal(reviewReads, beforeReload + 1, 'Pending title details need a current similarity snapshot for their review card.');
    await similarityCard.locator('.proposal-similarity-trigger').click();
    await page.getByRole('heading', { name: 'Topic Similarity Review', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to project details', exact: true }).click();
    await similarityCard.locator('.proposal-similarity-trigger').waitFor();
    await page.getByRole('link', { name: 'Back to similarity review', exact: true }).click();
    await page.getByRole('heading', { name: 'Topic Similarity Review', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Lecturer proposed topics 3', exact: true }).getAttribute('aria-current'), 'page');
    await lecturer.context().close();
    await page.locator('.proposal-match-title').first().click();
    await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/coordinator/title-review/titles/10');
    await page.getByText('Reference Research Centre', { exact: true }).waitFor();
    assert.equal(await page.locator('.coordinator-title-similarity-card').count(), 0, 'Approved reference titles must have no review controls.');
    await page.getByRole('link', { name: 'Back to similarity review', exact: true }).click();
    await page.getByRole('button', { name: 'Back to title list', exact: true }).click();
    fixture.topics[0].matches.push({ ...match(13, .82), key: 'student:13', source: 'student' }, { ...match(14, .64), key: 'student:14', source: 'student' });
    await openList();
    await pending.locator('[data-topic-key="lecturer:1"] .proposal-similarity-trigger').filter({ hasText: 'Students proposed topics' }).click();
    await page.getByRole('button', { name: 'Students proposed topics 2', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Students proposed topics 2', exact: true }).getAttribute('aria-current'), 'page');
    assert.deepEqual(await page.locator('.proposal-match-score').allTextContents(), ['82.0%', '64.0%']);
    await page.locator('.proposal-match-title').first().click();
    await page.getByRole('dialog', { name: 'Published project details' }).waitFor();
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    await page.locator('.proposal-comparison-title').click();
    await page.getByText('UM Digital Library', { exact: true }).waitFor();
    await page.locator('.coordinator-title-similarity-card .proposal-similarity-trigger').filter({ hasText: 'Students proposed topics' }).click();
    await page.getByRole('button', { name: 'Students proposed topics 2', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to project details', exact: true }).click();
    await page.getByText('UM Digital Library', { exact: true }).waitFor();
    await page.goBack();
    await page.getByRole('button', { name: 'Students proposed topics 2', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Students proposed topics 2', exact: true }).getAttribute('aria-current'), 'page');
    await page.getByRole('button', { name: 'Back to title list', exact: true }).click();
    await pending.locator('[data-topic-key="lecturer:1"] .applicant-decision-btn.approve').click();
    await approveDialog.waitFor();
    await checkConfirmation(approveDialog, 'Approve');
    assert.equal(writes.length, 0, 'Opening approval confirmation must not save a decision.');
    assert.equal(await approveDialog.locator('input, textarea').count(), 0, 'Confirmation should require no reason field.');
    await page.screenshot({ path: path.join(output, 'approve-confirmation-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkConfirmation(approveDialog, 'Approve');
    await page.screenshot({ path: path.join(output, 'approve-confirmation-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 1100 });
    await approveDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, 0, 'Cancel must not save a decision.');
    await pending.locator('[data-topic-key="lecturer:1"] .applicant-decision-btn.approve').click();
    releaseDecision = true;
    await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await approveDialog.getByRole('button', { name: 'Saving…', exact: true }).waitFor();
    assert(await approveDialog.getByRole('button', { name: 'Saving…', exact: true }).isDisabled());
    assert(await approveDialog.getByRole('button', { name: 'Cancel', exact: true }).isDisabled());
    await page.keyboard.press('Escape');
    assert(await approveDialog.isVisible(), 'A pending decision must not close or be submitted twice.');
    assert.equal(writes.length, 1);
    releaseDecision();
    releaseDecision = null;
    await page.getByText('Topic approved and published.', { exact: true }).waitFor();
    assert.equal(writes[0].review_token, 'token-1'); assert.equal(writes[0].content_hash, 'hash-1');
    assert.equal(await pending.locator('tbody tr').count(), 1);
    assert.equal(await approvedList.locator('tbody tr').count(), 2);
    const approvedRow = approvedList.locator('[data-approved-topic-key="lecturer:1"]');
    const titleDestination = await approvedRow.locator('.proposal-title-normal-link').getAttribute('href');
    await approvedRow.locator('.row-arrow-btn').click();
    await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, titleDestination, 'The Approved arrow must open the same project details as the title link.');
    await page.getByText('UM Digital Library', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Approve & publish', exact: true }).count(), 0);
    await page.getByRole('link', { name: 'Back to title review', exact: true }).click();
    stale = true;
    await pending.locator('.applicant-decision-btn.approve').click();
    await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Approved projects changed.' }).waitFor();
    await approveDialog.waitFor({ state: 'hidden' });
    assert.equal(writes.length, 2, 'Stale approvals must not be silently retried.');
    await pending.locator('.applicant-decision-btn.approve').click();
    await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByText('Topic approved and published.', { exact: true }).waitFor();
    assert.equal(writes[2].review_token, 'fresh-token');
    assert.equal(await approvedList.locator('tbody tr').count(), 3);
    await approvedList.locator('[data-approved-topic-key="lecturer:1"] .proposal-title-normal-link').click();
    await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to title review', exact: true }).click();
    await approvedList.waitFor();

    const direct = await authenticatedPage('coordinator');
    await direct.goto(`${base}/coordinator/title-review/titles/999999`, { waitUntil: 'networkidle' });
    await direct.getByRole('alert').filter({ hasText: 'Submitted FYP title not found.' }).waitFor();
    failDetails = true;
    await direct.goto(`${base}/coordinator/title-review/titles/20`, { waitUntil: 'networkidle' });
    await direct.getByRole('alert').filter({ hasText: 'Project details service unavailable.' }).waitFor();
    failDetails = false;
    await direct.getByRole('button', { name: 'Try again', exact: true }).click();
    await direct.getByText('UM Digital Library', { exact: true }).waitFor();
    const readsBeforeDirectBack = reviewReads;
    await direct.getByRole('link', { name: 'Back to title review', exact: true }).click();
    await direct.getByRole('region', { name: 'Pending', exact: true }).waitFor();
    assert(reviewReads > readsBeforeDirectBack, 'A directly opened details page must return to the title list.');
    await direct.context().close();

    fixture = { ...fixture, topics: [{ ...topic(4, 'Software Engineering'), review_token: null }], screening_available: false, screening_error: 'Model offline' };
    await openList();
    assert(await pending.locator('.applicant-decision-btn.approve').isDisabled());
    assert.equal(await approvedList.locator('tbody tr').count(), 3);
    const listUrlBeforeReject = page.url(), detailsBeforeReject = detailsReads;
    await pending.locator('.applicant-decision-btn.reject').click();
    const decisionDialog = page.getByRole('dialog', { name: 'Are you sure you want to reject this FYP title?', exact: true });
    await decisionDialog.waitFor();
    await checkConfirmation(decisionDialog, 'Reject');
    assert.equal(page.url(), listUrlBeforeReject, 'Opening Reject must stay on the title list.');
    assert.equal(detailsReads, detailsBeforeReject, 'Opening Reject must not load a project details page.');
    assert.equal(await page.locator('.coordinator-title-details-page').count(), 0);
    assert(await pending.locator('.applicant-decision-btn.approve').isDisabled());
    assert.equal(await pending.locator('tbody tr').count(), 1, 'The title list remains behind the popup.');
    assert.equal(await decisionDialog.locator('input, textarea').count(), 0);
    await page.screenshot({ path: path.join(output, 'reject-confirmation-desktop.png') });
    const writesBeforeReject = writes.length;
    await decisionDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, writesBeforeReject);
    assert.equal(page.url(), listUrlBeforeReject, 'Cancel must keep the title list open.');
    await pending.locator('.applicant-decision-btn.reject').click();
    await decisionDialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.getByText('Proposal decision saved.', { exact: true }).waitFor();
    assert.equal(writes.at(-1).decision, 'rejected');
    assert.equal(writes.at(-1).reason, 'Rejected by FYP coordinator.');
    assert.equal(writes.at(-1).content_hash, 'hash-4');
    assert.equal(writes.at(-1).review_token, null, 'Rejection remains available without similarity screening.');
    await pending.getByText('No pending FYP titles', { exact: true }).waitFor();
    assert.equal(page.url(), listUrlBeforeReject, 'Confirming Reject must stay on the title list.');
    assert.equal(await departments.getByRole('button', { name: 'Software Engineering', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await approvedList.locator('tbody tr').count(), 3, 'Rejection must not add an approved title.');
    assert.equal(await decisionDialog.count(), 0);
    fixture = { ...fixture, topics: [{ ...topic(5, null), matches: [] }], screening_available: true };
    await openList();
    await departments.getByRole('button', { name: 'Department not set', exact: true }).click();
    assert.equal(await pending.locator('[data-topic-key="lecturer:5"]').count(), 1);
    await pending.locator('.row-arrow-btn').click();
    await page.getByText('No similar titles found.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Review decision', exact: true }).count(), 0);
    await page.locator('.proposal-comparison-title').click();
    await page.getByText('No similar topics found.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Request revision', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Reject proposal', exact: true }).click();
    const writesBeforeMobileReject = writes.length;
    await page.setViewportSize({ width: 390, height: 844 });
    await checkConfirmation(decisionDialog, 'Reject');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(output, 'reject-confirmation-mobile.png') });
    await decisionDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, writesBeforeMobileReject);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.getByRole('button', { name: 'Reject proposal', exact: true }).click();
    await decisionDialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.getByText('Proposal decision saved.', { exact: true }).waitFor();
    assert.equal(writes.at(-1).decision, 'rejected');
    assert.equal(writes.at(-1).reason, 'Rejected by FYP coordinator.');
    await page.getByRole('heading', { name: 'Rejected FYP Title', exact: true }).waitFor();

    fixture = { ...fixture, topics: [topic(6, 'Software Engineering')], screening_available: true, screening_error: null };
    await openList();
    await pending.locator('.proposal-title-normal-link').click();
    await page.getByRole('button', { name: 'Approve proposal', exact: true }).waitFor();
    await page.locator('.coordinator-title-similarity-card .proposal-similarity-trigger').waitFor();
    await page.getByRole('button', { name: 'Reject proposal', exact: true }).click();
    await decisionDialog.waitFor();
    await page.keyboard.press('Escape');
    await decisionDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    assert(await page.getByRole('button', { name: 'Reject proposal', exact: true }).evaluate(element => document.activeElement === element));
    stale = true;
    const writesBeforeDetailApprove = writes.length;
    await page.getByRole('button', { name: 'Approve proposal', exact: true }).click();
    await approveDialog.waitFor();
    assert.equal(writes.length, writesBeforeDetailApprove);
    await approveDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, writesBeforeDetailApprove);
    await page.getByRole('button', { name: 'Approve proposal', exact: true }).click();
    await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Approved projects changed.' }).waitFor();
    assert.equal(writes.length, writesBeforeDetailApprove + 1, 'Details approval must not silently retry stale data.');
    await page.getByRole('button', { name: 'Approve proposal', exact: true }).click();
    await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).waitFor();
    assert.equal(writes.at(-1).review_token, 'fresh-token');
    assert.equal(await page.locator('.coordinator-title-similarity-card').count(), 0);
    await page.getByRole('link', { name: 'Back to title review', exact: true }).click();
    await approvedList.locator('[data-approved-topic-key="lecturer:6"]').waitFor();
    failLoad = true;
    await openList();
    await page.getByRole('alert').filter({ hasText: 'Review service unavailable.' }).waitFor();
    failLoad = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Review service unavailable.' }).waitFor({ state: 'hidden' });

    const pendingTopics = Array.from({ length: 31 }, (_, index) => topic(index + 10, 'Software Engineering'));
    pendingTopics.at(-1).matches = [
      ...Array.from({ length: 30 }, (_, index) => match(index + 50, .95 - index * .01)),
      { ...match(90, .82), key: 'student:90', source: 'student' },
      { ...match(91, .64), key: 'student:91', source: 'student' },
    ];
    pendingTopics.at(-1).description = 'A complete project scope with implementation and validation requirements. '.repeat(60);
    pendingTopics.at(-1).expected_outcome = 'A documented and evaluated working prototype. '.repeat(30);
    fixture = { ...fixture, topics: pendingTopics,
      approved_topics: Array.from({ length: 31 }, (_, index) => approved(index + 50, 'Software Engineering')) };
    for (const viewport of [{ width: 1440, height: 1100 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await openList();
      const rejectTrigger = pending.locator('[data-topic-key="lecturer:40"] .applicant-decision-btn.reject');
      await rejectTrigger.scrollIntoViewIfNeeded();
      const beforeReject = { url: page.url(), scroll: await page.evaluate(() => window.scrollY), reads: detailsReads, writes: writes.length };
      assert(beforeReject.scroll > 300, 'Reproduce rejection from a scrolled title list.');
      for (const close of ['cancel', 'escape']) {
        await rejectTrigger.click();
        await checkConfirmation(decisionDialog, 'Reject');
        assert.equal(page.url(), beforeReject.url);
        assert.equal(detailsReads, beforeReject.reads);
        assert.equal(await pending.locator('tbody tr').count(), 31);
        assert.equal(await page.locator('.coordinator-title-details-page').count(), 0);
        assert.equal(await page.evaluate(() => window.scrollY), beforeReject.scroll, 'Opening Reject must preserve list scroll position.');
        if (close === 'cancel') await decisionDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        else await page.keyboard.press('Escape');
        await decisionDialog.waitFor({ state: 'hidden' });
        assert.equal(page.url(), beforeReject.url);
        assert.equal(writes.length, beforeReject.writes);
        assert.equal(await page.evaluate(() => window.scrollY), beforeReject.scroll, 'Closing Reject must preserve list scroll position.');
        assert(await rejectTrigger.evaluate(element => document.activeElement === element), 'Focus returns to the list Reject button.');
      }
      for (const selector of ['.row-arrow-btn', '.proposal-title-normal-link']) {
        await openList();
        const trigger = approvedList.locator(`[data-approved-topic-key="lecturer:80"] ${selector}`);
        await trigger.scrollIntoViewIfNeeded();
        assert(await page.evaluate(() => window.scrollY > 300), 'Reproduce navigation from well down the Approved table.');
        await trigger.click();
        await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).waitFor();
        await page.getByText('UM Digital Library', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.scrollY), 0, 'Title and arrow navigation must open project details at the top.');
        const heading = await page.getByRole('heading', { name: 'Approved FYP Title', exact: true }).boundingBox();
        assert(heading.y > 0 && heading.y < viewport.height, 'The page heading should be visible immediately.');
      }
      for (const action of ['arrow', 'lecturer', 'student', 'title']) {
        await openList();
        const row = pending.locator('[data-topic-key="lecturer:40"]');
        const trigger = action === 'arrow' ? row.locator('.row-arrow-btn')
          : action === 'title' ? row.locator('.proposal-title-normal-link')
          : row.locator('.proposal-similarity-trigger').filter({ hasText: action === 'student' ? 'Students proposed topics' : 'Lecturer proposed topics' });
        await trigger.scrollIntoViewIfNeeded();
        assert(await page.evaluate(() => window.scrollY > 300), 'Reproduce navigation from well down the Pending table.');
        await trigger.click();
        const heading = page.getByRole('heading', { name: action === 'title' ? 'Pending FYP Title' : 'Topic Similarity Review', exact: true });
        await heading.waitFor();
        if (action === 'title') await page.getByText('UM Digital Library', { exact: true }).waitFor();
        else await page.locator('.proposal-match-table').waitFor();
        assert.equal(await page.evaluate(() => window.scrollY), 0, `Pending ${action} navigation must open from the top.`);
        if (action !== 'title') assert.equal(await page.getByRole('button', { name: action === 'student' ? 'Students proposed topics 2' : 'Lecturer proposed topics 30', exact: true }).getAttribute('aria-current'), 'page');
        const bounds = await heading.boundingBox();
        assert(bounds.y > 0 && bounds.y < viewport.height, 'The Pending destination heading should be visible immediately.');
        if (action === 'title') await page.getByRole('link', { name: 'Back to title review', exact: true }).click();
        else await page.getByRole('button', { name: 'Back to title list', exact: true }).click();
        await pending.waitFor();
      }
    }
    async function checkApprovedTitleDeletion() {
      fixture = { ...fixture, topics: [topic(22, 'Software Engineering')],
        approved_topics: [approved(20, 'Software Engineering'), approved(21, 'Software Engineering')] };
      await page.setViewportSize({ width: 390, height: 844 });
      await openList();
      const deleteDialog = page.getByRole('alertdialog', { name: 'Delete this approved title and return it to the lecturer’s Draft section as Rejected?' });
      const deleteButton = id => approvedList.getByRole('button', { name: `Delete approved title Approved lecturer project ${id}`, exact: true });
      await deleteButton(20).click();
      await deleteDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.deepEqual(deleteRequests, []);
      await deleteButton(21).click();
      await deleteDialog.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Resolve the confirmed student assignments' }).waitFor();
      await deleteButton(21).waitFor();
      await deleteButton(20).click();
      await deleteDialog.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Draft section as Rejected' }).waitFor();
      await deleteButton(20).waitFor({ state: 'hidden' });
      await deleteButton(21).waitFor();
      assert.deepEqual(deleteRequests, [21, 20]);

      await pending.getByRole('button', { name: 'Reject proposal from Dr Lecturer 22', exact: true }).click();
      const rejectDialog = page.getByRole('dialog', { name: 'Are you sure you want to reject this FYP title?', exact: true });
      await rejectDialog.getByRole('button', { name: 'Reject', exact: true }).click();
      await pending.getByText('No pending FYP titles', { exact: true }).waitFor();
      lecturerTitleIds = [20, 21, 22];
      const lecturerProjects = await authenticatedPage('lecturer');
      await lecturerProjects.goto(`${base}/lecturer/projects`, { waitUntil: 'networkidle' });
      const drafts = lecturerProjects.locator('.draft-project-list-card');
      for (const item of [decided.get(20), decided.get(22)]) {
        const row = drafts.getByRole('row').filter({ hasText: item.title });
        await row.getByText('Rejected', { exact: true }).waitFor();
        await row.getByRole('button', { name: `Edit draft ${item.title}` }).waitFor();
      }
      assert.equal(await lecturerProjects.locator('tr').filter({ hasText: decided.get(20).title }).count(), 1);
      await drafts.getByRole('button', { name: `Edit draft ${decided.get(20).title}` }).click();
      await lecturerProjects.getByRole('button', { name: 'Save Draft', exact: true }).waitFor();
    }
    await checkApprovedTitleDeletion();
    assert.deepEqual(errors, []);
    console.log('PASS: List rejection stays on the same page, preserves scroll and focus on cancel/Escape, confirms without opening details, and remains available without screening; approve/reject confirmations and desktop/mobile layout. All APIs mocked.');
    console.log(`Screenshots: ${output}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
