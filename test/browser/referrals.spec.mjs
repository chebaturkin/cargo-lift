import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { BOT, createReferralStore } from '../support/referral-store.mjs';
import { signedLaunch } from '../support/telegram-launch.mjs';
import { CONTRAST_ROUTE, DEFAULT_ROUTE, getRoute } from '../../tgcloud/lib/game/routes.js';
import { replay } from '../../tgcloud/lib/game/simulation.js';
import { createLiftServer } from '../../server/index.mjs';

async function openMiniApp(context, store, player, start = null, { loseFinishReply = false } = {}) {
  const page = await context.newPage();
  const calls = [];
  // Telegram validates real launch parameters in production. This adapter supplies the verified identity locally.
  const data = new URLSearchParams({ user: JSON.stringify({ id: player, first_name: 'Test' }), auth_date: '100', hash: 'local-fixture' });
  if (start) data.set('start_param', start);
  const expectedHeader = `TMA ${Buffer.from(data.toString()).toString('base64')}`;

  await page.route('**/api/lift', async route => {
    expect(route.request().headers().authorization).toBe(expectedHeader);
    const query = route.request().postDataJSON();
    try {
      const result = await store.call(player, query.action, query, start);
      calls.push({ query, result });
      if (query.action === 'finish' && loseFinishReply) {
        loseFinishReply = false;
        await route.abort('internetdisconnected');
        return;
      }
      await route.fulfill({ json: { ok: true, result } });
    } catch (error) {
      await route.fulfill({ status: 400, json: { ok: false, description: error.message, parameters: { code: error.code } } });
    }
  });

  await page.clock.install();
  const hash = new URLSearchParams({ tgWebAppData: data.toString(), tgWebAppVersion: '8.0', tgWebAppPlatform: 'web' });
  await page.goto(`/#${hash}`);
  return { page, calls };
}

async function playRoute({ page, calls }, store) {
  const game = page.getByRole('main');
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  const browserTime = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(browserTime + 2_000);
  try {
    await page.clock.runFor(100);
    for (let box = 1; box <= 6; box++) {
      await expect(drop).toBeEnabled();
      await drop.dispatchEvent('click');
      await page.clock.runFor(100);
      await expect(game).toHaveAttribute('data-box', String(box));
      if (box === 1) await expect.poll(() => calls.filter(({ query }) => query.action === 'open').length).toBe(1);
      store.advance(6_750);
      await page.clock.runFor(6_750);
    }
    await expect(page.getByRole('heading', { name: 'Рейс окончен' })).toBeVisible();
    await expect.poll(() => calls.find(({ query }) => query.action === 'finish')?.result).toBeDefined();
    return calls.find(({ query }) => query.action === 'finish').result;
  } finally {
    await page.clock.resume();
  }
}

function comparisonDetail(result, target) {
  return result.delivered === target.delivered && result.integrity !== target.integrity
    ? `по сохранности. У друга ${target.integrity} из ${target.delivered * 100}`
    : `у друга ${target.delivered} из 6`;
}

test('the official Telegram SDK compares an invited route and retries a lost reply once', async ({ context, browser }) => {
  const store = createReferralStore();
  const friendContext = await browser.newContext();
  try {
    const owner = await openMiniApp(context, store, 1);
    const first = await playRoute(owner, store);
    await owner.page.getByRole('button', { name: 'Вызвать друга' }).click();
    const link = owner.page.getByRole('textbox', { name: 'Ссылка на рейс' });
    await expect(link).toBeVisible();
    const invitation = new URL(await link.inputValue());
    const code = invitation.searchParams.get('startapp');
    expect(invitation.origin).toBe('https://t.me');
    expect(invitation.pathname).toBe(`/${BOT}`);
    expect(code).toMatch(/^lift_[a-f0-9]{24}$/);

    const guest = await openMiniApp(friendContext, store, 2, code, { loseFinishReply: true });
    await expect(guest.page.locator('#instruction')).toHaveText(`Друг доставил ${first.result.delivered} из 6. Попробуй этот рейс`);
    expect(guest.calls[0].result.route).toBe(DEFAULT_ROUTE);
    expect(guest.calls[0].result.ruleset).toBe(1);
    expect((await store.call(1, 'lookup', { code })).activations).toBe(0);

    const response = await playRoute(guest, store);
    expect(response.activated).toBe(true);
    expect(response.comparison).toEqual(first.result);
    expect((await store.call(1, 'lookup', { code })).activations).toBe(1);
    await expect(guest.page.locator('#comparison')).toHaveText('Результат сохранён. Подтверждение ждёт связи');
    await guest.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(guest.page.locator('#comparison')).toContainText(comparisonDetail(response.result, first.result));
    const finishCalls = guest.calls.filter(({ query }) => query.action === 'finish');
    expect(finishCalls).toHaveLength(2);
    expect(finishCalls[1]).toEqual(finishCalls[0]);
    expect((await store.call(1, 'lookup', { code })).activations).toBe(1);

    await owner.page.getByRole('button', { name: 'Проверить ответ друга' }).click();
    await expect(owner.page.locator('#share-status')).toHaveText(`Друг завершил рейс · ${response.result.delivered} из 6`);
  } finally {
    await friendContext.close();
    store.close();
  }
});

async function stubHttpTelegram(page, initData) {
  const initDataUnsafe = Object.fromEntries(new URLSearchParams(initData));
  initDataUnsafe.user = JSON.parse(initDataUnsafe.user);
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.Telegram = { WebApp: ${JSON.stringify({ initData, initDataUnsafe })} };`
  }));
}

async function openHttpMiniApp(context, base, initData, { loseFinishReply = false, routeId } = {}) {
  const page = await context.newPage();
  await stubHttpTelegram(page, initData);
  const calls = [];
  await page.route(`${base}/api/action`, async route => {
    expect(route.request().headers().authorization).toBeUndefined();
    const body = route.request().postDataJSON();
    expect(body.initData).toBe(initData);
    const response = await route.fetch();
    calls.push({ query: { action: body.action, ...body.data }, result: await response.json() });
    if (body.action === 'finish' && loseFinishReply) {
      loseFinishReply = false;
      await route.abort('internetdisconnected');
    } else await route.fulfill({ response });
  });
  await page.clock.install();
  const url = new URL(base);
  if (routeId) url.searchParams.set('route', routeId);
  await page.goto(url.href);
  return { page, calls };
}

test('a shared host mounts the signed Mini App below /lift/ without a separate listener', async ({ page }) => {
  const token = randomBytes(32).toString('hex');
  let now = Date.UTC(2026, 11, 4, 12);
  const lift = createLiftServer({ token, clock: () => now });
  const paths = [];
  const apiCookies = [];
  const host = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    paths.push(pathname);
    if (pathname === '/') {
      return response.writeHead(200, { 'Set-Cookie': 'host_session=fixture; Path=/; HttpOnly' }).end('Shared host');
    }
    if (!pathname.startsWith('/lift/')) return response.writeHead(404).end();
    if (pathname === '/lift/api/action') apiCookies.push(request.headers.cookie);
    request.url = request.url.slice('/lift'.length);
    lift.emit('request', request, response);
  });
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  const origin = `http://127.0.0.1:${host.address().port}`;

  try {
    expect(lift.address()).toBeNull();
    await page.goto(origin);
    const player = 501;
    const rootPendingKey = `cargo-lift:pending:${player}:${'0'.repeat(24)}`;
    const rootPending = JSON.stringify({ added: now, trace: [1, 2, 3, 4, 5, 6] });
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [rootPendingKey, rootPending]);
    await stubHttpTelegram(page, signedLaunch(token, player, now));

    const calls = [];
    page.on('response', async response => {
      if (response.url() !== `${origin}/lift/api/action`) return;
      calls.push({ query: response.request().postDataJSON(), result: await response.json() });
    });
    await page.clock.install({ time: now });
    await page.goto(`${origin}/lift/`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(paths).toEqual(expect.arrayContaining([
      '/lift/style.css', '/lift/app.mjs', '/lift/game/simulation.js', '/lift/assets/ibm-plex-sans-latin-wght-normal.woff2'
    ]));
    await page.getByRole('button', { name: 'Маршруты' }).click();
    await page.getByRole('button', { name: 'Таблица дня' }).click();
    await expect(page.getByText('Подтверждённых рейсов пока нет.')).toBeVisible();
    expect.soft(apiCookies).toEqual([undefined]);
    expect.soft(await page.evaluate(key => localStorage.getItem(key), rootPendingKey)).toBe(rootPending);
    calls.length = 0;

    await page.getByRole('button', { name: 'Начать рейс дня' }).click();
    await playRoute({ page, calls }, { advance: milliseconds => { now += milliseconds; } });
    await page.getByRole('button', { name: 'Таблица этого рейса' }).click();
    await expect(page.locator('#ranking-list li')).toContainText('1. Ты');
    await page.getByRole('button', { name: 'Закрыть' }).click();
    await page.getByRole('button', { name: 'Вызвать друга' }).click();
    await expect(page.getByRole('textbox', { name: 'Ссылка на рейс' })).toHaveValue(/^https:\/\/t\.me\/ParcelLiftBot\?startapp=lift_[a-f0-9]{24}$/);
    await page.getByRole('button', { name: 'Проверить ответ друга' }).click();
    await expect(page.locator('#share-status')).toHaveText('По этой ссылке пока нет завершённого рейса');
    expect(paths).not.toContain('/api/action');
    expect(apiCookies.every(cookie => cookie === undefined)).toBe(true);

    const unsigned = await page.request.post(`${origin}/lift/api/action`, { data: { action: 'leaderboard' } });
    expect(apiCookies.at(-1)).toBe('host_session=fixture');
    expect(unsigned.status()).toBe(401);
    expect(unsigned.headers()['cache-control']).toBe('no-store');
    expect(unsigned.headers()['set-cookie']).toBeUndefined();
    expect(lift.listening).toBe(false);
  } finally {
    await new Promise(resolve => host.close(resolve));
    const closed = once(lift, 'close');
    lift.close();
    await closed;
  }
});

test('signed Telegram previews play the same Node-hosted route across a server restart', async ({ context, browser }) => {
  const temporary = await mkdtemp(new URL('../../.http-browser-test-', import.meta.url));
  const token = randomBytes(32).toString('hex');
  let now = Date.now();
  const options = { token, botUsername: 'ParcelLiftBot', databasePath: join(temporary, 'lift.sqlite'), clock: () => now };
  let server = createLiftServer(options);
  const friendContext = await browser.newContext();
  const advance = milliseconds => { now += milliseconds; };
  const stop = async () => {
    if (!server.listening) return;
    const stopped = once(server, 'close');
    server.close();
    await stopped;
  };
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;
    const owner = await openHttpMiniApp(context, base, signedLaunch(token, 101, now));
    const first = await playRoute(owner, { advance });
    await owner.page.getByRole('button', { name: 'Вызвать друга' }).click();
    const link = owner.page.getByRole('textbox', { name: 'Ссылка на рейс' });
    await expect(link).toBeVisible();
    const invitation = new URL(await link.inputValue());
    expect(invitation.pathname).toBe('/ParcelLiftBot');

    const guest = await openHttpMiniApp(friendContext, base, signedLaunch(token, 202, now, invitation.searchParams.get('startapp')), { loseFinishReply: true });
    await expect(guest.page.locator('#instruction')).toHaveText(`Друг доставил ${first.result.delivered} из 6. Попробуй этот рейс`);
    expect(guest.calls[0].result.route).toBe(DEFAULT_ROUTE);
    expect(guest.calls[0].result.ruleset).toBe(1);
    const response = await playRoute(guest, { advance });
    expect(response.activated).toBe(true);
    expect(response.comparison).toEqual(first.result);
    await expect(guest.page.locator('#comparison')).toHaveText('Результат сохранён. Подтверждение ждёт связи');

    await stop();
    server = createLiftServer(options);
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    await guest.page.getByRole('button', { name: 'Смотреть запись' }).dispatchEvent('click');
    await expect(guest.page.getByRole('main')).toHaveAttribute('data-replay', 'true');
    await guest.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(guest.page.locator('#comparison')).toContainText(comparisonDetail(response.result, first.result));
    await guest.page.getByRole('button', { name: 'Закрыть запись' }).dispatchEvent('click');
    await expect(guest.page.locator('#comparison')).toBeVisible();
    const finishes = guest.calls.filter(({ query }) => query.action === 'finish');
    expect(finishes).toHaveLength(2);
    expect(finishes[1]).toEqual(finishes[0]);

    await owner.page.getByRole('button', { name: 'Проверить ответ друга' }).click();
    await expect(owner.page.locator('#share-status')).toHaveText(`Друг завершил рейс · ${response.result.delivered} из 6`);
    expect(owner.calls.at(-1).result.activations).toBe(1);
  } finally {
    await friendContext.close();
    await stop();
    await rm(temporary, { recursive: true, force: true });
  }
});

test('a Node-hosted invitation restores the contrast route and its rematch counts only once', async ({ context, browser }) => {
  const token = randomBytes(32).toString('hex');
  let now = Date.now();
  const server = createLiftServer({ token, clock: () => now });
  const friendContext = await browser.newContext();
  const advance = milliseconds => { now += milliseconds; };
  const selected = getRoute(CONTRAST_ROUTE);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const owner = await openHttpMiniApp(context, base, signedLaunch(token, 301, now), { routeId: selected.id });
    const first = await playRoute(owner, { advance });
    await owner.page.getByRole('button', { name: 'Вызвать друга' }).click();
    const link = owner.page.getByRole('textbox', { name: 'Ссылка на рейс' });
    await expect(link).toBeVisible();
    const code = new URL(await link.inputValue()).searchParams.get('startapp');

    const guest = await openHttpMiniApp(friendContext, base, signedLaunch(token, 302, now, code));
    await expect(guest.page.locator('#route-name')).toHaveText(selected.name);
    await expect(guest.page.locator('#instruction')).toHaveText(`Друг доставил ${first.result.delivered} из 6. Попробуй этот рейс`);
    expect(guest.calls[0].result).toMatchObject({ route: selected.id, ruleset: selected.ruleset });
    const response = await playRoute(guest, { advance });
    expect(response.activated).toBe(true);
    expect(response.comparison).toEqual(first.result);

    guest.calls.length = 0;
    await guest.page.getByRole('button', { name: 'Переиграть' }).click();
    await expect(guest.page.locator('#route-name')).toHaveText(selected.name);
    const retry = await playRoute(guest, { advance });
    expect(retry.activated).toBe(false);
    expect(retry.comparison).toEqual(first.result);
    expect(guest.calls[0].query.route).toBe(selected.id);
    expect(retry.result).toEqual(replay(selected, guest.calls.find(({ query }) => query.action === 'finish').query.trace));

    await guest.page.getByRole('button', { name: 'Маршруты' }).click();
    await guest.page.getByRole('button', { name: 'Сыграть обычный рейс' }).click();
    await expect(guest.page.getByRole('main')).toHaveAttribute('data-mode', 'campaign');
    guest.calls.length = 0;
    const solo = await playRoute(guest, { advance });
    expect(solo.comparison).toBeNull();
    expect(guest.calls.find(({ query }) => query.action === 'open').query).toMatchObject({ challenge: false });

    await guest.page.getByRole('button', { name: 'Маршруты' }).click();
    await guest.page.getByRole('button', { name: 'Вернуться к вызову' }).click();
    await expect(guest.page.getByRole('main')).toHaveAttribute('data-mode', 'challenge');
    await expect(guest.page.locator('#route-name')).toHaveText(selected.name);
    await expect(guest.page.locator('#instruction')).toHaveText(`Друг доставил ${first.result.delivered} из 6. Попробуй этот рейс`);

    await owner.page.getByRole('button', { name: 'Проверить ответ друга' }).click();
    await expect(owner.page.locator('#share-status')).toContainText('Друг завершил рейс');
    expect(owner.calls.at(-1).result.activations).toBe(1);
  } finally {
    await friendContext.close();
    if (server.listening) {
      const stopped = once(server, 'close');
      server.close();
      await stopped;
    }
  }
});

test('a Telegram preview on a server with no token can play without making API requests', async ({ context }) => {
  const server = createLiftServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const page = await context.newPage();
    const attempted = [];
    page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) attempted.push(request.url()); });
    const initData = signedLaunch(randomBytes(32).toString('hex'), 101, Date.now(), 'lift_000000000000000000000001');
    await stubHttpTelegram(page, initData);
    await page.goto(base);
    const drop = page.getByRole('button', { name: 'Сбросить посылку' });
    await drop.click();
    await expect(page.getByRole('main')).toHaveAttribute('data-box', '1');
    expect(attempted).toEqual([]);
  } finally {
    const stopped = once(server, 'close');
    server.close();
    await stopped;
  }
});
