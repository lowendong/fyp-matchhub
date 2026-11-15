// Every API call is mocked. No real proposals or allocations are changed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const port = Number(process.env.OWN_PROPOSALS_CHECK_PORT || 5184);
const base = `http://127.0.0.1:${port}`;
const output = process.env.OWN_PROPOSALS_CHECK_OUTPUT || 'output/own-proposals';
const reference = (id, source, score) => ({
  key: `${source}:${id}`, source, score,
  title: `${source === 'lecturer' ? 'Published lecturer topic' : 'Approved student project'} ${id}`,
  lecturer_name: `Dr Reference ${id}`,
});
const matches = [
  ...Array.from({ length: 14 }, (_, index) => reference(100 + index, 'lecturer', .924 - index * .02)),
  reference(200, 'student', .835), reference(201, 'student', .628),
];
const proposal = (id, name, title, status = 'Submitted', available = true, matched = []) => ({
  id, student_id: 20 + id, lecturer_user_id: 7, student_name: name, title, status,
  student_matric_number: `WIA2300${id}`, student_email: `${name.replace(/ /g, '')}@test.local`,
  submitted_at: '2026-09-15T09:00:00', reviewed_at: status === 'Approved' ? '2026-09-20T12:04:00' : null,
  description: 'Develop an academic planning assistant.', outcome: 'An evaluated prototype.', tools: 'React, Python',
  application_round: 1,
  can_review: !['Approved', 'Rejected'].includes(status),
  can_remove_approval: status === 'Approved',
  project_allocation_id: status === 'Approved' ? 1000 + id : null,
  review_policy: {
    activity_id: 'lecturer_proposal_review', application_round: 1,
    status: ['Approved', 'Rejected'].includes(status) ? 'Completed' : 'Open',
    can_submit: !['Approved', 'Rejected'].includes(status),
    opens_at: '2020-01-01T00:00:00Z', closes_at: '2099-01-01T00:00:00Z',
    reason: 'Lecturer decisions are open.',
  },
  similarity_review: { screening_available: available, threshold: .5, matches: matched, content_hash: `hash-${id}`, review_token: available ? `token-${id}` : null, screening_error: available ? null : 'Similarity screening unavailable.' },
});
const proposals = [
  proposal(1, 'Approved Student', 'Confirmed academic project', 'Approved'),
  proposal(2, 'Pending Student', 'SmartAR Farm Explorer: An Intelligent Augmented Reality Agrotourism Engagement System for University Students in Malaysia', 'Submitted', true, matches),
  proposal(3, 'New Student', 'Student planning assistant', 'Submitted'),
  proposal(4, 'Offline Student', 'Proposal awaiting screening', 'Submitted', false),
  proposal(5, 'Resubmitting Student', 'Original rejected title', 'Rejected'),
];
Object.assign(proposals[1], {
  student_technical_skills: 'Python, React',
  student_completed_courses: 'Algorithms, Databases',
  student_project_experience: 'Built an internship scheduling tool.',
  student_uploaded_documents: [{ id: 501, name: 'portfolio.pdf' }, { id: 502, name: 'screenshot.png' }],
});

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', chunk => { if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited (${code})`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const coverPage = await browser.newPage({ viewport: { width: 260, height: 360 } });
    await coverPage.setContent('<body style="margin:0;padding:30px;background:#fff;color:#193a67;font:20px Arial"><h1>Student Portfolio</h1><p>Cover page</p></body>');
    const pdfCover = await coverPage.screenshot();
    await coverPage.setContent('<body style="margin:0;background:linear-gradient(135deg,#1c70ae,#20a899);color:#fff;font:25px Arial;display:grid;place-items:center">Project image</body>');
    const imageCover = await coverPage.screenshot();
    await coverPage.close();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [], writes = [], removals = [], viewedDocuments = [], previewedDocuments = [];
    let failPublished = false, staleApproval = false, longDetails = false, failRemoval = false, nextAllocationId = 2000;
    let proposalQuota = 2;
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'own-proposal-ui-test-token');
      sessionStorage.setItem('fypAuthRole', 'lecturer');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Lecturer', last_name: 'E' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname;
      let body = [];
      if (request.method() === 'PATCH') {
        const item = proposals.find(item => item.id === Number(endpoint.split('/').pop()));
        const payload = request.postDataJSON();
        writes.push(payload);
        if (staleApproval) {
          staleApproval = false;
          item.similarity_review.review_token = 'fresh-token';
          return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'Approved projects changed. Review the latest matches before approval.' }) });
        }
        item.status = payload.status;
        item.can_review = !['Approved', 'Rejected'].includes(payload.status);
        item.can_remove_approval = payload.status === 'Approved';
        item.project_allocation_id = payload.status === 'Approved' ? ++nextAllocationId : null;
        item.review_policy = { ...item.review_policy, status: 'Completed', can_submit: false, reason: 'This application already has a final decision.' };
        item.reviewed_at = '2026-09-29T12:00:00';
        body = item;
      } else if (request.method() === 'DELETE' && /\/own-proposals\/\d+\/allocation$/.test(endpoint)) {
        const item = proposals.find(item => item.id === Number(endpoint.split('/').at(-2)));
        const allocationId = Number(new URL(request.url()).searchParams.get('allocation_id'));
        removals.push({ proposalId: item.id, allocationId });
        if (item.status !== 'Approved' || allocationId !== (item.project_allocation_id ?? 0)) {
          return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'The assignment has changed. Refresh the student title list.' }) });
        }
        if (failRemoval) {
          failRemoval = false;
          return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Removal failed. Please try again.' }) });
        }
        await new Promise(resolve => setTimeout(resolve, 400));
        item.status = 'Pending';
        item.can_remove_approval = false;
        item.project_allocation_id = null;
        item.can_review = true;
        item.review_policy = { ...item.review_policy, status: 'Open', can_submit: true };
        body = { status: 'Pending', proposal_id: item.id };
      } else if (/\/applications\/lecturer\/own-proposals\/2\/documents\/(501|502)\/thumbnail$/.test(endpoint)) {
        previewedDocuments.push(endpoint);
        return route.fulfill({ status: 200, contentType: 'image/png', body: endpoint.includes('/501/') ? pdfCover : imageCover });
      } else if (endpoint.endsWith('/applications/lecturer/own-proposals/2/documents/501/view')) {
        viewedDocuments.push(endpoint);
        return route.fulfill({ status: 200, contentType: 'application/pdf', body: 'Student portfolio' });
      } else if (endpoint.endsWith('/applications/lecturer/own-proposals/quota')) {
        if (request.method() === 'PUT') {
          const limit = request.postDataJSON().proposal_quota;
          const approvedCount = proposals.filter(item => item.status === 'Approved').length;
          if (limit < approvedCount) {
            return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: `Your approval limit must be at least ${approvedCount}.` }) });
          }
          proposalQuota = limit;
        }
        body = { proposal_quota: proposalQuota };
      } else if (endpoint.endsWith('/applications/lecturer/own-proposals')) body = proposals;
      else if (endpoint.includes('/topic-review/published/')) {
        if (failPublished) {
          failPublished = false;
          return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Published project details temporarily unavailable.' }) });
        }
        const key = decodeURIComponent(endpoint.split('/').pop());
        body = { key, source: key.split(':')[0], title: 'Published reference details', lecturer_name: 'Dr Reference', description: longDetails ? 'Detailed project scope.\n'.repeat(60) : 'Original project scope.', expected_outcome: 'An existing evaluated prototype.' };
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const openPage = async () => {
      await page.goto(`${base}/lecturer/student-titles`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Pending', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Approve proposal from Pending Student', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 0, 'The proposal list should not show a Refresh button');
      assert.equal(await page.getByText('Pathway 2 lecturer decisions', { exact: true }).count(), 0, 'The proposal list should not show the workload panel');
      assert.equal(await page.locator('.activity-deadline-notice').count(), 0);
    };
    const noApplicationPanel = async () => {
      assert.equal(await page.getByText('Pathway 2 application', { exact: true }).count(), 0, 'Proposal details should not show the application panel');
      assert.equal(await page.locator('.activity-deadline-notice').count(), 0);
    };
    const pendingInbox = () => page.locator('.own-proposal-inbox-card')
      .filter({ has: page.getByRole('heading', { name: 'Pending', exact: true }) });
    const matchesPage = () => page.locator('.proposal-similarity-page');
    const matchCountIs = async expected => {
      await page.waitForFunction(count => document.querySelectorAll('.proposal-similarity-page .proposal-match-table tbody tr').length === count, expected);
      assert.equal(await matchesPage().locator('.proposal-match-table tbody tr').count(), expected);
    };
    const trigger = source => page.getByRole('link', { name: `View ${source === 'lecturer' ? 14 : 2} ${source === 'lecturer' ? 'lecturer proposed topics' : 'students proposed topics'} similar to ${proposals[1].title}`, exact: true });
    const decisionDialog = action => page.getByRole('alertdialog', { name: `${action} proposal?`, exact: true });
    const openDecision = async (action, studentName) => {
      const writesBefore = writes.length;
      await page.getByRole('button', { name: `${action} proposal from ${studentName}`, exact: true }).click();
      const dialog = decisionDialog(action);
      await dialog.waitFor();
      assert.equal(await dialog.getByText(`Student: ${studentName}`, { exact: true }).count(), 1);
      assert.equal(await dialog.locator('.proposal-decision-student').innerText(), `Student: ${studentName}`);
      const contextBox = dialog.locator('.applicant-decision-project');
      assert.equal(await contextBox.count(), 1, 'Confirmation should have one context box');
      assert.equal(await contextBox.locator('strong').innerText(), proposals.find(item => item.student_name === studentName).title, 'Context should retain the full project title');
      assert.equal(await contextBox.getByText(`Student: ${studentName}`, { exact: true }).count(), 1, 'Project title and student belong together in the context box');
      assert.equal(await dialog.locator('h2').count(), 0, 'Confirmation should use a plain prompt without a large decorative heading');
      assert.equal(await dialog.getByText('This will approve the proposed title as the student’s FYP project.', { exact: true }).count(), 0);
      assert.equal(await dialog.locator('.applicant-decision-symbol').count(), 0, 'Proposal dialogs should not have a decorative icon');
      assert.equal(await dialog.getByText(/Are you sure you want to/).count(), 0);
      if (action === 'Reject') assert.equal(await dialog.getByText('This proposed title will be marked as rejected.', { exact: true }).count(), 0);
      assert.equal(writes.length, writesBefore, 'Opening a confirmation must not save the decision');
      const bounds = await dialog.boundingBox(), viewport = page.viewportSize();
      assert(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) < 2, 'Confirmation should be horizontally centered');
      assert(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) < 2, 'Confirmation should be vertically centered');
      assert(bounds.width <= viewport.width - 16 && bounds.height <= viewport.height - 16, 'Confirmation should fit the viewport');
    };
    const confirmDecision = action => decisionDialog(action).getByRole('button', { name: action, exact: true }).click();

    await openPage();
    const rejectedInbox = page.locator('.own-proposal-inbox-card')
      .filter({ has: page.getByRole('heading', { name: 'Rejected', exact: true }) });
    await rejectedInbox.getByText('Original rejected title', { exact: true }).waitFor();
    Object.assign(proposals[4], proposal(5, 'Resubmitting Student', 'Improved resubmitted title'), {
      submitted_at: '2026-10-06T14:30:00', lecturer_response: null, decision_reason: null,
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pendingInbox().getByText('Improved resubmitted title', { exact: true }).waitFor();
    assert.equal(await rejectedInbox.getByText('Resubmitting Student', { exact: true }).count(), 0, 'Resubmission must leave the Rejected table');
    const revisedRow = pendingInbox().locator('tr').filter({ has: page.getByText('Resubmitting Student', { exact: true }) });
    assert.match(await revisedRow.innerText(), /6 Oct 2026, 22:30/, 'Lecturer sees the latest submission time in Malaysia');
    assert(await revisedRow.getByRole('button', { name: 'Approve proposal from Resubmitting Student', exact: true }).isEnabled());
    assert(await revisedRow.getByRole('button', { name: 'Reject proposal from Resubmitting Student', exact: true }).isEnabled());
    await page.screenshot({ path: `${output}/resubmitted-proposal-pending.png`, fullPage: true });
    await openDecision('Reject', 'Resubmitting Student');
    await confirmDecision('Reject');
    await rejectedInbox.getByText('Improved resubmitted title', { exact: true }).waitFor();
    Object.assign(proposals[4], proposal(5, 'Resubmitting Student', 'Second improved submission'), {
      submitted_at: '2026-10-06T15:00:00', lecturer_response: null, decision_reason: null,
    });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await pendingInbox().getByText('Second improved submission', { exact: true }).waitFor();
    await openDecision('Approve', 'Resubmitting Student');
    await confirmDecision('Approve');
    await page.locator('.approved-own-proposal-card').getByText('Second improved submission', { exact: true }).waitFor();
    assert.deepEqual(writes.map(item => item.status), ['Rejected', 'Approved'], 'A resubmitted proposal can be reviewed again with either decision');
    proposals.pop();
    writes.length = 0;
    await openPage();
    assert.equal(await page.getByRole('button', { name: 'Refresh proposals', exact: true }).count(), 0);
    assert.deepEqual(await pendingInbox().locator('th').allTextContents(), ['Student', 'Submitted title', 'Submitted on', 'Action']);
    assert.equal(await page.getByText('No published lecturer topics or approved student projects exceed 50% similarity.', { exact: true }).count(), 0);
    const pendingRow = pendingInbox().locator('tr').filter({ has: page.getByText('Pending Student', { exact: true }) });
    assert((await pendingRow.boundingBox()).height < 180, 'Sixteen matches should fit in a compact table row');
    assert.equal(await pendingRow.locator('.proposal-similarity-trigger').count(), 2);
    assert.equal(await page.getByRole('link', { name: 'Published lecturer topic 100', exact: true }).count(), 0, 'Full matches belong on their own page');
    await page.screenshot({ path: `${output}/compact-submissions.png`, fullPage: true });
    await openDecision('Approve', 'Pending Student');
    assert.match(await decisionDialog('Approve').innerText(), /SmartAR Farm Explorer/);
    await decisionDialog('Approve').getByRole('button', { name: 'Cancel', exact: true }).click();
    await decisionDialog('Approve').waitFor({ state: 'detached' });
    assert.equal(writes.length, 0, 'Cancelling approval must leave the proposal unchanged');
    assert(await page.getByRole('button', { name: 'Approve proposal from Pending Student', exact: true }).evaluate(element => element === document.activeElement), 'Cancelling should restore focus to the triggering button');

    await trigger('lecturer').click();
    await page.getByRole('heading', { name: 'Topic Similarity Review', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/student-titles/2/matches/lecturer');
    assert.equal(await page.getByRole('dialog').count(), 0, 'Similarity navigation must not open a popup');
    await matchCountIs(14);
    assert.equal(await matchesPage().getByRole('link', { name: 'Approved student project 200', exact: true }).count(), 0);
    assert.equal(await matchesPage().getByText('92.4%', { exact: true }).count(), 1);
    assert(await page.getByRole('button', { name: 'Student Title', exact: true }).evaluate(element => element.classList.contains('active')), 'Student Title navigation should remain selected');
    await page.screenshot({ path: `${output}/lecturer-matches.png`, fullPage: true });
    await matchesPage().getByRole('link', { name: proposals[1].title, exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile & FYP Details', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/student-titles/2', 'Submitted title should open the original proposal details');
    await noApplicationPanel();
    const profileCard = page.locator('.own-proposal-profile-card');
    assert.equal(await profileCard.getByText('Python', { exact: true }).count(), 1);
    assert.equal(await profileCard.getByText('Algorithms', { exact: true }).count(), 1);
    assert.equal(await profileCard.getByText('Built an internship scheduling tool.', { exact: true }).count(), 1);
    assert.equal(await profileCard.getByText('Upload Documents', { exact: true }).count(), 1);
    assert.deepEqual(await page.locator('.own-proposal-bullet-list').first().locator('li').allTextContents(), ['React', 'Python']);
    await page.waitForFunction(() => [...document.querySelectorAll('.own-proposal-document-list img')].length === 2 && [...document.querySelectorAll('.own-proposal-document-list img')].every(image => image.naturalWidth > 0));
    assert.equal(previewedDocuments.length, 2, 'PDF cover and uploaded image should both load preview thumbnails');
    const documentResponse = page.waitForResponse(response => response.url().endsWith('/applications/lecturer/own-proposals/2/documents/501/view'));
    await profileCard.getByRole('button', { name: 'Open portfolio.pdf', exact: true }).click();
    await documentResponse;
    assert.equal(viewedDocuments.length, 1, 'Uploaded document should open from the student profile');
    await page.screenshot({ path: `${output}/student-title-details.png`, fullPage: true });
    await openDecision('Reject', 'Pending Student');
    await page.screenshot({ path: `${output}/reject-confirmation.png` });
    await page.keyboard.press('Escape');
    await decisionDialog('Reject').waitFor({ state: 'detached' });
    assert.equal(writes.length, 0, 'Dismissing rejection must leave the proposal unchanged');
    await page.getByRole('link', { name: 'Back to similarity matches', exact: true }).click();
    await page.getByRole('heading', { name: 'Topic Similarity Review', exact: true }).waitFor();
    await matchCountIs(14);
    await matchesPage().getByRole('link', { name: /Students proposed topics/ }).click();
    assert.equal(new URL(page.url()).pathname, '/lecturer/student-titles/2/matches/student');
    await matchesPage().getByRole('link', { name: 'Approved student project 200', exact: true }).waitFor();
    await matchCountIs(2);
    assert.equal(await matchesPage().getByRole('link', { name: 'Published lecturer topic 100', exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/student-matches.png`, fullPage: true });
    failPublished = true;
    await matchesPage().getByRole('link', { name: 'Approved student project 200', exact: true }).click();
    assert.equal(decodeURIComponent(new URL(page.url()).pathname), '/lecturer/student-titles/2/matches/student/student:200');
    await matchesPage().getByRole('alert').waitFor();
    assert.match(await matchesPage().getByRole('alert').innerText(), /temporarily unavailable/);
    await matchesPage().getByRole('button', { name: 'Try again', exact: true }).click();
    await matchesPage().getByText('Original project scope.', { exact: true }).waitFor();
    const back = page.getByRole('link', { name: 'Back to matches', exact: true });
    assert.equal((await back.innerText()).trim(), '', 'Back button should contain only the arrow icon');
    const backBounds = await back.boundingBox();
    assert(backBounds.width >= 44 && backBounds.height >= 44, 'Back arrow should have a generous click target');
    await page.screenshot({ path: `${output}/published-details-page.png`, fullPage: true });
    await page.reload({ waitUntil: 'networkidle' });
    await matchesPage().getByText('Original project scope.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0, 'Refreshed project details should remain a full page');
    await back.click();
    await matchCountIs(2);
    await page.goBack();
    await page.getByRole('heading', { name: 'Pending', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/student-titles', 'Browser Back should return to the source list');
    assert.equal(writes.length, 0, 'Reading similarity references must not save proposals');

    await page.getByRole('button', { name: 'Reject proposal from Offline Student', exact: true }).click({ trial: true });
    assert(await page.getByRole('button', { name: 'Approve proposal from Offline Student', exact: true }).isDisabled());
    assert(!(await page.getByRole('button', { name: 'Reject proposal from Offline Student', exact: true }).isDisabled()));
    await openDecision('Reject', 'Offline Student');
    await confirmDecision('Reject');
    await pendingInbox().locator('.own-proposal-count').getByText('2', { exact: true }).waitFor();
    assert.equal(writes[0].status, 'Rejected');

    // Review tokens still reach the backend, and stale approvals are never retried silently.
    staleApproval = true;
    await openDecision('Approve', 'Pending Student');
    await confirmDecision('Approve');
    await page.getByText('Approved projects changed. Review the latest matches before approval.', { exact: true }).waitFor();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].review_token, 'token-2');
    await page.getByRole('button', { name: proposals[1].title, exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile & FYP Details', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/student-titles/2');
    await trigger('student').click();
    await matchCountIs(2);
    await page.getByRole('link', { name: 'Back to student title', exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile & FYP Details', exact: true }).waitFor();
    await openDecision('Approve', 'Pending Student');
    await confirmDecision('Approve');
    await page.locator('.own-proposal-similarity-card').waitFor({ state: 'detached' });
    assert.equal(await page.getByText('Topic similarity review', { exact: true }).count(), 0, 'Approved proposals should not show the similarity review card');
    assert.equal(writes[2].review_token, 'fresh-token');
    assert.equal(writes[2].content_hash, 'hash-2');
    assert.equal(writes[2].status, 'Approved');

    // Approved own titles use the same removal confirmation as ranked titles.
    const removalDialog = () => page.getByRole('alertdialog', { name: 'Remove assigned student?', exact: true });
    const openRemoval = async name => {
      await page.getByRole('button', { name: `Remove ${name} from this title`, exact: true }).click();
      await removalDialog().waitFor();
      assert.equal(await removalDialog().getByText(`Student: ${name}`, { exact: true }).count(), 1);
    };
    await openRemoval('Pending Student');
    await removalDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(removals.length, 0, 'Cancel must not remove an approval');
    assert.equal(proposals[1].status, 'Approved');
    await page.screenshot({ path: `${output}/approved-proposal-details-remove.png`, fullPage: true });
    failRemoval = true;
    await openRemoval('Pending Student');
    await removalDialog().getByRole('button', { name: 'Remove', exact: true }).click();
    await removalDialog().getByRole('alert').getByText('Removal failed. Please try again.', { exact: true }).waitFor();
    assert.equal(proposals[1].status, 'Approved', 'A failed removal must leave the approval intact');
    await removalDialog().getByRole('button', { name: 'Remove', exact: true }).click();
    assert(await removalDialog().getByRole('button', { name: 'Cancel', exact: true }).isDisabled(), 'Do not allow duplicate saves while removing');
    await removalDialog().waitFor({ state: 'detached' });
    await page.locator('.own-proposal-similarity-card').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Remove Pending Student from this title', exact: true }).count(), 0);
    assert.equal(proposals[1].status, 'Pending');
    assert(await page.getByRole('button', { name: 'Approve proposal from Pending Student', exact: true }).isEnabled());
    await openPage();
    await openDecision('Approve', 'Pending Student');
    await confirmDecision('Approve');
    const approvedCard = page.locator('.approved-own-proposal-card');
    await approvedCard.getByRole('button', { name: 'Remove Pending Student from this title', exact: true }).waitFor();
    assert.deepEqual(await approvedCard.locator('th').allTextContents(), ['Student', 'Approved title', 'Approved on', 'Action']);
    await page.screenshot({ path: `${output}/approved-proposals-dustbin.png`, fullPage: true });
    await openRemoval('Pending Student');
    const staleId = proposals[1].project_allocation_id;
    proposals[1].project_allocation_id = ++nextAllocationId;
    await removalDialog().getByRole('button', { name: 'Remove', exact: true }).click();
    await removalDialog().getByRole('alert').getByText('The assignment has changed. Refresh the student title list.', { exact: true }).waitFor();
    assert.equal(removals.at(-1).allocationId, staleId, 'Removal must identify the approval the lecturer saw');
    assert.equal(proposals[1].status, 'Approved', 'An old button must not remove a replacement allocation');
    await removalDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    await openRemoval('Pending Student');
    await removalDialog().getByRole('button', { name: 'Remove', exact: true }).click();
    await removalDialog().waitFor({ state: 'detached' });
    await pendingInbox().getByText(proposals[1].title, { exact: true }).waitFor();
    assert.equal(await approvedCard.getByRole('button', { name: 'Remove Pending Student from this title', exact: true }).count(), 0);
    assert.equal(removals.at(-1).allocationId, nextAllocationId);

    // Reset only mock data for the small-screen check.
    proposals[1].status = 'Submitted';
    proposals[1].review_policy = { ...proposals[1].review_policy, status: 'Open', can_submit: true, reason: 'Lecturer decisions are open.' };
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page must fit the mobile viewport');
    await trigger('lecturer').click();
    await matchCountIs(14);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Match page must fit the mobile viewport');
    await page.screenshot({ path: `${output}/matches-mobile.png`, fullPage: true });
    longDetails = true;
    await matchesPage().getByRole('link', { name: 'Published lecturer topic 100', exact: true }).click();
    await matchesPage().getByRole('heading', { name: 'Published reference details', exact: true }).waitFor();
    const mobileBack = await back.boundingBox();
    assert(mobileBack.x >= 12 && mobileBack.x + mobileBack.width <= 390 && mobileBack.width >= 44 && mobileBack.height >= 44, 'Back arrow should fit the screen and remain easy to press');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Published details must fit the mobile viewport');
    assert.equal((await matchesPage().locator('.proposal-published-details').innerText()).split('Detailed project scope.').length - 1, 60, 'Long project descriptions must remain available on the page');
    await page.screenshot({ path: `${output}/published-details-mobile.png` });
    await back.click();
    await matchCountIs(14);
    await page.getByRole('link', { name: 'Back to student titles', exact: true }).click();
    await page.getByRole('heading', { name: 'Pending', exact: true }).waitFor();

    // Direct links do not need an earlier list visit or navigation state.
    longDetails = false;
    await page.goto(`${base}/lecturer/student-titles/2/matches/student/student%3A200`, { waitUntil: 'networkidle' });
    await matchesPage().getByText('Original project scope.', { exact: true }).waitFor();
    await back.click();
    await matchCountIs(2);
    await page.getByRole('link', { name: 'Back to student title', exact: true }).click();
    await page.getByRole('heading', { name: 'Student Profile & FYP Details', exact: true }).waitFor();
    await noApplicationPanel();
    await page.screenshot({ path: `${output}/student-title-details-mobile.png`, fullPage: true });
    await openDecision('Approve', 'Pending Student');
    await page.screenshot({ path: `${output}/approve-confirmation-mobile.png` });
    const writesBeforeCancel = writes.length;
    await decisionDialog('Approve').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, writesBeforeCancel, 'Mobile cancellation must leave the proposal unchanged');
    await openPage();
    await openRemoval('Approved Student');
    const removalBounds = await removalDialog().boundingBox();
    assert(removalBounds.x >= 0 && removalBounds.x + removalBounds.width <= 391, 'Removal confirmation must fit mobile');
    await removalDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.screenshot({ path: `${output}/approved-proposals-dustbin-mobile.png`, fullPage: true });
    await approvedCard.getByRole('button', { name: 'Confirmed academic project', exact: true }).click();
    await page.getByRole('button', { name: 'Remove Approved Student from this title', exact: true }).waitFor();
    await page.screenshot({ path: `${output}/approved-proposal-details-remove-mobile.png`, fullPage: true });
    await page.goto(`${base}/lecturer/student-titles/999/matches/lecturer`, { waitUntil: 'networkidle' });
    await page.getByText('Student title not found.', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to student titles', exact: true }).click();
    await page.getByRole('heading', { name: 'Pending', exact: true }).waitFor();
    const quotaInput = page.getByRole('spinbutton', { name: 'Approval limit' });
    const saveLimit = page.locator('.own-proposal-quota-form').getByRole('button', { name: 'Save', exact: true });
    const approvePending = page.getByRole('button', { name: 'Approve proposal from Pending Student', exact: true });
    await page.getByText('1 of 2 titles approved', { exact: true }).waitFor();
    await quotaInput.fill('0');
    await saveLimit.click();
    await page.getByRole('alert').getByText('Your approval limit must be at least 1.', { exact: true }).waitFor();
    assert.equal(proposalQuota, 2);
    await quotaInput.fill('1');
    await saveLimit.click();
    await page.getByText('1 of 1 titles approved', { exact: true }).waitFor();
    assert(await approvePending.isDisabled());
    assert(await page.getByRole('button', { name: 'Reject proposal from Pending Student', exact: true }).isEnabled());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await openPage();
    await page.getByText('1 of 1 titles approved', { exact: true }).waitFor();
    assert(await approvePending.isDisabled());
    await quotaInput.fill('3');
    await saveLimit.click();
    await page.getByText('1 of 3 titles approved', { exact: true }).waitFor();
    assert(await approvePending.isEnabled());
    assert.deepEqual(errors, []);
    console.log('PASS: approved proposal removal from list/details, cancellation, retry, stale allocation protection and mobile layout; resubmission, similarity navigation and approvals remain working; all APIs mocked.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
