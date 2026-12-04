import { expect, test } from '@playwright/test';

test.use({ deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ body: '' }));
  await page.goto('/');
});

async function prepareScene(page) {
  await page.evaluate(async () => {
    const [{ createScene }, { createRun }, { DEFAULT_ROUTE, getRoute }] = await Promise.all([
      import('/game/scene.mjs'), import('/game/simulation.js'), import('/game/routes.js')
    ]);
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:384px;height:432px;display:block';
    document.body.append(canvas);
    const scene = createScene(canvas);
    const run = createRun(getRoute(DEFAULT_ROUTE));
    const context = canvas.getContext('2d');
    const pixel = (x, y) => Array.from(context.getImageData(x, y, 1, 1).data).slice(0, 3);
    window.testScene = { scene, run, pixel };
  });
}

test('the deck sinks deeper under a heavy contact and settles before aiming resumes', async ({ page }) => {
  await prepareScene(page);
  const depths = await page.evaluate(() => {
    const { scene, run, pixel } = window.testScene;
    function deckTop() {
      scene.draw(run);
      for (let y = 298; y <= 337; y++) {
        if (pixel(174, y).join(',') === '243,234,210') return y;
      }
      return null;
    }
    run.phase = 'settle';
    const rest = deckTop();
    scene.contact(run, { box: 0, mass: 2 });
    run.tick += 3;
    const light = deckTop();
    scene.contact(run, { box: 1, mass: 7 });
    run.tick += 3;
    const heavy = deckTop();
    run.tick += 30;
    return { rest, light, heavy, settled: deckTop() };
  });
  expect(depths.rest).toBe(312);
  expect(depths.light).toBeGreaterThan(depths.rest);
  expect(depths.heavy).toBeGreaterThan(depths.light + 2);
  expect(depths.settled).toBe(depths.rest);
});

test('an addressed parcel lights the doors and the doors shut during the last arrival', async ({ page }) => {
  await prepareScene(page);
  const samples = await page.evaluate(() => {
    const { scene, run, pixel } = window.testScene;
    const sample = (phase, phaseTicks) => {
      run.phase = phase;
      run.phaseTicks = phaseTicks;
      run.tick += 1;
      scene.draw(run);
      return pixel(192, 166);
    };
    const closed = sample('travel', 0);
    run.stage = run.route.floors.length - 1;
    run.outgoing = [{ ...run.route.boxes[0], index: 0, x: -18_000, bottom: 0 }];
    const open = sample('arrival', 18);
    const closing = sample('arrival', 67);
    const final = sample('finished', 0);
    return { closed, open, closing, final };
  });
  expect(samples.open[0]).toBeGreaterThan(samples.closed[0] + 80);
  expect(samples.closing).toEqual(samples.closed);
  expect(samples.final).toEqual(samples.closed);
});

test('reduced motion snaps to the open doors without removing delivery feedback', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prepareScene(page);
  const { first, held } = await page.evaluate(() => {
    const { scene, run, pixel } = window.testScene;
    run.phase = 'arrival';
    run.outgoing = [{ ...run.route.boxes[0], index: 0, x: -18_000, bottom: 0 }];
    scene.draw(run);
    const first = pixel(207, 166);
    run.tick += 9;
    run.phaseTicks += 9;
    scene.draw(run);
    return { first, held: pixel(207, 166) };
  });
  expect(first[0]).toBeGreaterThan(160);
  expect(held).toEqual(first);
});

test('earned brass recolors the carriage on the same frame', async ({ page }) => {
  await prepareScene(page);
  const { regular, brass } = await page.evaluate(() => {
    const { scene, run, pixel } = window.testScene;
    const carriageX = Math.floor(192 + run.carriageX / 1000);
    scene.draw(run);
    const regular = pixel(carriageX + 16, 78);
    scene.draw(run, null, { mastery: true });
    return { regular, brass: pixel(carriageX + 16, 78) };
  });
  expect(regular).toEqual([223, 180, 97]);
  expect(brass).not.toEqual(regular);
});

test('Telegram fullscreen falls back to expand for unsupported clients', async ({ page }) => {
  const events = await page.evaluate(async () => {
    const { requestImmersive } = await import('/telegram.mjs');
    const calls = [];
    const listeners = new Map();
    const app = {
      isVersionAtLeast: version => version === '8.0',
      requestFullscreen: () => calls.push('fullscreen'),
      expand: () => calls.push('expand'),
      onEvent: (name, handler) => listeners.set(name, handler),
      offEvent: name => listeners.delete(name)
    };
    requestImmersive(app);
    requestImmersive(app);
    listeners.get('fullscreenFailed')({ error: 'UNSUPPORTED' });
    requestImmersive({ ...app, isVersionAtLeast: () => false });
    requestImmersive(null);
    return { calls, remainingListeners: listeners.size };
  });
  expect(events).toEqual({ calls: ['fullscreen', 'expand', 'expand'], remainingListeners: 0 });
});

test('Telegram Back closes the route sheet and a rapid reopen stays actionable', async ({ page }) => {
  await page.unroute('https://telegram.org/js/telegram-web-app.js');
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: `
    window.backVisible = false;
    window.Telegram = { WebApp: { initData: 'fixture', BackButton: {
      show() { window.backVisible = true; }, hide() { window.backVisible = false; },
      onClick(handler) { window.pressBack = handler; }
    } } };
  ` }));
  await page.reload();
  const route = page.getByRole('button', { name: 'Маршруты' });
  const sheet = page.locator('#route-dialog');
  await route.click();
  await expect(sheet).toHaveJSProperty('open', true);
  expect(await page.evaluate(() => window.backVisible)).toBe(true);
  const reopened = await page.evaluate(() => {
    window.pressBack();
    const closed = !document.querySelector('#route-dialog').open;
    document.querySelector('#route-menu').click();
    return closed && document.querySelector('#route-dialog').open;
  });
  expect(reopened).toBe(true);
  await expect(sheet.getByRole('button', { name: 'Начать рейс дня' })).toBeEnabled();
  await page.evaluate(() => window.pressBack());
  await expect(sheet).toHaveJSProperty('open', false);
  await expect.poll(() => page.evaluate(() => window.backVisible)).toBe(false);
});

test('a closing route sheet lets the player drop immediately and reduced motion removes the exit copy', async ({ page, browserName }) => {
  await page.setViewportSize({ width: browserName === 'webkit' ? 320 : 390, height: 525 });
  const route = page.getByRole('button', { name: 'Маршруты' });
  const game = page.getByRole('main');
  const result = await page.evaluate(async () => {
    const sheet = document.querySelector('#route-dialog');
    document.querySelector('#route-menu').click();
    await Promise.resolve();
    const entering = sheet.getAnimations().length;
    sheet.close();
    await Promise.resolve();
    const leaving = document.querySelector('.dialog-exit');
    document.querySelector('#drop').click();
    return { entering, leaving: leaving?.inert, hidden: leaving?.getAttribute('aria-hidden') };
  });
  expect(result).toEqual({ entering: 1, leaving: true, hidden: 'true' });
  await expect(game).toHaveAttribute('data-box', '1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.dialog-exit')).toHaveCount(0);
  await route.click();
  const reduced = await page.evaluate(async () => {
    const sheet = document.querySelector('#route-dialog');
    const entering = sheet.getAnimations().length;
    sheet.close();
    await Promise.resolve();
    return { entering, leaving: Boolean(document.querySelector('.dialog-exit')) };
  });
  expect(reduced).toEqual({ entering: 0, leaving: false });
});

test('a reduced-motion run can deliver and replay without delaying the paper or controls', async ({ page, browserName }) => {
  await page.setViewportSize({ width: browserName === 'webkit' ? 320 : 390, height: 525 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.reload();
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  for (let box = 1; box <= 6; box++) {
    await drop.dispatchEvent('click');
    await page.clock.runFor(6_750);
    await expect(page.getByRole('main')).toHaveAttribute('data-box', String(box));
  }
  const receipt = page.locator('#receipt');
  await expect(receipt).toBeVisible();
  expect(await receipt.evaluate(element => element.getAnimations().length)).toBe(0);
  await page.getByRole('button', { name: 'Переиграть' }).dispatchEvent('click');
  await expect(receipt).toBeHidden();
  await expect(drop).toBeEnabled();
  await expect(drop).toBeFocused();
});

test('haptics remember the preference and distinguish light contact from a heavy impact', async ({ page }) => {
  const settings = await page.evaluate(async () => {
    const { createHaptics } = await import('/telegram.mjs');
    const pulses = [];
    const app = {
      isVersionAtLeast: version => version === '6.1',
      HapticFeedback: {
        selectionChanged: () => pulses.push('release'),
        impactOccurred: intensity => pulses.push(intensity),
        notificationOccurred: type => pulses.push(type)
      }
    };
    const preferences = new Map();
    const storage = { getItem: key => preferences.get(key), setItem: (key, value) => preferences.set(key, value) };
    const haptics = createHaptics(app, storage);
    haptics.play({ kind: 'release' });
    haptics.play({ kind: 'contact', mass: 2 });
    haptics.play({ kind: 'contact', mass: 7 });
    haptics.play({ kind: 'delivered', floor: 2 });
    haptics.play({ kind: 'delivered', floor: 2 });
    haptics.play({ kind: 'lost' });
    haptics.toggle();
    haptics.play({ kind: 'contact', mass: 7 });
    return { pulses, persisted: createHaptics(app, storage).isEnabled() };
  });
  expect(settings).toEqual({ pulses: ['release', 'light', 'heavy', 'medium', 'warning'], persisted: false });
});

test('the web fallback can vibrate and mute with blocked storage', async ({ page }) => {
  const { pulses, enabled } = await page.evaluate(async () => {
    const { createHaptics } = await import('/telegram.mjs');
    const pulses = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: value => pulses.push(value) });
    const blocked = () => { throw new Error('Storage disabled'); };
    const haptics = createHaptics(null, { getItem: blocked, setItem: blocked });
    haptics.play({ kind: 'release' });
    haptics.play({ kind: 'contact', mass: 2 });
    haptics.play({ kind: 'contact', mass: 7 });
    haptics.toggle();
    haptics.play({ kind: 'lost' });
    return { pulses, enabled: haptics.isEnabled() };
  });
  expect(pulses).toEqual([6, 12, 34]);
  expect(enabled).toBe(false);
});

test('arrival, successful unload and final doors have distinct short sounds', async ({ page }) => {
  const tones = await page.evaluate(async () => {
    const { createFeedback } = await import('/game/feedback.mjs');
    const calls = [];
    const signal = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {} });
    window.AudioContext = class {
      state = 'running';
      currentTime = 0;
      createGain() { return { gain: signal(), connect() {} }; }
      createOscillator() {
        let frequency;
        return { frequency: { ...signal(), setValueAtTime: value => { frequency = value; } },
          connect: gain => gain, start() {}, stop: end => calls.push({ frequency, end }) };
      }
    };
    const feedback = createFeedback();
    feedback.toggle();
    feedback.play({ kind: 'arrival' });
    feedback.play({ kind: 'delivered' });
    feedback.play({ kind: 'finish' });
    feedback.toggle();
    feedback.play({ kind: 'release' });
    return calls;
  });
  expect(tones).toHaveLength(3);
  expect(new Set(tones.map(tone => tone.frequency)).size).toBe(3);
  expect(tones.every(tone => tone.end <= .25)).toBe(true);
});
