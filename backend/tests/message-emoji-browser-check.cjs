// All requests are mocked: sending here never contacts another user or changes live chats.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || 'C:/Users/LOW EN DONG/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const port = Number(process.env.EMOJI_CHECK_PORT || 5225);
const base = `http://127.0.0.1:${port}`;
const output = process.env.EMOJI_CHECK_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'fyp-message-emoji-'));

(async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  const errors = [], sends = [];
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Preview timeout; run npm run build first.')), 10000);
      server.stdout.on('data', data => { if (data.toString().includes(base)) { clearTimeout(timer); resolve(); } });
      server.once('error', reject);
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function pageFor(role, options = {}) {
      const user = { id: 7, role, first_name: 'Emoji', last_name: 'Tester' };
      const conversations = [
        { id: 1, display_name: 'Student One', display_role: 'Student', display_email: 'student@test.local', last_message: '', unread_count: 0 },
        { id: 2, display_name: 'Student Two', display_role: 'Student', display_email: 'other@test.local', last_message: '', unread_count: 0 },
      ];
      const messages = [];
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
      await context.addInitScript(user => {
        sessionStorage.setItem('fypAuthToken', 'emoji-check');
        sessionStorage.setItem('fypAuthUser', JSON.stringify(user));
        sessionStorage.setItem('fypAuthRole', user.role);
      }, user);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', async route => {
        const request = route.request(), pathname = new URL(request.url()).pathname;
        let body = [];
        if (pathname.endsWith('/auth/me')) body = user;
        else if (pathname.endsWith('/messages/unread-count')) body = { unread_count: 0 };
        else if (pathname.endsWith('/messages/conversations')) body = conversations;
        else if (/\/messages\/conversations\/\d+\/messages$/.test(pathname)) {
          if (request.method() === 'POST') {
            const payload = request.postDataJSON();
            sends.push(payload.body);
            messages.push({ id: messages.length + 1, body: payload.body, created_at: new Date().toISOString(), sender: { id: user.id, full_name: 'Emoji Tester' }, attachments: [], read_by_count: 0 });
            body = messages.at(-1);
          } else body = pathname.includes('/1/') ? messages : [];
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.goto(`${base}/${role}/messages`, { waitUntil: 'networkidle' });
      await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
      return page;
    }

    const page = await pageFor('lecturer');
    const trigger = page.getByRole('button', { name: 'Choose emoji', exact: true });
    const input = page.getByRole('textbox', { name: 'Message', exact: true });
    const picker = page.getByRole('dialog', { name: 'Emoji picker', exact: true });
    const search = picker.getByRole('searchbox', { name: 'Search emojis', exact: true });
    async function valueIs(expected) { await page.waitForFunction(expected => document.querySelector('input[aria-label="Message"]').value === expected, expected); }
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert((await picker.locator('.message-emoji-grid button').count()) > 80);
    assert.equal(await input.inputValue(), '', 'Opening the picker must not insert or send an emoji.');
    await search.press('Escape');
    await picker.waitFor({ state: 'detached' });
    assert(await trigger.evaluate(el => el === document.activeElement));

    await input.fill('Hello there');
    await input.evaluate(el => el.setSelectionRange(6, 6));
    await trigger.click();
    await search.fill('party popper');
    await search.press('Enter');
    assert.equal(sends.length, 0, 'Searching must not send a message.');
    await picker.getByRole('button', { name: 'Party popper', exact: true }).click();
    await valueIs('Hello 🎉there');
    assert(await picker.isVisible(), 'Keep the picker open for multiple selections.');
    await picker.getByRole('button', { name: 'Party popper', exact: true }).click();
    await valueIs('Hello 🎉🎉there');

    await input.fill('Say hello now');
    await input.evaluate(el => el.setSelectionRange(4, 9));
    await search.fill('thumbs up');
    await picker.getByRole('button', { name: 'Thumbs up', exact: true }).click();
    await valueIs('Say 👍 now');
    await search.fill('no-such-emoji-search');
    await picker.getByRole('status').getByText('No emojis found. Try another search.', { exact: true }).waitFor();
    await picker.getByRole('button', { name: 'Food & drink', exact: true }).click();
    assert.equal(await search.inputValue(), '', 'Category selection clears the search.');
    await picker.getByRole('button', { name: 'Pizza', exact: true }).click();
    await valueIs('Say 👍🍕 now');
    await picker.getByRole('button', { name: 'Recently used', exact: true }).click();
    assert.deepEqual(await picker.locator('.message-emoji-grid button').evaluateAll(buttons => buttons.map(button => button.textContent)), ['🍕', '👍', '🎉']);
    assert.equal(sends.length, 0);
    await page.screenshot({ path: path.join(output, 'emoji-recent-desktop.png'), fullPage: true });
    await input.click();
    await picker.waitFor({ state: 'detached' });
    await trigger.click();
    await trigger.click();
    await picker.waitFor({ state: 'detached' });
    await trigger.click();
    await picker.getByRole('button', { name: 'Close emoji picker', exact: true }).click();
    await picker.waitFor({ state: 'detached' });

    await page.reload({ waitUntil: 'networkidle' });
    await trigger.click();
    await picker.getByRole('button', { name: 'Pizza', exact: true }).waitFor();
    await picker.getByRole('button', { name: 'Smileys & emotion', exact: true }).click();
    const firstEmoji = picker.getByRole('button', { name: 'Grinning face', exact: true });
    await firstEmoji.focus();
    await firstEmoji.press('ArrowRight');
    await page.keyboard.press('Enter');
    await valueIs('😃');
    assert.equal(sends.length, 0, 'Selecting with the keyboard must not send.');
    await input.press('Enter');
    await page.locator('.bubble-card').getByText('😃', { exact: true }).waitFor();
    await valueIs('');
    await picker.waitFor({ state: 'detached' });
    assert.deepEqual(sends, ['😃'], 'Emoji-only messages use the normal Send action once.');

    await trigger.click();
    await page.getByRole('button').filter({ has: page.getByText('Student Two', { exact: true }) }).click();
    await picker.waitFor({ state: 'detached' });

    const mobile = await pageFor('student', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobile.getByRole('button', { name: 'Choose emoji', exact: true }).click();
    const mobilePicker = mobile.getByRole('dialog', { name: 'Emoji picker', exact: true });
    const bounds = await mobilePicker.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= 391, 'Picker must fit the mobile viewport.');
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Messages must not overflow mobile width.');
    await mobilePicker.getByRole('button', { name: 'Animals & nature', exact: true }).click();
    await mobilePicker.getByRole('button', { name: 'Dog face', exact: true }).click();
    await mobile.waitForFunction(() => document.querySelector('input[aria-label="Message"]').value === '🐶');
    await mobile.screenshot({ path: path.join(output, 'emoji-picker-mobile.png'), fullPage: true });
    await mobile.getByRole('button', { name: 'Send message', exact: true }).click();
    await mobile.locator('.bubble-card').getByText('🐶', { exact: true }).waitFor();

    for (const role of ['coordinator', 'collaborator']) {
      const rolePage = await pageFor(role);
      await rolePage.getByRole('button', { name: 'Choose emoji', exact: true }).click();
      await rolePage.getByRole('dialog', { name: 'Emoji picker', exact: true }).waitFor();
      await rolePage.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, checks: ['picker toggle', 'search and categories', 'caret insertion', 'selection replacement', 'multiple emojis', 'recent emoji persistence', 'outside click and Escape', 'keyboard selection', 'normal emoji-only message sending', 'switching conversations', 'mobile layout', 'all four roles'], mockedSends: sends, screenshots: output }, null, 2));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
