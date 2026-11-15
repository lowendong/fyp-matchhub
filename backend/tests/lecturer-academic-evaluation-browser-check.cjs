// All API responses are mocked. This check never writes a real evaluation.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const port = Number(process.env.ACADEMIC_EVALUATION_CHECK_PORT || 5185);
const base = `http://127.0.0.1:${port}`;
const output = process.env.ACADEMIC_EVALUATION_CHECK_OUTPUT || 'output/academic-evaluation';
const rubric = [
  ['objectives', 'Objectives', 'Technical Dimensions'],
  ['problem_statement', 'Problem Statement', 'Technical Dimensions'],
  ['literature_review', 'Literature Review', 'Technical Dimensions'],
  ['methodology', 'Methodology / technique / approach', 'Technical Dimensions'],
  ['requirements', 'Requirements (Project / Module)', 'Technical Dimensions'],
  ['analysis_design', 'Analysis and Design', 'Technical Dimensions'],
  ['technical_implementation', 'Technical Implementation (Mastery of Tools)', 'Technical Dimensions'],
  ['stakeholder_collaboration', 'Stakeholders Collaboration Initiative', 'Technical Dimensions'],
  ['presentation_skills', 'Presentation Skills', 'Soft Skills Dimensions'],
].map(([code, label, category]) => ({ code, label, category }));
const submissions = ['monitoring', 'viva', 'final_report'].map((submission_type, index) => ({
  id: 301 + index, submission_type, student_name: 'Student Test', matric_number: '23052865',
  project_title: 'Code Review and Programming Style Feedback System for Student Software Projects',
  project_area: 'Software Engineering', relationship: 'Panel 2',
  updated_at: '2026-09-20T12:20:58', link_url: 'https://example.test/project',
  can_evaluate: submission_type !== 'final_report',
  rubric: submission_type === 'final_report' ? [] : rubric,
  rating_options: ['Satisfactory', 'Unsatisfactory', 'Not Applicable'],
  overall_result_options: ['Satisfactory', 'Unsatisfactory', 'Not Applicable'],
  evaluation: null,
}));
for (const [index, submission_type] of ['monitoring', 'viva'].entries()) {
  for (const project_phase of [1, 2]) {
    submissions.push({
      id: 310 + index * 2 + project_phase, submission_type, project_phase,
      student_name: 'Supervised Student', matric_number: '23052866', project_title: 'Approved own proposal',
      relationship: 'Supervisor', can_evaluate: false, link_url: `https://example.test/${project_phase}/${submission_type}`,
    });
  }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', chunk => { if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(Error(`Preview exited (${code})`)); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'academic-evaluation-ui-test-token');
      sessionStorage.setItem('fypAuthRole', 'lecturer');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 7, role: 'lecturer', first_name: 'Lecturer', last_name: 'E' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
      const endpoint = new URL(request.url()).pathname;
      const body = endpoint.endsWith('/academic-project/lecturer/submissions') ? { submissions } : [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${base}/lecturer/academic-project/submissions`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Student evaluations', exact: true }).waitFor();
    async function checkSupervisorRows(submissionType) {
      const rows = page.getByRole('row', { name: /Supervised Student/ });
      assert.equal(await rows.count(), 2);
      for (const phase of [1, 2]) {
        const row = rows.filter({ hasText: `Academic Project ${phase}` });
        await row.getByText('Supervisor · View only', { exact: true }).waitFor();
        assert.equal(await row.getByRole('link').getAttribute('href'), `https://example.test/${phase}/${submissionType}`);
        assert.equal(await row.getByRole('button').count(), 0);
      }
    }
    await checkSupervisorRows('monitoring');
    assert.equal(await page.getByText('Links available to you based on your assignment for each project.', { exact: true }).count(), 0);
    assert.deepEqual(await page.locator('.lecturer-submission-card th').allTextContents(), ['Student', 'Project', 'Last updated', 'Link', 'Evaluation']);
    assert.equal(await page.getByText('Software Engineering', { exact: true }).count(), 0);
    const listHeading = await page.getByRole('heading', { name: 'Evaluation', exact: true }).boundingBox();
    const listBreadcrumb = await page.locator('.project-browser-hero-inner > span').boundingBox();
    await page.screenshot({ path: `${output}/submissions.png`, fullPage: true });

    await page.getByRole('button', { name: 'Viva', exact: true }).click();
    await checkSupervisorRows('viva');
    await page.getByRole('button', { name: 'Evaluate', exact: true }).click();
    await page.getByRole('heading', { name: 'Viva evaluation', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/academic-project/evaluations/302');
    const evaluationHeading = await page.getByRole('heading', { name: 'Evaluation', exact: true }).boundingBox();
    const evaluationBreadcrumb = await page.locator('.project-browser-hero-inner > span').boundingBox();
    assert(Math.abs(evaluationHeading.x - listHeading.x) <= 1 && Math.abs(evaluationHeading.y - listHeading.y) <= 1,
      'Evaluation heading should align with the list heading');
    assert(Math.abs(evaluationBreadcrumb.x - listBreadcrumb.x) <= 1 && Math.abs(evaluationBreadcrumb.y - listBreadcrumb.y) <= 1,
      'Evaluation breadcrumb should align with the list breadcrumb');
    const back = page.getByRole('link', { name: 'Back to evaluations', exact: true });
    const bounds = await back.boundingBox();
    assert(bounds.width >= 44 && bounds.height >= 44, 'Back arrow should be easy to press');
    assert.equal(await page.getByRole('button', { name: 'Back to evaluations', exact: true }).count(), 0);
    assert.deepEqual(await page.locator('.evaluation-rubric-table .evaluation-category-row').allTextContents(), ['Technical Dimensions', 'Soft Skills Dimensions', 'Overall']);
    assert.deepEqual(await page.locator('.evaluation-rubric-table tbody tr:not(.evaluation-category-row):not(.evaluation-overall-row) td:nth-child(2)').allTextContents(), rubric.map(item => item.label));
    await page.screenshot({ path: `${output}/viva-evaluation.png`, fullPage: true });
    await back.click();
    await page.getByRole('heading', { name: 'Student evaluations', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/lecturer/academic-project/submissions');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Viva', exact: true }).click();
    await page.getByRole('button', { name: 'Evaluate', exact: true }).click();
    await page.getByRole('heading', { name: 'Viva evaluation', exact: true }).waitFor();
    const mobileBack = await page.getByRole('link', { name: 'Back to evaluations', exact: true }).boundingBox();
    const mobileHeading = await page.getByRole('heading', { name: 'Evaluation', exact: true }).boundingBox();
    assert(mobileBack.x >= 0 && mobileBack.x + mobileBack.width <= 390, `Back arrow should fit the mobile screen: ${JSON.stringify(mobileBack)}`);
    assert(mobileBack.x + mobileBack.width + 8 <= mobileHeading.x, 'Back arrow should not cover the mobile heading');
    const mobileRubricScroll = await page.locator('.evaluation-rubric-wrap').evaluate(element => ({
      overflowX: getComputedStyle(element).overflowX,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    assert.equal(mobileRubricScroll.overflowX, 'auto');
    assert(mobileRubricScroll.scrollWidth > mobileRubricScroll.clientWidth, 'Ratings should be accessible by horizontal scrolling on mobile');
    await page.screenshot({ path: `${output}/viva-evaluation-mobile.png`, fullPage: true });
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    console.log('PASS: evaluation list, Viva rubric, back arrow, desktop and mobile; all API calls mocked.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
