import { once } from 'node:events';
import { chromium, webkit } from 'playwright';
import { createLiftServer } from '../../server/index.mjs';

const [root, engine, roundsText = '5'] = process.argv.slice(2);
const rounds = Number(roundsText);
const driver = { chromium, webkit }[engine];
if (!root || !driver || !Number.isInteger(rounds) || rounds < 1) {
  throw new Error('Usage: node docs/balance-prototype/measure.mjs <public-root> <chromium|webkit> [rounds]');
}

const browser = await driver.launch();
const server = createLiftServer({ publicRoot: root });
const viewport = { width: 320, height: 525 };
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(() => {
    const data = { dropMs: [], rematchMs: [], frameMs: [], roundMs: [] };
    window.liftMeasurements = data;
    let input;
    let roundStart;
    let previousFrame;
    document.addEventListener('pointerdown', event => {
      const button = event.target.closest('#drop, #again');
      if (!button || button.disabled) return;
      input = { id: button.id, at: performance.now() };
      if (!roundStart && button.id === 'drop') roundStart = input.at;
    }, { capture: true });
    const setTransform = CanvasRenderingContext2D.prototype.setTransform;
    CanvasRenderingContext2D.prototype.setTransform = function (...args) {
      if (this.canvas.id === 'shaft') {
        const phase = document.querySelector('main')?.dataset.phase;
        if (input && ((input.id === 'drop' && phase === 'fall') || (input.id === 'again' && phase === 'aim'))) {
          const { id, at } = input;
          input = null;
          queueMicrotask(() => data[id === 'drop' ? 'dropMs' : 'rematchMs'].push(performance.now() - at));
        }
        if (roundStart && phase === 'finished') {
          data.roundMs.push(performance.now() - roundStart);
          roundStart = null;
        }
      }
      return setTransform.apply(this, args);
    };
    function frame(now) {
      if (roundStart && previousFrame !== undefined) data.frameMs.push(now - previousFrame);
      previousFrame = now;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => document.fonts.ready);
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  const again = page.getByRole('button', { name: 'Ещё раз' });
  for (let round = 0; round < rounds; round++) {
    for (let parcel = 0; parcel < 6; parcel++) {
      await drop.tap({ timeout: 14_000 });
      await page.waitForFunction(count => Number(document.querySelector('main').dataset.box) === count, parcel + 1);
    }
    await again.tap({ timeout: 14_000 });
    await page.waitForFunction(count => window.liftMeasurements.rematchMs.length === count, round + 1);
  }
  const data = await page.evaluate(() => window.liftMeasurements);
  if (data.dropMs.length !== rounds * 6 || data.roundMs.length !== rounds || !data.frameMs.length) {
    throw new Error(`Missing measurements: ${JSON.stringify(Object.fromEntries(Object.entries(data).map(([key, values]) => [key, values.length])))}`);
  }
  const summary = Object.fromEntries(Object.entries(data).map(([key, values]) => {
    const sorted = values.slice().sort((left, right) => left - right);
    const percentile = fraction => Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(2));
    return [key, { samples: values.length, p50: percentile(.5), p95: percentile(.95), max: percentile(1) }];
  }));
  console.log(JSON.stringify({ engine, version: browser.version(), viewport, ...summary,
    framesOver25Ms: data.frameMs.filter(duration => duration > 25).length }, null, 2));
} finally {
  await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}
