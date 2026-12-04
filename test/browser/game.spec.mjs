import { expect, test } from '@playwright/test';
import { DEFAULT_ROUTE, getRoute } from '../../tgcloud/lib/game/routes.js';
import { replay } from '../../tgcloud/lib/game/simulation.js';

test('one tap starts the route, all six parcels resolve and one tap rematches immediately', async ({ page, browserName }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const game = page.getByRole('main');
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  await expect(page.getByRole('heading', { name: 'Drop Duty' })).toBeVisible();
  await expect(game).toHaveAttribute('data-phase', 'aim');

  for (let box = 1; box <= 6; box++) {
    await expect(drop).toBeEnabled({ timeout: 12_000 });
    if (browserName === 'webkit') await drop.tap();
    else await drop.click();
    await expect(game).toHaveAttribute('data-box', String(box));
  }

  await expect(page.getByRole('heading', { name: 'Рейс окончен' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('list', { name: 'Посылки рейса' }).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button', { name: 'Переиграть' }).click();
  await expect(game).toHaveAttribute('data-box', '0');
  await expect(drop).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Telegram challenge submits the browser trace and shows the confirmed comparison', async ({ page }) => {
  const calls = [];
  const ownerResult = { delivered: 6, integrity: 600 };
  const token = 'lift_000000000000000000000001';
  await page.exposeFunction('liftTestEndpoint', query => {
    calls.push(query);
    if (query.action === 'lookup') return { route: DEFAULT_ROUTE, ruleset: 1, ownerResult, own: false };
    if (query.action === 'open') return { runId: '000000000000000000000002' };
    if (query.action === 'finish') return { runId: query.runId, result: replay(getRoute(DEFAULT_ROUTE), query.trace), comparison: ownerResult };
    return { code: token, url: `https://t.me/CargoLiftExampleBot?startapp=${token}` };
  });
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.Telegram={WebApp:{initData:'test-fixture',initDataUnsafe:{start_param:${JSON.stringify(token)},user:{id:2}},
      openTelegramLink(url){window.liftSharePayload=url},
      Serverless:{call(name,query,callback){window.liftTestEndpoint(query).then(value=>callback(null,value))}}}};`
  }));
  await page.clock.install();
  await page.goto('/');
  await expect(page.getByText('Друг доставил 6 из 6. Попробуй этот рейс')).toBeVisible();
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  for (let box = 1; box <= 6; box++) {
    await drop.click();
    await page.clock.runFor(6_750);
  }
  await expect(page.locator('#comparison')).toHaveText(/у друга 6 из 6|У друга 600 из 600/);
  expect(calls.map(call => call.action)).toEqual(['lookup', 'open', 'finish']);
  expect(calls[1].route).toBe(DEFAULT_ROUTE);
  expect(calls[2].trace).toHaveLength(6);
  await page.getByRole('button', { name: 'Вызвать друга' }).click();
  const invite = `https://t.me/CargoLiftExampleBot?startapp=${token}`;
  await expect(page.getByRole('textbox', { name: 'Ссылка на рейс' })).toHaveValue(invite);
  await expect(page.getByRole('button', { name: 'Проверить ответ друга' })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить' }).click();
  const payload = new URL(await page.evaluate(() => window.liftSharePayload));
  const result = replay(getRoute(DEFAULT_ROUTE), calls[2].trace);
  expect(payload.searchParams.get('url')).toBe(invite);
  expect(payload.searchParams.get('text')).toContain(`Тот же рейс в Drop Duty. У меня ${result.delivered}/6`);
});

test('a confirmed comparison explains when parcel condition breaks a delivery tie', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 525 });
  const ownerResult = { delivered: 4, integrity: 360 };
  await page.exposeFunction('liftTestEndpoint', query => {
    if (query.action === 'lookup') return { route: DEFAULT_ROUTE, ruleset: 1, ownerResult, own: false };
    if (query.action === 'open') return { runId: '000000000000000000000002' };
    return { runId: query.runId, result: { delivered: 4, integrity: 370 }, comparison: ownerResult };
  });
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.Telegram={WebApp:{initData:'test-fixture',initDataUnsafe:{start_param:'lift_000000000000000000000001',user:{id:2}},
      Serverless:{call(name,query,callback){window.liftTestEndpoint(query).then(value=>callback(null,value))}}}};`
  }));
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(() => {
    for (const [side, length] of Object.entries({ top: 44, bottom: 28, left: 18, right: 18 })) {
      document.documentElement.style.setProperty(`--tg-content-safe-area-inset-${side}`, `${length}px`);
    }
  });
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  for (let box = 1; box <= 6; box++) {
    await drop.click();
    await page.clock.runFor(6_750);
  }
  const comparison = page.locator('#comparison');
  await expect(comparison).toHaveText('Ты впереди по сохранности. У друга 360 из 400');
  await expect(page.locator('#delivered')).toBeInViewport({ ratio: 1 });
  await expect(comparison).toBeInViewport({ ratio: 1 });
});

test('the owner can reopen a challenge and see the original comparison before playing again', async ({ page }) => {
  const calls = [];
  await page.exposeFunction('liftTestEndpoint', query => {
    calls.push(query.action);
    return { route: DEFAULT_ROUTE, ruleset: 1, own: true, ownerResult: { delivered: 6, integrity: 600 }, friendResult: { delivered: 4, integrity: 342 } };
  });
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.Telegram={WebApp:{initData:'test-fixture',initDataUnsafe:{start_param:'lift_000000000000000000000001',user:{id:1}},
      Serverless:{call(name,query,callback){window.liftTestEndpoint(query).then(value=>callback(null,value))}}}};`
  }));
  await page.goto('/');
  await expect(page.getByText('Твой результат 6/6, у друга 4/6')).toBeVisible();
  expect(calls).toEqual(['lookup']);
});

test('a short webview can copy the same route through a selectable field when clipboard access fails', async ({ browser, page }) => {
  await page.setViewportSize({ width: 320, height: 525 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('clipboard denied'); } } });
  });
  await page.clock.install();
  await page.goto('/');
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  await expect(drop).toBeInViewport({ ratio: 1 });
  for (let box = 1; box <= 6; box++) {
    await drop.click();
    await page.clock.runFor(6_750);
  }
  await expect(page.getByRole('button', { name: 'Переиграть' })).toBeVisible();
  const score = await page.locator('#delivered').innerText();
  await expect(page.locator('#challenge-target')).toHaveText(`Те же посылки. Твой счёт ${score}/6`);
  await page.getByRole('button', { name: 'Вызвать друга' }).click();
  const field = page.getByRole('textbox', { name: 'Ссылка на рейс' });
  await expect(field).toBeVisible();
  await expect(page.locator('#share-status')).toHaveText('У друга будут те же посылки. Сравните результаты');
  await page.getByRole('button', { name: 'Копировать' }).click();
  await expect(page.getByText('Выдели и скопируй ссылку из поля')).toBeVisible();
  const url = await field.inputValue();
  expect(new URL(url).searchParams.get('route')).toBe('morning-1');

  const guest = await browser.newContext();
  try {
    const shared = await guest.newPage();
    await shared.goto(url);
    await expect(shared.getByText('Утренний рейс')).toBeVisible();
    await expect(shared.getByRole('button', { name: 'Сбросить посылку' })).toBeEnabled();
  } finally {
    await guest.close();
  }
});
