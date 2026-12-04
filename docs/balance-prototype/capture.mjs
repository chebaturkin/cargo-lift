import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { createLiftServer } from '../../server/index.mjs';
import { waitForCarriage } from '../../test/support/browser-aim.mjs';

const [baseline, prototype] = process.argv.slice(2);
if (!baseline || !prototype) throw new Error('Usage: node docs/balance-prototype/capture.mjs <baseline-root> <prototype-root>');

const browser = await webkit.launch();
const targets = [-60, 18, -47, 5, -45, -18];

async function tapAt(page, position) {
  const button = await waitForCarriage(page, position);
  await button.dispatchEvent('click');
  await page.clock.runFor(45);
}

const capture = (page, name) => page.screenshot({ scale: 'css', path: fileURLToPath(new URL(name, import.meta.url)) });

async function visit(publicRoot, inspect) {
  const server = createLiftServer({ publicRoot });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage({ viewport: { width: 320, height: 525 }, hasTouch: true, isMobile: true });
  try {
    await page.route('https://telegram.org/js/telegram-web-app.js', request => request.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.clock.install();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => document.fonts.ready);
    await page.clock.pauseAt(new Date(Date.now() + 150));
    for (const pos of targets.slice(0, 2)) await tapAt(page, pos);
    await waitForCarriage(page, 66);
    await inspect(page);
  } finally {
    await page.close();
    await new Promise(resolve => server.close(resolve));
  }
}

try {
  await visit(baseline, page => capture(page, 'before.png'));
  await visit(prototype, async page => {
    await capture(page, 'after.png');
    await tapAt(page, 66);
    await tapAt(page, targets[3]);
    const instruction = page.locator('#instruction');
    for (let frame = 0; frame < 250 && !(await instruction.innerText()).includes('соскользнул'); frame++) {
      await page.clock.runFor(20);
    }
    if (!(await instruction.innerText()).includes('соскользнул')) throw new Error('The illustrated slip did not occur');
    await capture(page, 'slip.png');
    for (const pos of targets.slice(4)) await tapAt(page, pos);
    await page.clock.runFor(7_000);
    if (await page.locator('#delivered').innerText() !== '3') throw new Error('The risky run did not deliver 3');
    await page.locator('#again').dispatchEvent('click');
    for (const [index, pos] of targets.entries()) {
      if (index === 2) {
        await waitForCarriage(page, pos);
        await capture(page, 'balanced.png');
      }
      await tapAt(page, pos);
    }
    await page.clock.runFor(7_000);
    if (await page.locator('#delivered').innerText() !== '6') throw new Error('The rematch did not deliver 6');
    await capture(page, 'rematch.png');
  });
} finally {
  await browser.close();
}
