// Isolated UI fixtures: every API call is intercepted; no real accounts/data change.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const port = Number(process.env.ROUND_CHECK_PORT || 5198);
const base = `http://127.0.0.1:${port}`;
const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
const policy = (activity, round = 2, open = true) => ({ activity_id: activity, application_round: round,
  can_submit: open, status: open ? 'Open' : 'Closed', opens_at: at(open ? -2 : -24), closes_at: at(open ? 24 : -2),
  reason: open ? 'Submissions are open.' : 'The closing time has been reached.', allocation_locked: false });
const firstRanking = { id: 1, fyp_title_id: 11, rank_position: 1, project_title: 'First-round project', supervisor_name: 'Lecturer Test',
  application_round: 1, review_status: 'Rejected', reviewed_at: at(-2), submitted_at: at(-24),
  decision_reason: 'No decision submitted by supervisor before deadline.', review_policy: policy('lecturer_ranking_review', 1, false) };
let state = { application_round: 2, has_title: false, can_apply: true, selected_pathway: null,
  reason: 'Applications are open. Choose an available pathway.', ranking_policy: policy('student_ranking'), proposal_policy: policy('student_own_title_submission', 1),
  rounds: [{ application_round: 1, rankings: [firstRanking], proposals: [] }, { application_round: 2, rankings: [], proposals: [] }] };
const users = { student: { id: 2, role: 'student', first_name: 'Student', last_name: 'Test' }, coordinator: { id: 1, role: 'coordinator', first_name: 'Coordinator', last_name: 'Test' } };
const events = [], writes = [], errors = [];
const approvedTitles = [
  { id: 11, title: 'Available second-round project', department: 'Software Engineering', quota: 2, allocated_count: 1 },
  { id: 12, title: 'Network analysis', lecturer_name: 'Lecturer Example', department: 'Computer System & Network', quota: 2, allocated_count: 0 },
  { id: 13, title: 'Allocation planner', lecturer_name: 'Supervisor Example', department: 'Software Engineering', quota: 2, allocated_count: 0 },
];
let profile = { programme: 'Software Engineering', submission_completion_percent: 78, submission_missing_fields: [], updated_at: at(-2) };
let scores = [
  { project_id: 11, suitability_score: 52 }, { project_id: 13, suitability_score: 84 },
  { project_id: 99, suitability_score: 100 }, { project_id: 12, suitability_score: 97 },
];
let rankedTitleResponseGate;
let rankedTitleRequests = 0;
let topMatchesResponseGate;
let topMatchesRequests = 0;

(async () => {
  fs.mkdirSync('round-ui-artifacts', { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout. Run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject);
      server.once('exit', code => reject(Error(`Preview exited ${code}`)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function pageFor(role) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Kuala_Lumpur' });
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'round-ui-test');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, users[role]);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', async route => {
        const request = route.request(), url = new URL(request.url());
        const path = url.pathname;
        let body = [];
        if (path.endsWith('/auth/me')) body = users[role];
        else if (path.endsWith('/applications/student/application-state')) body = state;
        else if (path.endsWith('/deadlines/policies/me')) body = { student_ranking: state.ranking_policy, student_own_title_submission: state.proposal_policy };
        else if (path.endsWith('/deadlines/coordinator')) {
          if (request.method() === 'POST') {
            const payload = request.postDataJSON(); writes.push(payload);
            body = { id: events.length + 1, ...payload, can_submit: false, status: 'Not open yet', created_at: at(0), updated_at: at(0) };
            events.push(body);
          } else body = events;
        } else if (/\/deadlines\/coordinator\/\d+$/.test(path) && request.method() === 'PUT') {
          const id = Number(path.split('/').at(-1));
          const event = events.find(candidate => candidate.id === id);
          body = Object.assign(event, request.postDataJSON());
        } else if (path.endsWith('/deadlines/student')) {
          body = events;
        } else if (path.endsWith('/student/me/profile')) body = profile;
        else if (path.endsWith('/applications/student/rankings')) body = state.rounds.find(round => round.application_round === state.application_round)?.rankings || [];
        else if (path.endsWith('/applications/student/own-proposals')) body = [];
        else if (path.endsWith('/fyp-titles/student/titles/11')) {
          rankedTitleRequests += 1;
          await rankedTitleResponseGate;
          body = { id: 11, title: firstRanking.project_title, lecturer_name: 'Lecturer Test', department: 'Software Engineering', quota: 2, allocated_count: 1, student_names: ['Student Test'], description: 'Confirmed ranked project details.', expected_outcome: 'A tested ranked project.' };
        }
        else if (path.endsWith('/fyp-titles/student/approved')) body = request.frame().url().endsWith('/student/dashboard') ? approvedTitles : approvedTitles.slice(0, 1);
        else if (path.endsWith('/fyp-titles/student/titles/13')) body = approvedTitles[2];
        else if (path.endsWith('/suitability/student/projects')) {
          if (url.searchParams.get('summary_limit') === '2') {
            topMatchesRequests += 1;
            await topMatchesResponseGate;
          }
          body = scores;
        }
        else if (path.endsWith('/applications/student/own-proposals/lecturers')) body = [{ id: 3, name: 'Lecturer Test', initials: 'LT', field: 'Software Engineering', department: 'Department of Software Engineering', proposal_quota: 2, submissions: [], own_submission: null }];
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      return page;
    }
    const coordinator = await pageFor('coordinator');
    await coordinator.goto(`${base}/coordinator/deadlines`, { waitUntil: 'networkidle' });
    const form = coordinator.locator('form').first();
    const activities = form.getByRole('combobox', { name: 'Linked activity' });
    assert.equal(await activities.locator('option[value="lecturer_ranking_review"]').count(), 1);
    assert.equal(await activities.locator('option[value="lecturer_proposal_review"]').count(), 0);
    await activities.selectOption('lecturer_ranking_review');
    await form.getByRole('combobox', { name: 'Application round' }).selectOption('2');
    await form.locator('input').first().fill('Round 2 ranked-title decisions');
    const localInput = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 19);
    await form.locator('input[type="datetime-local"]').nth(0).fill(localInput(at(48)));
    await form.locator('input[type="datetime-local"]').nth(1).fill(localInput(at(72)));
    await form.getByRole('button', { name: 'Add Event' }).click();
    await coordinator.getByRole('rowheader', { name: 'Round 2 ranked-title decisions', exact: true }).waitFor();
    assert.equal(writes[0].application_round, 2);
    assert.equal(writes[0].activity_id, 'lecturer_ranking_review');
    await activities.selectOption('student_own_title_submission');
    assert.equal(await form.getByRole('combobox', { name: 'Application round' }).count(), 0);
    await form.locator('input').first().fill('Own title submission');
    await form.locator('input[type="datetime-local"]').nth(0).fill(localInput(at(-2)));
    await form.locator('input[type="datetime-local"]').nth(1).fill(localInput(at(24)));
    await form.getByRole('button', { name: 'Add Event' }).click();
    await coordinator.getByRole('rowheader', { name: 'Own title submission', exact: true }).waitFor();
    assert.equal(writes[1].application_round, 1);
    await coordinator.screenshot({ path: 'round-ui-artifacts/coordinator.png', fullPage: true });

    const dashboard = await pageFor('student');
    await dashboard.clock.install();
    await dashboard.goto(`${base}/student/dashboard`, { waitUntil: 'networkidle' });
    await dashboard.bringToFront();
    const coordinatorOwnTitle = coordinator.getByRole('row').filter({ has: coordinator.getByRole('rowheader', { name: 'Own title submission', exact: true }) });
    const dashboardOwnTitle = dashboard.locator('.dashboard-deadline-row').filter({ hasText: 'Own title submission' });
    await coordinatorOwnTitle.getByText('Open', { exact: true }).waitFor();
    await dashboardOwnTitle.getByText('Open', { exact: true }).waitFor();
    assert.equal(await dashboard.locator('.dashboard-deadline-row').filter({ hasText: 'Round 2 ranked-title decisions' }).count(), 0);

    await coordinator.getByRole('button', { name: 'Show details for Own title submission' }).click();
    const details = coordinator.locator('.deadline-event-details');
    await details.getByRole('button', { name: 'Edit', exact: true }).click();
    const opens = at(1), closes = at(2);
    await details.getByLabel('Opening time', { exact: true }).fill(localInput(opens));
    await details.getByLabel('Closing time', { exact: true }).fill(localInput(closes));
    await details.getByRole('button', { name: 'Save', exact: true }).click();
    await coordinatorOwnTitle.getByText('Upcoming', { exact: true }).waitFor();
    await dashboardOwnTitle.getByText('Open', { exact: true }).waitFor();
    await dashboard.clock.fastForward(15000);
    await dashboardOwnTitle.waitFor({ state: 'detached' });
    await dashboard.getByText('No deadlines are open right now.', { exact: true }).waitFor();
    await dashboard.clock.fastForward(3600000);
    await dashboardOwnTitle.getByText('Open', { exact: true }).waitFor();
    assert.equal(await dashboardOwnTitle.locator('time').getAttribute('datetime'), await coordinatorOwnTitle.locator('time').getAttribute('datetime'));
    await dashboard.clock.fastForward(3600000);
    await dashboardOwnTitle.waitFor({ state: 'detached' });
    await dashboard.getByText('No deadlines are open right now.', { exact: true }).waitFor();

    const profileCard = dashboard.locator('.dashboard-mini-card').filter({ hasText: 'Profile Completion' });
    const rankingCard = dashboard.locator('.dashboard-mini-card').filter({ hasText: 'Ranked Projects' });
    const matchRows = dashboard.locator('.simple-match-row');
    await profileCard.getByText('78%', { exact: true }).waitFor();
    await rankingCard.getByText('0 / 5', { exact: true }).waitFor();
    await matchRows.nth(1).waitFor();
    assert.deepEqual(await matchRows.locator('div:first-child > strong').allTextContents(), ['Network analysis', 'Allocation planner']);
    assert.deepEqual(await matchRows.locator('.simple-match-score strong').allTextContents(), ['97%', '84%']);
    const existingTopMatchesRequests = topMatchesRequests;
    await dashboard.reload({ waitUntil: 'networkidle' });
    await matchRows.first().getByText('97%', { exact: true }).waitFor();
    assert.equal(topMatchesRequests, existingTopMatchesRequests);

    await dashboard.evaluate(title => {
      const key = 'studentRankingDraftCache:2:round-2';
      localStorage.setItem(key, JSON.stringify({ choices: [title] }));
      window.dispatchEvent(new StorageEvent('storage', { key }));
    }, approvedTitles[2].title);
    await rankingCard.getByText('1 / 5', { exact: true }).waitFor();
    await rankingCard.getByText('Draft saved on this device', { exact: true }).waitFor();
    await dashboard.evaluate(() => {
      const key = 'studentRankingDraftCache:2:round-2';
      localStorage.removeItem(key);
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    await rankingCard.getByText('0 / 5', { exact: true }).waitFor();

    const originalState = state;
    state = { ...state, rounds: [state.rounds[0], {
      application_round: 2, proposals: [], rankings: [{ ...firstRanking, application_round: 2, review_status: 'Pending' }],
    }] };
    profile = { ...profile, submission_completion_percent: 100, updated_at: at(0) };
    scores = scores.map(item => item.project_id === 13 ? { ...item, suitability_score: 99 } : item);
    let releaseTopMatches;
    topMatchesResponseGate = new Promise(resolve => { releaseTopMatches = resolve; });
    try {
      await dashboard.clock.fastForward(15000);
      await profileCard.getByText('100%', { exact: true }).waitFor();
      await dashboard.getByText('Updating project matches...', { exact: true }).waitFor();
      await matchRows.first().getByText('97%', { exact: true }).waitFor();
    } finally {
      releaseTopMatches();
      topMatchesResponseGate = undefined;
    }
    await rankingCard.getByText('1 / 5', { exact: true }).waitFor();
    assert.equal(await profileCard.getByText('All required fields complete', { exact: true }).count(), 0);
    assert.equal(await rankingCard.getByText('Submitted', { exact: true }).count(), 0);
    await matchRows.first().getByText('99%', { exact: true }).waitFor();
    await matchRows.first().click();
    await dashboard.waitForURL('**/student/projects/13');
    await dashboard.getByRole('heading', { name: 'Allocation planner', exact: false }).waitFor();
    state = originalState;

    assert.deepEqual(errors, []);
    console.log('PASS: dashboard shows only open deadlines as windows change, with profile completion, draft and submitted rankings, and the highest current suitability scores.');
    if (process.argv.includes('--dashboard-only')) return;

    const student = await pageFor('student');
    await student.goto(`${base}/student/application`, { waitUntil: 'networkidle' });
    await student.getByRole('heading', { name: 'Choose your application pathway', exact: true }).waitFor();
    assert.equal(await student.getByRole('button', { name: /Lecturer Titles.*Round 2.*Rank/ }).isEnabled(), true);
    assert.equal(await student.getByRole('button', { name: /Propose Own Title Submit/ }).isEnabled(), true);
    await student.getByRole('button', { name: /Lecturer Titles.*Rank/ }).click();
    await student.getByRole('heading', { name: 'Preference list', exact: true }).waitFor();
    assert.equal(await student.locator('.activity-deadline-hint').count(), 0);
    await student.goto(`${base}/student/status`, { waitUntil: 'networkidle' });
    await student.getByLabel('View application round').selectOption('1');
    await student.getByText('First-round project').waitFor();
    assert.match(await student.locator('body').innerText(), /No decision submitted by supervisor before deadline/);
    assert.match(await student.locator('body').innerText(), /Unsuccessful/);
    await student.screenshot({ path: 'round-ui-artifacts/student-history.png', fullPage: true });

    // An unsuccessful Round 1 student can enter the single own-title window
    // even before ranked Round 2 opens; rejected rankings must not lock the form.
    state = { ...state, application_round: 1, ranking_policy: policy('student_ranking', 1, false) };
    await student.goto(`${base}/student/application`, { waitUntil: 'networkidle' });
    assert.equal(await student.getByRole('button', { name: /Lecturer Titles.*Rank/ }).isDisabled(), true);
    await student.getByRole('button', { name: /Propose Own Title Submit/ }).click();
    await student.getByRole('button', { name: 'View', exact: true }).first().click();
    await student.getByRole('button', { name: '+ Submit', exact: true }).click();
    await student.getByRole('heading', { name: 'Submit Proposed Title', exact: true }).waitFor();
    assert.equal(await student.locator('.activity-deadline-hint .deadline-hint-round').filter({ hasText: /^Round 1$/ }).count(), 0);

    state = { ...state, application_round: 2, ranking_policy: policy('student_ranking'), proposal_policy: policy('student_own_title_submission', 1, false) };
    await student.goto(`${base}/student/application`, { waitUntil: 'networkidle' });
    assert.equal(await student.getByRole('button', { name: /Lecturer Titles.*Rank/ }).isEnabled(), true);
    assert.equal(await student.getByRole('button', { name: /Propose Own Title Submit/ }).isDisabled(), true);

    // A winner in either pathway must remain blocked from both second-round forms.
    state = { ...state, has_title: true, can_apply: false, application_round: 1, selected_pathway: 'pathway1',
      ranking_policy: { ...policy('student_ranking', 1), can_submit: false, allocation_locked: true },
      proposal_policy: { ...policy('student_own_title_submission', 1), can_submit: false, allocation_locked: true },
      rounds: [{ application_round: 1, rankings: [{ ...firstRanking, review_status: 'Approved', decision_reason: 'Title and supervisor confirmed.' }], proposals: [] }, { application_round: 2, rankings: [], proposals: [] }],
      reason: 'Your FYP title is confirmed; further applications are closed.' };
    await student.goto(`${base}/student/application`, { waitUntil: 'networkidle' });
    assert.equal(await student.getByRole('button', { name: /Lecturer Titles.*Rank/ }).isDisabled(), true);
    assert.equal(await student.getByRole('button', { name: /Propose Own Title Submit/ }).isDisabled(), true);
    let releaseRankedTitleResponse;
    rankedTitleResponseGate = new Promise(resolve => { releaseRankedTitleResponse = resolve; });
    const earlierRankedTitleRequests = rankedTitleRequests;
    try {
      const prefetch = student.waitForRequest(request => request.url().endsWith('/fyp-titles/student/titles/11'));
      await student.goto(`${base}/student/status`, { waitUntil: 'domcontentloaded' });
      const securedLink = student.locator('.secured-project-title');
      await securedLink.waitFor();
      await prefetch;
      assert.equal(await student.locator('.secured-project-summary').getByText('Lecturer Test', { exact: true }).count(), 1);
      assert(!/You have secured a title/.test(await student.locator('body').innerText()));
      assert((await student.getByLabel('View application round').boundingBox()).width < 140, 'Round selector should fit its short options');
      await student.mouse.move(0, 0);
      const normalColor = await securedLink.evaluate(link => getComputedStyle(link).color);
      assert.equal(normalColor, await securedLink.evaluate(link => getComputedStyle(link.parentElement).color));
      await securedLink.hover();
      assert.notEqual(await securedLink.evaluate(link => getComputedStyle(link).color), normalColor);
      await securedLink.click();
      await student.locator('.student-project-detail-hero').waitFor();
      await student.getByRole('heading', { name: firstRanking.project_title, exact: true }).waitFor();
      assert.equal(await student.getByText('Loading title details...').count(), 0);
      assert(student.url().endsWith('/student/status/titles/11'));
    } finally {
      releaseRankedTitleResponse();
      rankedTitleResponseGate = undefined;
    }
    await student.getByText('Confirmed ranked project details.', { exact: true }).waitFor();
    assert.equal(rankedTitleRequests - earlierRankedTitleRequests, 1, 'Opening the title should reuse the in-flight prefetch');
    await student.reload({ waitUntil: 'networkidle' });
    await student.getByText('Confirmed ranked project details.', { exact: true }).waitFor();
    await student.getByRole('button', { name: 'Back to application results', exact: true }).click();
    await student.locator('.secured-project-title').waitFor();
    state = { ...state, selected_pathway: 'pathway2', rounds: [
      { application_round: 1, rankings: [firstRanking], proposals: [{ id: 8, application_round: 1, title: 'Approved student proposal', lecturer_name: 'Lecturer Test', status: 'Approved', description: 'Confirmed own proposal details.', outcome: 'A tested own proposal.', submitted_at: at(-24), reviewed_at: at(-2), review_policy: policy('lecturer_proposal_review', 1, false) }] },
      { application_round: 2, rankings: [], proposals: [] },
    ] };
    await student.goto(`${base}/student/application`, { waitUntil: 'networkidle' });
    assert.equal(await student.getByRole('button', { name: /Lecturer Titles.*Rank/ }).isDisabled(), true);
    assert.equal(await student.getByRole('button', { name: /Propose Own Title Submit/ }).isDisabled(), true);
    await student.setViewportSize({ width: 390, height: 844 });
    await student.goto(`${base}/student/status`, { waitUntil: 'networkidle' });
    await student.getByRole('heading', { name: 'Pathway 2 · Propose Own Title', exact: true }).waitFor();
    await student.getByLabel('View application round').selectOption('2');
    await student.locator('.own-proposal-detail-table').getByText('Approved student proposal', { exact: true }).waitFor();
    state.rounds[0].rankings = [];
    await student.reload({ waitUntil: 'networkidle' });
    await student.getByRole('heading', { name: 'Pathway 2 · Propose Own Title', exact: true }).waitFor();
    assert.equal(await student.getByLabel('View application round').count(), 0, 'Own-title-only students should not see an application round selector');
    await student.locator('.secured-project-title').click();
    await student.getByRole('heading', { name: 'Own Proposal Details', exact: true }).waitFor();
    assert(student.url().endsWith('/student/status/proposals/8'));
    await student.getByText('Confirmed own proposal details.', { exact: true }).waitFor();
    await student.reload({ waitUntil: 'networkidle' });
    await student.getByText('Confirmed own proposal details.', { exact: true }).waitFor();
    await student.getByRole('button', { name: '←', exact: true }).click();
    await student.locator('.secured-project-title').waitFor();
    await student.screenshot({ path: 'round-ui-artifacts/student-mobile.png', fullPage: true });
    assert.equal(await student.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'Results page must not overflow mobile viewport');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('PASS: only Pathway 1 has round selectors, failed Round 1 students can choose either available pathway, own-title form has no round, closed windows and winners remain blocked, and own-title history stays visible across ranking rounds.');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
