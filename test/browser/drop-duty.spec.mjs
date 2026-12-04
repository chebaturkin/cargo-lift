import { expect, test } from '@playwright/test';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createLiftServer } from '../../server/index.mjs';
import { signedLaunch } from '../support/telegram-launch.mjs';
import { dropAt } from '../support/browser-aim.mjs';

async function openWeb(page) {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/');
}

test('web opens the starter directly and offers five campaign routes and an honest daily fallback', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 525 });
  await openWeb(page);
  await expect(page.getByRole('heading', { name: 'Drop Duty' })).toBeVisible({ timeout: 1_000 });
  await expect(page.getByRole('button', { name: 'Сбросить посылку' })).toBeEnabled();
  await page.getByRole('button', { name: 'Маршруты' }).click();
  const menu = page.getByRole('dialog', { name: 'Маршруты' });
  await expect(menu.locator('#campaign li')).toHaveCount(5);
  await expect(menu.getByRole('button', { name: 'Утренний рейс' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Тяжёлый рейс' })).toBeDisabled();
  await menu.getByRole('button', { name: 'Таблица дня' }).click();
  await expect(menu.getByText('Таблица доступна при запуске из Telegram.')).toBeVisible();
  await expect(menu.locator('#ranking-list li')).toHaveCount(0);
  await menu.getByRole('button', { name: 'Начать рейс дня' }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#route-name')).toHaveText('Рейс дня');
  await expect(page.getByRole('button', { name: 'Сбросить посылку' })).toBeEnabled();
});

test('a gold run unlocks the next route, survives reload and can be watched without adding a result', async ({ page }) => {
  await page.clock.install();
  await openWeb(page);
  await page.clock.pauseAt(new Date(Date.now() + 150));
  for (const position of [-60, 18, -47, 5, -45, -18]) await dropAt(page, position);
  await page.clock.runFor(7_000);
  await expect(page.locator('#delivered')).toHaveText('6');
  await expect(page.locator('#medal')).toHaveText('Золотая медаль');
  await expect(page.getByRole('button', { name: 'Рейс потяжелее' })).toBeVisible();
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  await page.getByRole('button', { name: 'Смотреть запись' }).dispatchEvent('click');
  await expect(page.getByRole('main')).toHaveAttribute('data-replay', 'true');
  await expect(page.getByRole('button', { name: 'Сбросить посылку' })).toBeHidden();
  await page.clock.runFor(18_000);
  await expect(page.getByRole('main')).toHaveAttribute('data-replay', 'false');
  await expect(page.locator('#delivered')).toHaveText('6');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(saved);
  await page.reload();
  await page.getByRole('button', { name: 'Маршруты' }).dispatchEvent('click');
  const menu = page.getByRole('dialog', { name: 'Маршруты' });
  await expect(menu.getByText('Золото · Рекорд 6/6', { exact: false })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Тяжёлый рейс' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Груз до верхнего этажа' })).toBeDisabled();
});

test('on a short Telegram viewport the routes dialog is reachable and the current route resumes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 425 });
  await page.clock.install();
  await openWeb(page);
  await page.evaluate(() => {
    const root = document.documentElement.style;
    for (const [side, inset] of Object.entries({ top: 40, bottom: 43, left: 18, right: 18 })) {
      root.setProperty(`--tg-safe-area-inset-${side}`, `${inset}px`);
    }
    root.setProperty('--tg-content-safe-area-inset-top', '46px');
  });
  await page.getByRole('button', { name: 'Сбросить посылку' }).dispatchEvent('click');
  await page.clock.runFor(60);
  const game = page.getByRole('main');
  await expect(game).toHaveAttribute('data-box', '1');
  await page.getByRole('button', { name: 'Маршруты' }).dispatchEvent('click');
  const menu = page.getByRole('dialog', { name: 'Маршруты' });
  const bounds = await menu.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(18);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(302);
  expect(bounds.y).toBeGreaterThanOrEqual(86);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(382);
  await expect(menu.getByRole('button', { name: 'Закрыть' })).toBeVisible();
  await menu.getByRole('button', { name: 'Утренний рейс' }).dispatchEvent('click');
  await expect(menu).toBeHidden();
  await expect(game).toHaveAttribute('data-box', '1');
});

test('the earned brass carriage activates only with five gold campaign records', async ({ page }) => {
  await openWeb(page);
  await expect(page.getByRole('main')).toHaveAttribute('data-mastery', 'false');
  await page.evaluate(async () => {
    const { CAMPAIGN } = await import('/game/routes.js');
    const { createProgress } = await import('/game/progress.mjs');
    const progression = createProgress(localStorage);
    for (const route of CAMPAIGN) progression.record(route.id, { delivered: 6, integrity: 550 });
  });
  await page.reload();
  await expect(page.getByRole('main')).toHaveAttribute('data-mastery', 'true');
  await page.getByRole('button', { name: 'Маршруты' }).click();
  await expect(page.getByText('Латунная каретка установлена')).toBeVisible();
});

test('the signed Mini App reads the real daily board and publishes a replay-verified result', async ({ page }) => {
  const token = randomBytes(32).toString('hex');
  let now = Date.UTC(2026, 11, 3, 23, 59);
  const server = createLiftServer({ token, clock: () => now });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const calls = [];
  let releaseFinish;
  let releaseShare;
  const holdFinish = new Promise(resolve => { releaseFinish = resolve; });
  const holdShare = new Promise(resolve => { releaseShare = resolve; });
  try {
    const initData = signedLaunch(token, 169, now);
    await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
      contentType: 'text/javascript',
      body: `window.Telegram={WebApp:{initData:${JSON.stringify(initData)},initDataUnsafe:{user:{id:169}}}}`
    }));
    await page.route('**/api/action', async intercepted => {
      const { action } = intercepted.request().postDataJSON();
      calls.push(action);
      if (action === 'finish') await holdFinish;
      if (action === 'share') await holdShare;
      await intercepted.continue();
    });
    await page.clock.install({ time: now });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const pageTime = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(pageTime + 5_000));
    const menuButton = page.getByRole('button', { name: 'Маршруты' });
    await menuButton.dispatchEvent('click');
    const menu = page.getByRole('dialog', { name: 'Маршруты' });
    await menu.getByRole('button', { name: 'Таблица дня' }).dispatchEvent('click');
    await expect(menu.getByText('Подтверждённых рейсов пока нет.')).toBeVisible();
    await expect(menu.locator('#daily-date')).toHaveAttribute('datetime', '2026-12-03');
    now += 90_000;
    await menu.getByRole('button', { name: 'Начать рейс дня' }).dispatchEvent('click');
    await expect(menu).toBeHidden();
    const drop = page.getByRole('button', { name: 'Сбросить посылку' });
    const finished = page.waitForResponse(response => new URL(response.url()).pathname === '/api/action' &&
      response.request().postDataJSON().action === 'finish' && response.ok());
    expect(await page.locator('main').getAttribute('data-route')).toBe('daily-2026-12-04');
    for (let box = 1; box <= 6; box++) {
      await drop.dispatchEvent('click');
      await page.clock.runFor(80);
      await expect(page.locator('main')).toHaveAttribute('data-box', String(box));
      if (box === 1) await expect.poll(() => calls.filter(action => action === 'open').length).toBe(1);
      now += 7_000;
      await page.clock.runFor(7_000);
    }
    await expect.poll(() => calls.filter(action => action === 'finish').length).toBe(1);
    await page.getByRole('button', { name: 'Таблица этого рейса' }).dispatchEvent('click');
    await expect(menu.getByText('Загружаем результаты с сервера')).toBeVisible();
    expect(calls.filter(action => action === 'leaderboard')).toHaveLength(2);
    releaseFinish();
    await finished;
    await expect(menu.locator('#ranking-list li')).toHaveCount(1);
    await expect(menu.locator('#ranking-list li')).toContainText('1. Ты');
    const delivered = await page.locator('#delivered').textContent();
    await expect(menu.locator('#ranking-list li')).toContainText(`${delivered}/6`);

    await menu.getByRole('button', { name: 'Закрыть' }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Пригласить на этот рейс' }).dispatchEvent('click');
    await expect.poll(() => calls.filter(action => action === 'share').length).toBe(1);
    await menuButton.dispatchEvent('click');
    const shared = page.waitForResponse(response => new URL(response.url()).pathname === '/api/action' &&
      response.request().postDataJSON().action === 'share' && response.ok());
    releaseShare();
    await shared;
    await expect(menu).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Пригласить на рейс' })).toBeHidden();
  } finally {
    releaseFinish();
    releaseShare();
    await new Promise(resolve => server.close(resolve));
  }
});
