import { Page, expect, test } from '@playwright/test';

import { type Server, createServer } from 'node:http';

// Two made-up sites on one small server on this laptop: one allowed to show the chat
// (EMBED_ORIGINS in apps/web/.env.test), one not. A real server, because Chrome refuses
// a page Playwright serves itself (it counts as public) any script from localhost.
const PORT = 3199;
const ALLOWED = `http://widget-host.localhost:${PORT}`;
const OTHER = `http://other-site.localhost:${PORT}`;

let site: Server;

// One worker for this file, so the server's port is opened once
test.describe.configure({ mode: 'default' });

test.beforeAll(({ baseURL }) => {
  const widget = new URL('/assets/widget.js', baseURL).href;

  // The page's lang comes from the path, /bn for a Bangla page
  site = createServer((request, response) => {
    const lang = request.url === '/bn' ? 'bn' : 'en';

    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(
      `<!doctype html><html lang="${lang}"><body><h1>Metropolitan University</h1><script src="${widget}" defer></script></body></html>`,
    );
  }).listen(PORT);
});

test.afterAll(() => {
  site.close();
});

/** A host page with the one line the university's IT would add. */
async function openSite(page: Page, origin: string, lang = 'en') {
  await page.goto(`${origin}/${lang === 'bn' ? 'bn' : ''}`);
}

test.describe('Ask MU on another website', () => {
  test('an allowed site opens the chat, gets an answer, and closes it', async ({
    page,
  }) => {
    await openSite(page, ALLOWED);

    const button = page.getByRole('button', { name: 'Ask MU a question' });
    const chat = page.frameLocator('iframe[title="Ask MU chat"]');

    // Nothing of the chat loads until someone asks for it
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('iframe')).toHaveCount(0);

    await button.click();

    await expect(
      page.getByRole('button', { name: 'Close Ask MU' }),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(chat.getByTestId('chat-example')).toHaveCount(6);

    // Guests only inside the widget: the bar offers the full app, not an account
    await expect(chat.getByTestId('chat-open-full')).toHaveAttribute(
      'target',
      '_blank',
    );

    // Answered or not, a teacher count links to the Directory, a page of the app
    await chat.getByTestId('chat-input').fill('How many teachers in CSE?');
    await chat.getByTestId('chat-send').click();
    await expect(chat.getByTestId('chat-reply')).toHaveCount(1);

    // That page opens in a new tab; the iframe keeps the chat
    const opened = page.context().waitForEvent('page');

    await chat
      .locator('[data-test="chat-reply"] a[href*="/directory"]')
      .first()
      .click();

    await expect(await opened).toHaveURL(/\/directory/);
    await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed$/);
    await expect(chat.getByTestId('chat-reply')).toHaveCount(1);

    await page.getByRole('button', { name: 'Close Ask MU' }).click();

    await expect(page.locator('iframe')).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('a Bangla page gets the Bangla chat, and the full app opens in a new tab', async ({
    page,
  }) => {
    await openSite(page, ALLOWED, 'bn');

    await page.getByRole('button', { name: 'Ask MU-কে প্রশ্ন করুন' }).click();

    const chat = page.frameLocator('iframe[title="Ask MU চ্যাট"]');

    await expect(chat.locator('html')).toHaveAttribute('lang', 'bn');

    const opened = page.context().waitForEvent('page');

    await chat.getByTestId('chat-open-full').click();

    await expect(await opened).toHaveURL(/\/bn\/chat$/);
  });

  // The iframe gets no language cookie, so a guess from the browser once overruled both
  // the English page and the EN switch
  test('a browser set to Bangla keeps the page language, and the switch works both ways', async ({
    browser,
  }) => {
    const context = await browser.newContext({ locale: 'bn-BD' });
    const page = await context.newPage();

    await openSite(page, ALLOWED);
    await page.getByRole('button', { name: 'Ask MU a question' }).click();

    const chat = page.frameLocator('iframe');
    const html = chat.locator('html');

    await expect(html).toHaveAttribute('lang', 'en');

    await chat.getByRole('button', { name: 'বাং' }).click();
    await expect(html).toHaveAttribute('lang', 'bn');

    await chat.getByRole('button', { name: 'EN' }).click();
    await expect(html).toHaveAttribute('lang', 'en');

    await context.close();
  });

  // Live, the chat took 3.3 s from the click until React held the box, and a question
  // typed sooner stayed in the box with Send off for good
  test('a question typed before the chat finished loading can be sent', async ({
    page,
  }) => {
    // Scripts only: a slow stylesheet would hold back the box itself
    await page.route('**/_next/static/chunks/*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });

    await openSite(page, ALLOWED);
    await page.getByRole('button', { name: 'Ask MU a question' }).click();

    const chat = page.frameLocator('iframe');

    await chat.getByTestId('chat-input').pressSequentially('fees');

    await expect(chat.getByTestId('chat-send')).toBeEnabled();
  });

  test('only the chat may be framed, and only by the listed sites', async ({
    page,
    request,
  }) => {
    const embed = await request.get('/embed');
    const chatPage = await request.get('/chat');

    expect(embed.headers()['content-security-policy']).toContain(
      `frame-ancestors ${ALLOWED};`,
    );
    expect(embed.headers()['x-frame-options']).toBeUndefined();
    expect(chatPage.headers()['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    );
    expect(chatPage.headers()['x-frame-options']).toBe('SAMEORIGIN');

    // Another site gets the button, but the browser refuses to show the chat in it
    const refused = page.waitForEvent('console', (message) =>
      message.text().includes('frame-ancestors'),
    );

    await openSite(page, OTHER);
    await page.getByRole('button', { name: 'Ask MU a question' }).click();

    await refused;
    await expect(
      page.frameLocator('iframe').getByTestId('chat-input'),
    ).toHaveCount(0);
  });
});
