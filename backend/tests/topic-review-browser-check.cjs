const { chromium } = require('C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:5177';
const match = (key, title, score, source = 'lecturer') => ({ key, title, score, source, lecturer_name: 'Dr. Reference' });
const topic = (id, title) => ({ key: `lecturer:${id}`, id, title, description: 'Develop a recommendation assistant with defined user groups.', expected_outcome: 'An evaluated prototype.', lecturer_name: `Dr. Lecturer ${id}`, submitted_at: `2026-09-${id === 1 ? '10' : '12'}T09:00:00`, content_hash: `hash-${id}`, review_token: `token-${id}`, matches: [match('lecturer:10', 'Published FYP Recommendation System', .784)] });
let fixture = { topics: [topic(1, 'Academic Project Matching Assistant'), topic(2, 'Explainable Topic Recommendation Platform')], threshold: .5, screening_available: true, screening_error: null };

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5177', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Preview timeout')), 10000); server.stdout.on('data', d => { if (d.toString().includes(base)) { clearTimeout(timer); resolve(); } }); });
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-proxy-server'] });
    const errors = [], writes = [];
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => { sessionStorage.setItem('fypAuthToken', 'test-token'); sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 1, role: 'coordinator', first_name: 'FYP', last_name: 'Coordinator' })); });
    let stale = false;
    await page.route('**/api/**', route => {
      const req = route.request(); let body = [];
      if (req.url().includes('/topic-review/published/')) body = { title: 'Published FYP Recommendation System', description: 'Original published scope.', expected_outcome: 'A tested original prototype.', lecturer_name: 'Dr. Reference' };
      if (req.url().endsWith('/topic-review/coordinator')) body = fixture;
      if (req.method() === 'POST' && req.url().includes('/topic-review/coordinator/proposals/')) {
        writes.push(req.postDataJSON());
        if (stale) { stale = false; fixture.topics[0].review_token = 'fresh-token'; fixture.topics[0].matches.push(match('lecturer:12', 'Recently Published Project', .61)); return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'Approved projects changed. Refresh and review the latest matches.' }) }); }
        const removed = fixture.topics.shift();
        if (fixture.topics.length) { fixture.topics[0].review_token = 'after-publication'; fixture.topics[0].matches.unshift(match(removed.key, removed.title, .89)); }
        body = { message: 'Saved' };
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(base + '/coordinator/title-review', { waitUntil: 'networkidle' });
    await page.locator('[data-topic-key]').first().waitFor();
    assert.equal(await page.locator('tbody').count(), 1);
    assert.deepEqual(await page.locator('[data-topic-key]').evaluateAll(rs => rs.map(r => r.dataset.topicKey)), ['lecturer:1', 'lecturer:2']);
    assert.equal(await page.locator('[data-review-group]').count(), 0);
    assert.equal(await page.getByText('78.4%', { exact: true }).count(), 2);
    await page.screenshot({ path: 'tmp/topic-review-ordered-desktop.png', fullPage: true });
    const hero = await page.locator('.project-browser-hero').boundingBox(), bar = await page.locator('.topic-review-toolbar').boundingBox();
    assert.ok(Math.abs(bar.y - (hero.y + hero.height - 56)) <= 1, 'The first white panel should match the student page overlap.');
    await page.locator('.similarity-matches a').first().click(); await page.getByRole('dialog').waitFor();
    assert.ok((await page.getByRole('dialog').innerText()).includes('A tested original prototype.'));
    await page.screenshot({ path: 'tmp/topic-review-published-details.png', fullPage: true });
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'tmp/topic-review-ordered-mobile.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.locator('[data-topic-key="lecturer:1"]').getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByText('Topic approved and published.', { exact: true }).waitFor();
    assert.equal(writes[0].review_token, 'token-1'); assert.equal(writes[0].content_hash, 'hash-1');
    assert.equal(await page.locator('[data-topic-key]').count(), 1);
    await page.locator('.similarity-matches a').filter({ hasText: 'Academic Project Matching Assistant' }).waitFor();
    stale = true;
    await page.locator('[data-topic-key]').getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Approved projects changed' }).waitFor();
    assert.equal(writes.length, 2, 'Do not silently retry stale approvals');
    await page.locator('.similarity-matches a').filter({ hasText: 'Recently Published Project' }).waitFor();
    await page.locator('[data-topic-key]').getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByText('No proposals awaiting review.', { exact: true }).waitFor();
    assert.equal(writes[2].review_token, 'fresh-token');
    fixture = { ...fixture, topics: [topic(3, 'Reject unsuitable topic')], screening_available: false, screening_error: 'Model offline' };
    await page.getByRole('button', { name: 'Refresh proposals', exact: true }).click();
    await page.getByText('Similarity screening unavailable', { exact: true }).waitFor();
    assert.ok(await page.locator('[data-topic-key]').getByRole('button', { name: 'Approve', exact: true }).isDisabled());
    await page.getByRole('button', { name: 'Reject / review', exact: true }).click();
    await page.getByLabel('Rejection or revision reason').fill('Scope overlaps an existing project.');
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.getByText('Proposal decision saved.', { exact: true }).waitFor();
    assert.equal(writes.at(-1).decision, 'rejected');

    const lp = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    lp.on('pageerror', e => errors.push(e.message));
    await lp.addInitScript(() => { sessionStorage.setItem('fypAuthToken', 'test-token'); sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Test', last_name: 'Lecturer' })); });
    const own = { id: 8, student_id: 20, title: 'Student Topic Matching Assistant', description: 'A specific student recommendation scope.', outcome: 'An evaluated student prototype.', student_name: 'Student B', status: 'Submitted', submitted_at: '2026-09-12T09:00:00', similarity_review: { screening_available: true, threshold: .5, content_hash: 'student-hash', review_token: 'student-token', matches: [match('lecturer:10', 'Published Lecturer Topic', .72), match('student:9', 'Approved Student A Topic', .91, 'student')] } };
    let approved = false; const studentWrites = [];
    await lp.route('**/api/**', route => {
      const req = route.request(); let body = [];
      if (req.url().endsWith('/applications/lecturer/own-proposals')) body = [{ ...own, status: approved ? 'Approved' : 'Submitted' }];
      if (req.url().includes('/topic-review/published/')) body = { title: 'Approved Student A Topic', description: 'Different lecturer approved this scope.', expected_outcome: 'An existing confirmed project.', lecturer_name: 'Dr. Other Lecturer' };
      if (req.method() === 'PATCH') { studentWrites.push(req.postDataJSON()); approved = true; body = { ...own, status: 'Approved' }; }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await lp.goto(base + '/lecturer/student-titles', { waitUntil: 'networkidle' });
    await lp.getByRole('button', { name: own.title, exact: true }).waitFor();
    assert.equal(await lp.getByText('91.0%', { exact: true }).count(), 1);
    await lp.getByRole('button', { name: `View 1 approved student projects similar to ${own.title}`, exact: true }).click();
    await lp.getByRole('dialog').getByRole('button', { name: 'Approved Student A Topic', exact: true }).click();
    await lp.getByRole('dialog').getByText('Supervisor: Dr. Other Lecturer', { exact: true }).waitFor();
    assert.ok((await lp.getByRole('dialog').innerText()).includes('Dr. Other Lecturer'));
    await lp.getByRole('button', { name: 'Close similarity matches', exact: true }).click();
    await lp.screenshot({ path: 'tmp/topic-review-student-inbox.png', fullPage: true });
    await lp.getByRole('button', { name: own.title, exact: true }).click();
    await lp.screenshot({ path: 'tmp/topic-review-student-details.png', fullPage: true });
    assert.equal(await lp.getByText('AI Review Summary', { exact: true }).count(), 0);
    await lp.getByRole('button', { name: 'Approve proposal from Student B', exact: true }).click();
    await lp.getByText("This proposal is approved and confirmed as the student's project.", { exact: true }).waitFor();
    assert.equal(studentWrites[0].review_token, 'student-token'); assert.equal(studentWrites[0].content_hash, 'student-hash'); assert.equal(studentWrites[0].status, 'Approved');
    assert.equal(await lp.getByText('Awaiting coordinator', { exact: true }).count(), 0);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('Ordered table, links/percentages, refresh/stale approvals, offline rejection, mobile layout and direct student approval passed.');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
