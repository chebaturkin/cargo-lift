import { expect, test } from '@playwright/test';
import { dropAt } from '../support/browser-aim.mjs';

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

const dropName = 'Сбросить посылку';

async function openGame(page, { freeze = false } = {}) {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.liftEvents={}; window.Telegram={WebApp:{initData:'test-launch',initDataUnsafe:{user:{id:99}},
      onEvent(name,fn){window.liftEvents[name]=fn;}}};`
  }));
  await page.clock.install();
  if (freeze) await page.clock.pauseAt(new Date(Date.now() + 5_000));
  await page.goto('/');
}

async function waitPhase(page, phase) {
  const game = page.getByRole('main');
  for (let frame = 0; frame < 155; frame++) {
    if (await game.getAttribute('data-phase') === phase) return;
    await page.clock.runFor(45);
  }
  await expect(game).toHaveAttribute('data-phase', phase);
}

const canvasFrame = page => page.locator('#shaft').evaluate(canvas => canvas.toDataURL());

for (const viewport of [{ width: 320, height: 425 }, { width: 390, height: 780 }]) {
  test(`the ${viewport.width}×${viewport.height} first view starts with the shaft and a reachable control panel`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openGame(page);
    const shaft = await page.locator('#shaft').boundingBox();
    const panel = await page.locator('.control-panel').boundingBox();
    expect(shaft.y).toBeLessThan(42);
    expect(shaft.y + shaft.height).toBeLessThanOrEqual(panel.y);
    await expect(page.getByRole('heading', { name: 'Drop Duty' })).toHaveCSS('clip-path', 'inset(50%)');
    await expect(page.locator('.control-panel').getByRole('button', { name: 'Звук' })).toBeVisible();
    await expect(page.locator('.control-panel').getByRole('button', { name: 'Маршруты' })).toBeVisible();
    const drop = page.getByRole('button', { name: dropName });
    await expect(drop).toBeInViewport({ ratio: 1 });
    await drop.tap();
    await expect(page.getByRole('main')).toHaveAttribute('data-box', '1');
  });
}

test('the first missed placement teaches when to wait for the next drop', async ({ page }) => {
  await openGame(page, { freeze: true });
  await dropAt(page, -60);
  await dropAt(page, 137);
  await waitPhase(page, 'settle');
  await expect(page.locator('#instruction')).toHaveText('Мимо. Дождись коробки над настилом');
  await waitPhase(page, 'aim');
  await expect(page.locator('#instruction')).toHaveText('Дождись коробки над настилом');
});

for (const viewport of [{ width: 320, height: 525 }, { width: 390, height: 780 }]) {
  test(`the ${viewport.width}px drop key acts on contact and retains keyboard input`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openGame(page, { freeze: true });
    const game = page.getByRole('main');
    const drop = page.getByRole('button', { name: dropName });
    await page.clock.runFor(96);
    const rect = await drop.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.clock.runFor(34);
    await expect(game).toHaveAttribute('data-box', '1', { timeout: 500 });
    await waitPhase(page, 'aim');
    await page.mouse.up();
    await page.clock.runFor(34);
    await expect(game).toHaveAttribute('data-box', '1');
    await drop.press('Space');
    await page.clock.runFor(34);
    await expect(game).toHaveAttribute('data-box', '2');
  });
}

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the first loss can be reviewed and retried with motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 320, height: 525 });
    await openGame(page, { freeze: true });
    await page.evaluate(() => {
      const style = document.documentElement.style;
      style.setProperty('--tg-content-safe-area-inset-top', '68px');
      style.setProperty('--tg-content-safe-area-inset-bottom', '44px');
      style.setProperty('--tg-content-safe-area-inset-left', '18px');
      style.setProperty('--tg-content-safe-area-inset-right', '18px');
    });
    const shaft = page.locator('#shaft');
    const playHeight = (await shaft.boundingBox()).height;
    for (const target of [-60, 137, -43, 4, -45, -18]) await dropAt(page, target);
    await waitPhase(page, 'finished');
    await page.clock.runFor(300);
    const game = page.getByRole('main');
    const review = page.getByRole('button', { name: 'Посмотреть момент потери' });
    const before = await page.locator('#delivered').textContent();
    const progress = await page.evaluate(() => JSON.stringify(localStorage));
    await expect(review).toBeInViewport({ ratio: 1, timeout: 800 });
    const bounds = await review.boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(525 - 44);
    expect((await shaft.boundingBox()).height).toBe(playHeight);
    await review.press('Enter');
    await expect(game).toHaveAttribute('data-replay', 'true');
    await expect(page.locator('#next-label')).toHaveText('Тяжёлая коробка · 4 этаж');
    await expect(page.locator('#progress-label')).toHaveText('Посылка 2 из 6');
    await expect(page.getByRole('button', { name: 'Закрыть запись' })).toBeFocused();
    await page.clock.runFor(900);
    await expect(page.locator('#instruction')).toHaveText('Мимо настила');
    await page.clock.runFor(450);
    await expect(page.locator('#instruction')).toHaveText('Мимо настила');
    await page.clock.runFor(800);
    await expect(game).toHaveAttribute('data-phase', 'finished');
    await expect(game).toHaveAttribute('data-replay', 'false');
    await expect(page.locator('#delivered')).toHaveText(before);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(progress);
    const again = page.getByRole('button', { name: 'Переиграть' });
    await expect(again).toBeFocused();
    await again.press('Enter');
    await expect(game).toHaveAttribute('data-box', '0');
    await expect(review).toBeHidden();
  });
}

test('real balanced landings build a streak and a missed drop breaks it', async ({ page }) => {
  await openGame(page, { freeze: true });
  const cue = page.locator('#landing-cue');
  await dropAt(page, -25);
  await waitPhase(page, 'settle');
  await expect(cue).toHaveText('Точная посадка');
  await expect(cue).toBeVisible();
  await dropAt(page, 21);
  await waitPhase(page, 'settle');
  await expect(cue).toHaveText('Точная посадка ×2');
  await dropAt(page, 137);
  await waitPhase(page, 'settle');
  await expect(cue).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await dropAt(page, -21);
  await waitPhase(page, 'settle');
  await expect(cue).toHaveText('Точная посадка');
  expect(await cue.evaluate(element => element.getAnimations().length)).toBe(0);
});

test('drop remains fully reachable inside the Telegram safe area on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 525 });
  await openGame(page);
  await page.evaluate(() => {
    const style = document.documentElement.style;
    style.setProperty('--tg-safe-area-inset-top', '24px');
    style.setProperty('--tg-safe-area-inset-bottom', '16px');
    style.setProperty('--tg-content-safe-area-inset-top', '44px');
    style.setProperty('--tg-content-safe-area-inset-bottom', '28px');
    style.setProperty('--tg-content-safe-area-inset-left', '18px');
    style.setProperty('--tg-content-safe-area-inset-right', '18px');
  });
  await expect(page.getByRole('main')).toHaveCSS('padding-top', '68px');
  const drop = page.getByRole('button', { name: dropName });
  const rect = await drop.boundingBox();
  expect(rect.x).toBeGreaterThanOrEqual(18);
  expect(rect.x + rect.width).toBeLessThanOrEqual(320 - 18);
  expect(rect.y + rect.height).toBeLessThanOrEqual(525 - 44);
  await drop.tap();
  await expect(page.getByRole('main')).toHaveAttribute('data-box', '1');
});

test('rapid taps release one box and a paused trip resumes from the same frame', async ({ page }) => {
  await openGame(page, { freeze: true });
  const drop = page.getByRole('button', { name: dropName });
  const resume = page.getByRole('button', { name: 'Продолжить' });
  const game = page.getByRole('main');
  await page.clock.runFor(96);
  await drop.dispatchEvent('click');
  await waitPhase(page, 'fall');
  await expect(game).toHaveAttribute('data-box', '1');
  const area = await page.locator('#shaft').boundingBox();
  for (let number = 0; number < 7; number++) await page.touchscreen.tap(area.x + 103, area.y + 110);
  await page.clock.runFor(45);
  await expect(game).toHaveAttribute('data-box', '1');
  await waitPhase(page, 'aim');

  await page.evaluate(() => window.liftEvents.deactivated());
  await expect(resume).toBeVisible();
  await expect(drop).toBeDisabled();
  await expect(resume).toBeFocused();
  await expect(page.locator('#instruction')).toHaveText('Рейс на паузе');
  const aimed = await canvasFrame(page);
  await page.clock.runFor(6_000);
  expect(await canvasFrame(page)).toBe(aimed);
  await resume.dispatchEvent('click');
  await expect(drop).toBeEnabled();
  await drop.dispatchEvent('click');
  await waitPhase(page, 'travel');

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const moving = await canvasFrame(page);
  const floor = await page.locator('#floor').innerText();
  await page.clock.runFor(6_000);
  await expect(game).toHaveAttribute('data-phase', 'travel');
  await expect(page.locator('#floor')).toHaveText(floor);
  expect(await canvasFrame(page)).toBe(moving);

  await page.setViewportSize({ width: 320, height: 680 });
  await page.clock.runFor(75);
  await expect(game).toHaveAttribute('data-phase', 'travel');
  const painted = await page.locator('#shaft').evaluate(canvas => canvas.getContext('2d').getImageData(10, 10, 1, 1).data[3]);
  expect(painted).toBe(255);

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(resume).toBeVisible();
  await resume.dispatchEvent('click');
  await expect(game).toHaveAttribute('data-box', '2');
  await waitPhase(page, 'arrival');
  await expect(page.locator('#floor')).toHaveText('02');
  await expect(page.locator('.floor-digits')).toHaveAttribute('aria-hidden', 'true');
  expect(await page.locator('.floor-digit').evaluateAll(digits => digits.map(digit => digit.dataset.digit).join(''))).toBe('02');
  await expect(page.locator('#progress-label')).toHaveText(/Доставлено [01] из 6/);
});

test('addressed delivery has its own marker and all six deliveries earn a distinct receipt', async ({ page }) => {
  await openGame(page, { freeze: true });
  const targets = [-60, 18, -47, 5, -45, -18];
  for (const [index, target] of targets.entries()) {
    await dropAt(page, target);
    if (index === 0) {
      await waitPhase(page, 'settle');
      await expect(page.locator('#instruction')).toHaveText('Платформа приняла груз');
      await expect(page.locator('#delivery-cue')).toBeHidden();
    }
    if (index === 1) {
      await waitPhase(page, 'arrival');
      await expect(page.locator('#delivery-cue')).toHaveText('Доставлено +1');
      await expect(page.locator('#delivery-cue')).toBeVisible();
    }
  }
  await waitPhase(page, 'finished');
  await expect(page.locator('#delivered')).toHaveText('6');
  await expect(page.getByText('Все посылки доставлены')).toBeVisible();
});

test('changing reduced motion while moving stops the decorative rail scroll', async ({ page }) => {
  await openGame(page);
  const drop = page.getByRole('button', { name: dropName });
  await drop.tap();
  await waitPhase(page, 'aim');
  await drop.tap();
  await waitPhase(page, 'travel');
  const rail = () => page.locator('#shaft').evaluate(canvas => {
    const x = Math.floor(canvas.width * 0.124);
    return Array.from(canvas.getContext('2d').getImageData(x, 10, 1, 125).data).join(',');
  });
  const moving = await rail();
  await page.clock.runFor(155);
  expect(await rail()).not.toBe(moving);

  const motion = await page.evaluateHandle(() => matchMedia('(prefers-reduced-motion: reduce)'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => motion.evaluate(setting => setting.matches)).toBe(true);
  await motion.dispose();
  await page.clock.runFor(70);
  const still = await rail();
  await page.clock.runFor(155);
  expect(await rail()).toBe(still);
  await expect(page.getByRole('main')).toHaveAttribute('data-phase', 'travel');
  await waitPhase(page, 'arrival');
  await expect(page.locator('#floor')).toHaveText('02');
});
