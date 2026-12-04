import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

const dropName = 'Сбросить посылку';

async function openGame(page) {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({
    contentType: 'text/javascript',
    body: `window.liftEvents={}; window.Telegram={WebApp:{initData:'test-launch',initDataUnsafe:{user:{id:99}},
      onEvent(name,fn){window.liftEvents[name]=fn;}}};`
  }));
  await page.clock.install();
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

const carriagePosition = page => page.locator('#shaft').evaluate(canvas => {
  const row = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height * .182), canvas.width, 1).data;
  const positions = [];
  for (let x = 0; x < canvas.width; x++) {
    const [red, green, blue] = row.subarray(x * 4, x * 4 + 3);
    if (red === 223 && green === 180 && blue === 97) positions.push(x);
  }
  if (!positions.length) return null;
  const center = (positions[0] + positions.at(-1)) / 2;
  return center * 384 / canvas.width - 192;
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
  await openGame(page);
  const drop = page.getByRole('button', { name: dropName });
  const resume = page.getByRole('button', { name: 'Продолжить' });
  const game = page.getByRole('main');
  await drop.tap();
  const area = await page.locator('#shaft').boundingBox();
  for (let number = 0; number < 7; number++) await page.touchscreen.tap(area.x + 103, area.y + 110);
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
  await resume.tap();
  await expect(drop).toBeEnabled();
  await drop.tap();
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

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(resume).toBeVisible();
  await resume.tap();
  await expect(game).toHaveAttribute('data-box', '2');
  await waitPhase(page, 'arrival');
  await expect(page.locator('#floor')).toHaveText('02');
  await expect(page.locator('#progress-label')).toHaveText(/Доставлено [01] из 6/);
});

test('addressed delivery has its own marker and all six deliveries earn a distinct receipt', async ({ page }) => {
  await openGame(page);
  await page.clock.pauseAt(new Date(Date.now() + 100));
  const drop = page.getByRole('button', { name: dropName });
  const targets = [-60, 18, -42, 5, -45, -18];
  for (const [index, target] of targets.entries()) {
    await waitPhase(page, 'aim');
    let position;
    for (let step = 0; step < 300; step++) {
      position = await carriagePosition(page);
      if (position !== null && Math.abs(position - target) < 3) break;
      await page.clock.runFor(16);
    }
    expect(position).not.toBeNull();
    expect(Math.abs(position - target)).toBeLessThan(3);
    await drop.dispatchEvent('click');
    await waitPhase(page, 'fall');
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
