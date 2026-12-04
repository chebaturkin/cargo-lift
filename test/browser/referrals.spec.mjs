import { expect, test } from '@playwright/test';
import { BOT, createReferralStore } from '../support/referral-store.mjs';
import { DEFAULT_ROUTE } from '../../tgcloud/lib/game/routes.js';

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
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  for (let box = 1; box <= 6; box++) {
    await drop.click();
    await expect(page.getByRole('main')).toHaveAttribute('data-box', String(box));
    if (box === 1) await expect.poll(() => calls.filter(({ query }) => query.action === 'open').length).toBe(1);
    store.advance(6_750);
    await page.clock.runFor(6_750);
  }
  await expect(page.getByRole('heading', { name: 'Рейс окончен' })).toBeVisible();
  await expect.poll(() => calls.find(({ query }) => query.action === 'finish')?.result).toBeDefined();
  return calls.find(({ query }) => query.action === 'finish').result;
}

test('the official Telegram SDK compares an invited route and retries a lost reply once', async ({ context, browser }) => {
  const store = createReferralStore();
  const friendContext = await browser.newContext();
  try {
    const owner = await openMiniApp(context, store, 1);
    const first = await playRoute(owner, store);
    await owner.page.getByRole('button', { name: 'Пригласить на этот рейс' }).click();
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
    await expect(guest.page.locator('#comparison')).toContainText(`у друга ${first.result.delivered} из 6`);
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
