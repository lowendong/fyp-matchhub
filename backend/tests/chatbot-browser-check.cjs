// UI checks with a mocked API: no Gemini usage or credentials needed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:5181';

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5181', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout')), 10000);
      server.stdout.on('data', chunk => { if (chunk.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject);
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    const errors = [], requests = [], history = [];
    let ready = true, fail = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      sessionStorage.setItem('fypAuthToken', 'ui-test-token');
      sessionStorage.setItem('fypAuthUser', JSON.stringify({ id: 1, role: 'student', first_name: 'Test', last_name: 'Student' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      let data = [];
      if (endpoint.endsWith('/chatbot/status')) data = { ready, message: 'AI chat is awaiting setup. Confirm the Free plan first.' };
      if (endpoint.endsWith('/chatbot/history')) data = history;
      if (endpoint.endsWith('/chatbot/ask')) {
        assert.equal(request.headers().authorization, 'Bearer ui-test-token');
        requests.push(request.postDataJSON());
        await new Promise(resolve => setTimeout(resolve, 200));
        if (fail) return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ detail: 'Gemini quota reached. Try again later.' }) });
        data = { id: history.length + 1, question: request.postDataJSON().question, answer: 'Choose exactly five distinct approved titles from your department.\nRank 1 is your first preference.', sources: [{ label: 'FYP application guide', path: '/student/application' }], model: 'gemini-3.5-flash-lite', created_at: new Date().toISOString() };
        history.push(data);
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto(base + '/student/chatbot');
    const input = page.getByRole('textbox', { name: 'Your FYP question' });
    await page.getByRole('button', { name: 'How do I rank my FYP titles?', exact: true }).click();
    assert.equal(await input.inputValue(), 'How do I rank my FYP titles?');
    await input.press('Enter');
    await page.getByText('Thinking about your question…').waitFor();
    assert(await input.isDisabled());
    await page.getByText('Choose exactly five distinct approved titles', { exact: false }).waitFor();
    assert.deepEqual(requests[0], { question: 'How do I rank my FYP titles?' });
    await page.getByText('Records and guidance provided to AI').click();
    assert.equal(await page.getByRole('link', { name: 'FYP application guide' }).getAttribute('href'), '/student/application');
    await page.reload();
    await page.getByText('Choose exactly five distinct approved titles', { exact: false }).waitFor();
    fail = true;
    await input.fill('What happens next?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Gemini quota reached' }).waitFor();
    assert.equal(await input.inputValue(), 'What happens next?');
    assert.equal(history.length, 1);
    assert.equal(requests.length, 2);
    fail = false;
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Your FYP question"]').disabled);
    assert.equal(await page.locator('.chat-bubble.bot').count(), 2);
    fs.mkdirSync('output/chatbot', { recursive: true });
    await page.screenshot({ path: 'output/chatbot/desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    assert.equal(await page.getByRole('button', { name: 'Open Q&A Chatbot Agent' }).count(), 0);
    await page.screenshot({ path: 'output/chatbot/mobile.png', fullPage: true });
    ready = false;
    await page.reload();
    await page.getByRole('button', { name: 'Check again' }).waitFor();
    assert(await input.isDisabled());
    ready = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Your FYP question"]').disabled);
    assert.deepEqual(errors, []);
    console.log('PASS: suggested questions, Enter/Ask, loading, history, source links, quota error/retry, setup recovery, mobile layout; no browser errors.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
