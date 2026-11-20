// UI checks with a mocked API: no Gemini usage or credentials needed.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = 'http://127.0.0.1:5181';
const screenshots = process.env.CHATBOT_SCREENSHOT_DIR || 'output/chatbot';

async function assertSingleConversationScrollbar(popup) {
  const layout = await popup.evaluate(dialog => {
    const scrollableElements = [...dialog.querySelectorAll('*'), dialog].filter(element =>
      /^(auto|scroll)$/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight
    );
    const conversation = dialog.querySelector('[role="log"]');
    const composer = dialog.querySelector('form').getBoundingClientRect();
    conversation.scrollTop = conversation.scrollHeight;
    return {
      onlyConversationScrolls: scrollableElements.length === 1 && scrollableElements[0] === conversation,
      conversationCanScroll: conversation.scrollTop > 0,
      composerFits: composer.bottom <= dialog.getBoundingClientRect().bottom,
    };
  });
  assert.deepEqual(layout, { onlyConversationScrolls: true, conversationCanScroll: true, composerFits: true });
}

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
    let ready = true, fail = false, historyRequests = 0;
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
      if (endpoint.endsWith('/chatbot/history')) {
        historyRequests += 1;
        data = history;
      }
      if (endpoint.endsWith('/chatbot/ask')) {
        assert.equal(request.headers().authorization, 'Bearer ui-test-token');
        const body = request.postDataJSON();
        requests.push(body);
        await new Promise(resolve => setTimeout(resolve, 200));
        if (fail) return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ detail: 'Gemini quota reached. Try again later.' }) });
        const nameQuestion = body.question === 'What is my name?';
        data = { id: history.length + 1, question: body.question, answer: nameQuestion ? 'Your saved name is Test Student.' : 'Choose exactly five distinct approved titles from your department.\nRank 1 is your first preference.', sources: [{ label: 'FYP application guide', path: '/student/application' }], model: nameQuestion ? 'account-record' : 'gemini-3.5-flash-lite', created_at: new Date().toISOString() };
        history.push(data);
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto(base + '/student/chatbot');
    const input = page.getByRole('textbox', { name: 'Your FYP question' });
    await page.getByRole('button', { name: 'How do I rank my FYP titles?', exact: true }).click();
    assert.equal(await input.inputValue(), 'How do I rank my FYP titles?');
    await input.press('Enter');
    const thinkingDots = page.locator('.qa-thinking-dots');
    await thinkingDots.waitFor();
    assert(await input.isDisabled());
    const dotAnimations = await thinkingDots.locator('span').evaluateAll(dots => dots.map(dot => getComputedStyle(dot).animationName));
    assert.deepEqual(dotAnimations, Array(6).fill('qa-dot-bounce'));
    await page.getByText('Choose exactly five distinct approved titles', { exact: false }).waitFor();
    await thinkingDots.waitFor({ state: 'hidden' });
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
    fs.mkdirSync(screenshots, { recursive: true });
    await page.screenshot({ path: path.join(screenshots, 'desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    assert.equal(await page.getByRole('button', { name: 'Open Q&A Chatbot Agent' }).count(), 0);
    await page.screenshot({ path: path.join(screenshots, 'mobile.png'), fullPage: true });
    ready = false;
    await page.reload();
    await page.getByRole('button', { name: 'Check again' }).waitFor();
    await input.fill('What is my name?');
    await input.press('Enter');
    await page.getByText('Your saved name is Test Student.', { exact: true }).waitFor();
    ready = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Your FYP question"]').disabled);

    const dashboardUrl = base + '/student/dashboard';
    await page.setViewportSize({ width: 1440, height: 1050 });
    const historyRequestsBeforeDashboard = historyRequests;
    await page.goto(dashboardUrl);
    const openChat = page.getByRole('button', { name: 'Open Q&A Chatbot Agent' });
    const closeChat = page.getByRole('button', { name: 'Close Q&A Chatbot Agent' });
    const popup = page.getByRole('dialog', { name: 'Q&A Chatbot Agent' });
    assert.equal(historyRequests, historyRequestsBeforeDashboard);
    assert.equal(await popup.count(), 0);

    await openChat.click();
    await popup.getByText('What happens next?', { exact: true }).waitFor();
    assert.equal(await closeChat.getAttribute('aria-expanded'), 'true');
    assert.equal(page.url(), dashboardUrl);
    assert.equal(await popup.getByText('Suggested questions', { exact: true }).count(), 0);
    assert.equal(await popup.getByText('Answers are AI-generated', { exact: false }).count(), 0);
    assert.equal(await popup.getByText('Records and guidance provided to AI', { exact: true }).count(), 0);
    assert.equal(await popup.getByText('Gemini', { exact: true }).count(), 0);
    const sendQuestion = popup.getByRole('button', { name: 'Send question' });
    assert(await sendQuestion.isDisabled());
    await input.fill('Can I propose my own title?');
    await popup.getByRole('button', { name: 'Close conversation' }).click();
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await openChat.getAttribute('aria-expanded'), 'false');
    assert(await openChat.evaluate(button => button === document.activeElement));
    assert.equal(page.url(), dashboardUrl);
    const historyRequestsAfterOpening = historyRequests;

    await openChat.click();
    assert.equal(await input.inputValue(), 'Can I propose my own title?');
    await sendQuestion.click();
    await popup.locator('.chat-bubble.user').getByText('Can I propose my own title?', { exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Your FYP question"]').disabled);
    assert.equal(await popup.locator('.chat-bubble.bot').count(), 4);
    assert.equal(await popup.locator('.qa-sources').count(), 0);
    assert.equal(historyRequests, historyRequestsAfterOpening);
    await page.screenshot({ path: path.join(screenshots, 'popup-desktop.png') });

    await page.setViewportSize({ width: 390, height: 640 });
    const bounds = await popup.boundingBox();
    const buttonBounds = await closeChat.boundingBox();
    assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390);
    assert(bounds.y + bounds.height < buttonBounds.y && buttonBounds.y + buttonBounds.height <= 640);
    await page.screenshot({ path: path.join(screenshots, 'popup-mobile.png') });

    await page.setViewportSize({ width: 640, height: 390 });
    await assertSingleConversationScrollbar(popup);
    fail = true;
    await input.fill('Does the popup still scroll while waiting?');
    await sendQuestion.click();
    await thinkingDots.waitFor();
    await assertSingleConversationScrollbar(popup);
    await popup.getByRole('alert').filter({ hasText: 'Gemini quota reached' }).waitFor();
    await assertSingleConversationScrollbar(popup);

    await input.press('Escape');
    await popup.waitFor({ state: 'hidden' });
    assert(await openChat.evaluate(button => button === document.activeElement));
    assert.equal(page.url(), dashboardUrl);
    assert.deepEqual(errors, []);

    const collaborator = await browser.newPage({ viewport: { width: 390, height: 844 } });
    collaborator.on('pageerror', error => errors.push(error.message));
    const partner = { id: 2, role: 'collaborator', first_name: 'Test', last_name: 'Collaborator' };
    const collaboratorHistory = [];
    await collaborator.addInitScript(user => {
      sessionStorage.setItem('fypAuthToken', 'collaborator-test-token');
      sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
      sessionStorage.setItem('fypAuthRole', user.role);
    }, partner);
    await collaborator.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname;
      let json = [];
      if (endpoint.endsWith('/auth/me')) json = partner;
      if (endpoint.endsWith('/collaborator/progress')) json = { summary: { total_projects: 0, in_progress: 0, completed: 0, not_started: 0 }, projects: [] };
      if (endpoint.endsWith('/chatbot/status')) json = { ready: true };
      if (endpoint.endsWith('/chatbot/history')) json = collaboratorHistory;
      if (endpoint.endsWith('/chatbot/ask')) {
        assert.equal(request.headers().authorization, 'Bearer collaborator-test-token');
        json = {
          id: 10, question: request.postDataJSON().question,
          answer: 'Open Progress Tracking to see your related projects.',
          sources: [{ label: 'Progress Tracking', path: '/collaborator/progress' }],
          created_at: new Date().toISOString(),
        };
        collaboratorHistory.push(json);
      }
      await route.fulfill({ status: 200, json });
    });
    await collaborator.goto(base + '/collaborator/progress');
    const collaboratorLauncher = collaborator.getByRole('button', { name: 'Open Q&A Chatbot Agent' });
    await collaboratorLauncher.click();
    const collaboratorPopup = collaborator.getByRole('dialog', { name: 'Q&A Chatbot Agent' });
    await collaboratorPopup.getByText('Hi! Ask me how to find your related projects', { exact: false }).waitFor();
    await collaboratorPopup.getByRole('textbox', { name: 'Your FYP question' }).fill('How do I check project progress?');
    await collaboratorPopup.getByRole('button', { name: 'Send question' }).click();
    await collaboratorPopup.getByText('Open Progress Tracking to see your related projects.', { exact: true }).waitFor();
    assert.equal(collaborator.url(), base + '/collaborator/progress');
    assert.equal(collaboratorHistory[0].question, 'How do I check project progress?');
    await collaboratorPopup.getByRole('button', { name: 'Close conversation' }).click();
    assert(await collaboratorLauncher.evaluate(button => button === document.activeElement));

    await collaborator.goto(base + '/collaborator/chatbot');
    await collaborator.getByRole('button', { name: 'How do I check project progress?', exact: true }).waitFor();
    await collaborator.getByText('Records and guidance provided to AI').click();
    assert.equal(await collaborator.locator('.qa-sources').getByRole('link', { name: 'Progress Tracking' }).getAttribute('href'), '/collaborator/progress');
    assert.equal(await collaboratorLauncher.count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: student and collaborator Q&A, role-specific guidance, saved history, popup controls, and mobile layout.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
