import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import test from 'node:test';
import { createLiftServer } from '../server/index.mjs';
import { DEFAULT_ROUTE, getRoute } from '../tgcloud/lib/game/routes.js';
import { replay } from '../tgcloud/lib/game/simulation.js';
import { signedLaunch as signed } from './support/telegram-launch.mjs';

const balanced = [190, 326, 778, 846, 1280, 1364];
const tilted = [77, 151, 601, 657, 1093, 1194];
const route = getRoute(DEFAULT_ROUTE);
const epoch = 1_798_000_000_000;

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function stop(server) {
  if (!server?.listening) return;
  const done = once(server, 'close');
  server.close();
  await done;
}

function post(base, initData, action, data = {}) {
  return fetch(`${base}/api/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData, action, data })
  });
}

async function result(base, initData, action, data) {
  const response = await post(base, initData, action, data);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

function dropResponse(base, initData, data) {
  const body = JSON.stringify({ initData, action: 'finish', data });
  return new Promise((resolve, reject) => {
    const request = httpRequest(`${base}/api/action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, response => {
      const status = response.statusCode;
      response.destroy();
      resolve(status);
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('the portable API verifies a replay, counts one invite and keeps both results after restart', async t => {
  const directory = await mkdtemp(new URL('../.http-test-', import.meta.url));
  const databasePath = join(directory, 'store.sqlite');
  const token = randomBytes(32).toString('hex');
  let now = epoch;
  const options = { token, databasePath, botUsername: 'ParcelLiftBot', clock: () => now };
  let server = createLiftServer(options);
  t.after(async () => { await stop(server); await rm(directory, { recursive: true, force: true }); });
  let base = await listen(server);

  const owner = signed(token, 101, now);
  const opening = await result(base, owner, 'open', { route: DEFAULT_ROUTE });
  assert.equal((await post(base, owner, 'finish', { runId: opening.runId, trace: balanced })).status, 409);
  now += 60_000;
  const original = await result(base, owner, 'finish', { runId: opening.runId, trace: balanced, delivered: 99 });
  assert.deepEqual(original.result, replay(route, balanced));
  const share = await result(base, owner, 'share', { runId: opening.runId });
  assert.equal(share.url, `https://t.me/ParcelLiftBot?startapp=${share.code}`);

  const guest = signed(token, 202, now, share.code);
  const guestLookup = await result(base, guest, 'lookup');
  assert.equal(guestLookup.route, DEFAULT_ROUTE);
  assert.equal(guestLookup.ruleset, route.ruleset);
  assert.deepEqual(guestLookup.ownerResult, original.result);
  const guestRun = await result(base, guest, 'open', { route: DEFAULT_ROUTE, start_param: 'ignored' });
  const ownerCode = signed(token, 101, now, share.code);
  const ownRun = await result(base, ownerCode, 'open', { route: DEFAULT_ROUTE, player: 202 });
  assert.equal((await result(base, ownerCode, 'lookup')).activations, 0);
  now += 60_000;

  const completion = { runId: guestRun.runId, trace: tilted, score: 9999 };
  assert.equal(await dropResponse(base, guest, completion), 200);
  const retry = await result(base, guest, 'finish', completion);
  assert.deepEqual(retry.result, replay(route, tilted));
  assert.deepEqual(retry.comparison, original.result);
  assert.equal(retry.activated, true);
  const self = await result(base, ownerCode, 'finish', { runId: ownRun.runId, trace: balanced });
  assert.equal(self.activated, false);
  assert.equal(self.comparison, null);
  assert.equal((await result(base, ownerCode, 'lookup')).activations, 1);

  await stop(server);
  server = createLiftServer(options);
  base = await listen(server);
  const persisted = await result(base, ownerCode, 'lookup');
  assert.deepEqual(persisted.ownerResult, original.result);
  assert.deepEqual(persisted.friendResult, retry.result);
  assert.equal(persisted.activations, 1);
  assert.deepEqual(await result(base, guest, 'finish', { ...completion, trace: balanced }), retry);
});

test('the portable API only trusts fresh initData signed in the request body', async t => {
  const token = randomBytes(32).toString('hex');
  const server = createLiftServer({ token, botUsername: 'ParcelLiftBot', clock: () => epoch });
  t.after(() => stop(server));
  const base = await listen(server);
  const info = signed(token, 101, epoch);
  const edited = new URLSearchParams(info);
  edited.set('user', JSON.stringify({ id: 999 }));
  const changedRoute = new URLSearchParams(info);
  changedRoute.set('start_param', 'lift_000000000000000000000001');

  for (const bad of [undefined, edited.toString(), changedRoute.toString(), info + '&auth_date=0', signed(token, 101, epoch - 3_601_000), signed(token, 101, epoch + 61_000), signed('other-local-key', 101, epoch)]) {
    const response = await post(base, bad, 'open', { route: DEFAULT_ROUTE });
    assert.equal(response.status, 401);
    assert.doesNotMatch(await response.text(), /Local test|query_id|auth_date/);
  }
  assert.equal((await fetch(`${base}/api/action?initData=${encodeURIComponent(info)}`)).status, 405);
  assert.equal((await fetch(`${base}/api/action?initData=${encodeURIComponent(info)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `TMA ${Buffer.from(info).toString('base64')}` },
    body: JSON.stringify({ action: 'open', data: { route: DEFAULT_ROUTE } })
  })).status, 401);
  assert.equal((await post(base, info, 'open', [])).status, 400);
  assert.equal((await post(base, info, 'not-an-action')).status, 404);
  const owner = await result(base, info, 'open', { route: DEFAULT_ROUTE, player: 202 });
  assert.equal((await post(base, signed(token, 202, epoch), 'finish', { runId: owner.runId, trace: balanced })).status, 404);
});

test('the shared frontend selects HTTP only for a configured portable server', async t => {
  const directory = await mkdtemp(new URL('../.http-static-test-', import.meta.url));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'index.html'), '<meta name="lift-transport" content="serverless"><title>Лифт</title>');
  const demo = createLiftServer({ publicRoot: directory });
  const node = createLiftServer({ publicRoot: directory, token: randomBytes(32).toString('hex') });
  t.after(async () => { await Promise.all([stop(node), stop(demo)]); });
  const demoURL = await listen(demo);
  const nodeURL = await listen(node);
  assert.match(await (await fetch(demoURL)).text(), /content="demo"/);
  assert.match(await (await fetch(nodeURL)).text(), /content="http"/);
  assert.equal((await post(demoURL, null, 'open')).status, 503);
  assert.equal((await fetch(`${nodeURL}/healthz`)).status, 200);
});
