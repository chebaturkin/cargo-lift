import { expect, test } from '@playwright/test';
import { waitForCarriage } from '../support/browser-aim.mjs';

const targets = [-60, 18, -47, 5, -45, -18];

test('the preview leaves the carriage rail clear on a 320 by 425 screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 425 });
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/');
  const cue = page.locator('#aim-cue');
  await expect(cue).toBeVisible();
  const shaft = await page.locator('#shaft').boundingBox();
  const badge = await cue.boundingBox();
  expect(badge.y).toBeGreaterThan(shaft.y + shaft.height * .25);
  expect(badge.y + badge.height).toBeLessThan(shaft.y + shaft.height);
  const drop = await page.getByRole('button', { name: 'Сбросить посылку' }).boundingBox();
  expect(drop.y + drop.height).toBeLessThan(425);
});

async function playFrom(page, positions) {
  for (const target of positions) {
    const drop = await waitForCarriage(page, target);
    await drop.dispatchEvent('click');
    await page.clock.runFor(45);
  }
  await page.clock.runFor(7_000);
}

test('after unloading the live cue distinguishes adding to the heavy side from balancing it, then the same route can improve', async ({ page }) => {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.setViewportSize({ width: 320, height: 525 });
  await page.clock.install();
  await page.goto('/');
  await page.clock.pauseAt(new Date(Date.now() + 150));
  await expect(page.locator('#aim-cue')).toBeVisible({ timeout: 1_000 });
  for (const target of targets.slice(0, 2)) {
    const drop = await waitForCarriage(page, target);
    await drop.dispatchEvent('click');
    await page.clock.runFor(45);
  }
  const riskyDrop = await waitForCarriage(page, 66);
  await expect(page.locator('#instruction')).toHaveText('Груз справа. Добавь слева');
  await expect(page.locator('#aim-cue')).toHaveText('Крен вправо');
  await riskyDrop.dispatchEvent('click');
  await page.clock.runFor(45);
  const fourth = await waitForCarriage(page, targets[3]);
  await fourth.dispatchEvent('click');
  for (let frame = 0; frame < 120 && !(await page.locator('#instruction').innerText()).includes('соскользнул'); frame++) {
    await page.clock.runFor(45);
  }
  await expect(page.locator('#instruction')).toHaveText('Груз соскользнул вправо');
  await playFrom(page, targets.slice(4));
  await expect(page.locator('#delivered')).toHaveText('3');
  await expect(page.locator('#receipt-tip')).toContainText('с другой стороны');

  await page.getByRole('button', { name: 'Ещё раз' }).dispatchEvent('click');
  await expect(page.locator('#route-name')).toHaveText('Утренний рейс');
  for (const target of targets.slice(0, 2)) {
    const drop = await waitForCarriage(page, target);
    await drop.dispatchEvent('click');
    await page.clock.runFor(45);
  }
  const balancedDrop = await waitForCarriage(page, targets[2]);
  await expect(page.locator('#aim-cue')).toHaveText('Баланс');
  await balancedDrop.dispatchEvent('click');
  await page.clock.runFor(45);
  await playFrom(page, targets.slice(3));
  await expect(page.locator('#delivered')).toHaveText('6');
  await expect(page.locator('#personal-result')).toHaveText('Новый лучший рейс · было 3 из 6');

  const next = page.getByRole('button', { name: 'Рейс потяжелее' });
  await expect(next).toBeVisible();
  await next.dispatchEvent('click');
  await expect(page.locator('#route-name')).toHaveText('Тяжёлый рейс');
  await expect(page.locator('#next-label')).toHaveText('Хрупкая посылка · 2 этаж');
  await expect(page.getByRole('button', { name: 'Сбросить посылку' })).toBeEnabled();
  const fragile = await waitForCarriage(page, 0);
  await fragile.dispatchEvent('click');
  await page.clock.runFor(45);
  await waitForCarriage(page, 0);
  await expect(page.locator('#aim-cue')).toHaveText('На хрупкую');
  await expect(page.locator('#instruction')).toHaveText('Положи рядом с хрупкой');
});

async function replayEvents({ modules, routeId, trace }) {
  const { getRoute } = await import(new URL('routes.js', modules).href);
  const { createRun, replay, step } = await import(new URL('simulation.js', modules).href);
  const route = getRoute(routeId);
  const result = replay(route, trace);
  const run = createRun(route);
  const drops = new Set(trace);
  const events = [];
  for (let tick = 0; tick < result.durationTicks; tick++) {
    events.push(...step(run, drops.has(tick)).map(event => ({ tick, ...event })));
  }
  return { result, events };
}

test('distributed browser modules replay both routes with identical events and scores to Node', async ({ page }) => {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/');
  const cases = [
    { routeId: 'morning-1', trace: [190, 326, 743, 811, 1245, 1329] },
    { routeId: 'morning-1', trace: [190, 326, 779, 847, 1281, 1365] },
    { routeId: 'rush-2', trace: [190, 326, 778, 846, 1280, 1364] }
  ];
  for (const fixture of cases) {
    const node = await replayEvents({ ...fixture, modules: new URL('../../tgcloud/lib/game/', import.meta.url).href });
    const browser = await page.evaluate(replayEvents, { ...fixture, modules: new URL('./game/', page.url()).href });
    expect(browser).toEqual(node);
    expect(browser.events.filter(event => event.kind === 'arrival').map(event => event.floor)).toEqual([2, 4, 7]);
  }
});
