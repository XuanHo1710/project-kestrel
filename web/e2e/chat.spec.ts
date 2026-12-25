/**
 * Browser tests of the scroll rules. They need the running app (BASE_URL) and its database
 * (DATABASE_URL), which is where the long conversations come from.
 */
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { Client } from 'pg';

const TOTAL = 300;
const db = new Client(process.env.DATABASE_URL ?? 'postgres://kestrel:kestrel@localhost:5432/kestrel');
test.beforeAll(() => db.connect());
test.afterAll(() => db.end());

/** Opens the app as a new visitor who already has a conversation of `count` messages. */
async function openWith(page: Page, count: number) {
  const client = randomUUID();
  const id = randomUUID();
  await db.query(`INSERT INTO conversations (id, client_id, title) VALUES ($1, $2, 'Hội thoại dài')`, [id, client]);
  await db.query(
    `INSERT INTO messages (conversation_id, role, content, created_at)
     SELECT $1, CASE WHEN n % 2 = 1 THEN 'user' ELSE 'assistant' END,
            'tin số ' || n || '. ' || repeat('nội dung ', (n * 7) % 60 + 1), now() - ($2::int - n) * interval '10 min'
     FROM generate_series(1, $2::int) n ORDER BY n`,
    [id, count],
  );
  await page.addInitScript((c) => localStorage.setItem('kestrel.client', c), client);
  await page.goto(`/#/c/${id}`);
  return id;
}

const viewport = (page: Page) => page.locator('.viewport');
const toEnd = (page: Page) => viewport(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
const top = (page: Page) => viewport(page).evaluate((el) => el.scrollTop);
const numbers = (page: Page) =>
  page.locator('[data-message]').evaluateAll((els) =>
    els.map((el) => Number(el.textContent!.match(/tin số (\d+)/)?.[1])).filter(Boolean),
  );
const expectUnbroken = (n: number[]) => expect(n).toEqual(n.map((_, i) => n[0] + i));
const ask = async (page: Page, text: string) => {
  await page.locator('textarea').fill(text);
  await page.keyboard.press('Enter');
};
const paragraph = (page: Page, text: string) => page.locator('.answer p').filter({ hasText: text });
const startSign = (page: Page) => page.getByRole('button', { name: 'Lên đầu cuộc trò chuyện' });
const endSign = (page: Page) => page.getByRole('button', { name: /^Xuống/ });

/**
 * Scrolls by wheel and checks on every frame that the text under the reader moves only by what
 * they scrolled: a page added above must not push it.
 */
async function wheelAndWatch(page: Page, deltaY: number, times: number) {
  await viewport(page).hover();
  await page.evaluate(() => {
    const w = window as any;
    w.worst = 0;
    w.watching = true;
    let last = new Map<Element, number>();
    const step = () => {
      const seen = new Map<Element, number>();
      for (const m of document.querySelectorAll('[data-message]')) {
        const r = m.getBoundingClientRect();
        if (r.bottom > 0 && r.top < innerHeight) seen.set(m, r.top);
      }
      for (const [m, y] of seen) if (last.has(m)) w.worst = Math.max(w.worst, Math.abs(y - last.get(m)!));
      last = seen;
      if (w.watching) requestAnimationFrame(step);
    };
    step();
  });
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    (window as any).watching = false;
    return (window as any).worst as number;
  });
}

test('end: opens at the last message', async ({ page }) => {
  await openWith(page, TOTAL);
  await expect(page.getByText(`tin số ${TOTAL}.`)).toBeInViewport();
  expect(await toEnd(page)).toBeLessThan(2);
  await expect(endSign(page)).toBeHidden();
});

test('top: older pages load without moving what is being read, and the window stays bounded', async ({ page }) => {
  await openWith(page, TOTAL);
  await expect(page.getByText(`tin số ${TOTAL}.`)).toBeInViewport();
  const worst = await wheelAndWatch(page, -300, 120);
  expect(worst).toBeLessThanOrEqual(605); // Two wheel steps in one frame at most.
  const n = await numbers(page);
  expectUnbroken(n);
  expect(n.length).toBeLessThanOrEqual(120);
  expect(n.at(-1)).toBeLessThan(TOTAL);

  // And back down: the messages let go of are fetched again.
  await wheelAndWatch(page, 700, 90);
  await expect(page.getByText(`tin số ${TOTAL}.`)).toBeInViewport();
  expectUnbroken(await numbers(page));
});

test('arrow up goes to the very first message, then scrolling down continues from there', async ({ page }) => {
  await openWith(page, TOTAL);
  await startSign(page).click();
  await expect(page.getByText('tin số 1.', { exact: false }).first()).toBeInViewport();
  await expect(page.getByText('Bắt đầu cuộc trò chuyện')).toBeVisible();
  expect(await top(page)).toBe(0);
  await expect(startSign(page)).toBeHidden();
  await wheelAndWatch(page, 500, 20);
  const n = await numbers(page);
  expect(n[0]).toBe(1);
  expect(n.length).toBeGreaterThan(40);
  expectUnbroken(n);

  await endSign(page).click();
  await expect(page.getByText(`tin số ${TOTAL}.`)).toBeInViewport();
  expect(await toEnd(page)).toBeLessThan(2);
});

test('middle: a search result opens in place, with pages on both sides', async ({ page }) => {
  await openWith(page, TOTAL);
  await page.getByRole('button', { name: 'Tìm trong cuộc trò chuyện' }).click();
  await page.getByPlaceholder('Tìm trong cuộc trò chuyện').fill('tin so 150');
  await page.locator('.search li button').first().click();
  const target = page.getByText('tin số 150.');
  await expect(target).toBeInViewport();
  await page.waitForTimeout(400);
  await expect(target).toBeInViewport();
  const n = await numbers(page);
  expectUnbroken(n);
  expect(n[0]).toBeGreaterThan(1);
  expect(n.at(-1)).toBeLessThan(TOTAL);
  await expect(startSign(page)).toBeVisible();
  await expect(endSign(page)).toBeVisible();
});

test('middle: asking from the history goes to the end first', async ({ page }) => {
  await openWith(page, TOTAL);
  await startSign(page).click();
  await expect(page.getByText('Bắt đầu cuộc trò chuyện')).toBeVisible();
  await ask(page, 'câu hỏi mới');
  await expect(page.locator('.message.user').last()).toContainText('câu hỏi mới');
  await expect(page.locator('.citations')).toBeInViewport({ timeout: 15_000 });
  expectUnbroken(await numbers(page));
});

test('streaming: follows the text, lets go when the reader scrolls up, arrow down follows again', async ({ page }) => {
  await openWith(page, 6);
  await ask(page, 'câu trả lời DAI');
  await expect(paragraph(page, 'Đoạn 14:')).toBeVisible();
  expect(await toEnd(page)).toBeLessThan(60);

  await viewport(page).hover();
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(150);
  const before = await top(page);
  await page.waitForTimeout(700);
  expect(await top(page)).toBe(before);
  expect(await toEnd(page)).toBeGreaterThan(300);

  await endSign(page).click();
  await expect(paragraph(page, 'Đoạn 40:')).toBeInViewport({ timeout: 15_000 });
  await expect(page.locator('.progress')).toBeHidden();
  expect(await toEnd(page)).toBeLessThan(2);
});

test('streaming: a finished reply out of sight marks the arrow, once', async ({ page }) => {
  await openWith(page, 20);
  await ask(page, 'YouTube?');
  await page.locator('.progress').waitFor();
  await viewport(page).hover();
  await page.mouse.wheel(0, -900);
  await expect(page.locator('.sign.unseen')).toBeVisible({ timeout: 15_000 });
  await endSign(page).click();
  // The mark goes only once the reader has really arrived.
  await expect.poll(() => toEnd(page)).toBeLessThan(2);
  await page.mouse.wheel(0, -900);
  await expect(endSign(page)).toBeVisible();
  await expect(page.locator('.sign.unseen')).toBeHidden();
});

test('streaming: a reload in the middle picks the reply up again', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'câu trả lời DAI');
  await expect(paragraph(page, 'Đoạn 8:')).toBeVisible();
  await page.reload();
  await expect(page.locator('.progress')).toBeVisible();
  await expect(paragraph(page, 'Đoạn 40:')).toBeInViewport({ timeout: 15_000 });
  await expect(page.locator('.answer')).toHaveCount(1);
  expect((await page.locator('.answer').innerText()).match(/Đoạn \d+:/g)).toEqual(
    Array.from({ length: 40 }, (_, i) => `Đoạn ${i + 1}:`),
  );
});

test('stop keeps the text, and the reply can be written again', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'câu trả lời DAI');
  await expect(paragraph(page, 'Đoạn 5:')).toBeVisible();
  await page.getByRole('button', { name: 'Dừng trả lời' }).click();
  await expect(page.getByText('Đã dừng.')).toBeVisible();
  await expect(paragraph(page, 'Đoạn 5:')).toBeVisible();
  await page.getByRole('button', { name: 'Trả lời lại' }).click();
  await expect(paragraph(page, 'Đoạn 40:')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-message]')).toHaveCount(2);
});

test('offline: the question is kept, also after a reload, and is sent once', async ({ page, context }) => {
  await openWith(page, 4);
  await expect(page.getByText('tin số 4.')).toBeVisible();
  await context.setOffline(true);
  await ask(page, 'gửi khi mất mạng');
  await expect(page.locator('.unsent')).toContainText('Mất kết nối');
  await context.setOffline(false);
  await page.reload();
  await page.getByRole('button', { name: 'Gửi lại' }).click();
  await expect(page.locator('.citations')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.unsent')).toHaveCount(0);
  await expect(page.getByText('gửi khi mất mạng', { exact: true })).toHaveCount(1);
});

test('widget: a reply goes on behind the closed widget, and opening it lands on the end', async ({ page }) => {
  await openWith(page, 20);
  await ask(page, 'YouTube?');
  await page.locator('.progress').waitFor();
  await viewport(page).hover();
  await page.mouse.wheel(0, -900);
  await page.locator('.launcher').click();
  await expect(page.locator('.widget')).toBeHidden();
  await page.getByRole('button', { name: 'có câu trả lời mới' }).click({ timeout: 15_000 });
  await expect(page.locator('.citations')).toBeInViewport();
  expect(await toEnd(page)).toBeLessThan(2);
  await expect(page.locator('.launcher.news')).toHaveCount(0);
});

test('widget: enlarging and shrinking keeps the end in view', async ({ page }) => {
  await openWith(page, 60);
  await expect(page.getByText('tin số 60.')).toBeInViewport();
  for (const name of ['Phóng to', 'Thu nhỏ']) {
    await page.getByRole('button', { name }).click();
    await page.waitForTimeout(300);
    await expect(page.getByText('tin số 60.')).toBeInViewport();
    expect(await toEnd(page)).toBeLessThan(2);
  }
});

test('older page fails: a retry button, no endless requests', async ({ page }) => {
  let blocked = 0;
  await page.route('**/messages?*before=*', (route) => (blocked++, route.abort()));
  await openWith(page, 80);
  await viewport(page).hover();
  await page.mouse.wheel(0, -5000);
  await expect(page.getByText('Không tải được tin nhắn.')).toBeVisible();
  await page.waitForTimeout(500);
  expect(blocked).toBe(1);
  await page.unroute('**/messages?*before=*');
  await page.locator('.page-edge button').click();
  await expect.poll(async () => (await numbers(page)).length).toBeGreaterThan(20);
});

test('typing: Enter while composing does not send, and drafts survive a reload', async ({ page }) => {
  await page.goto('/');
  const box = page.locator('textarea');
  await box.fill('tiếng Việ');
  await box.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(page.locator('[data-message]')).toHaveCount(0);
  await page.reload();
  // A draft belongs to its conversation, and an unsent one starts anew.
  await expect(box).toHaveValue('');
  await ask(page, 'YouTube?');
  await box.fill('nháp');
  await page.reload();
  await expect(box).toHaveValue('nháp');
});
