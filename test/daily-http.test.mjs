import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createLiftServer } from '../server/index.mjs';
import { DEFAULT_ROUTE, getRoute } from '../tgcloud/lib/game/routes.js';
import { createRun, replay, step } from '../tgcloud/lib/game/simulation.js';
import { signedLaunch } from './support/telegram-launch.mjs';

const date = '2026-12-04';
const daily = `daily-${date}`;
const epoch = Date.parse(date);
const dayMs = 86_400_000;

async function fixture(t, { now = epoch, configured = true } = {}) {
  const token = randomBytes(32).toString('hex');
  const server = createLiftServer({ token: configured ? token : undefined, clock: () => now });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/action`;
  const launch = (player, start) => signedLaunch(token, player, now, start);
  const post = (initData, action, data = {}) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData, action, data })
  });
  async function act(player, action, data, { status = 200, start } = {}) {
    const response = await post(launch(player, start), action, data);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  }
  return { launch, post, act, advance: ms => { now += ms; } };
}

function aimAt(route, targets) {
  const run = createRun(route);
  while (run.phase !== 'finished' && run.tick < 5_000) {
    const target = targets[run.nextBox % targets.length] * 1000;
    step(run, run.phase === 'aim' && Math.abs(run.carriageX - target) < 2_500);
  }
  assert.equal(run.phase, 'finished');
  return run.trace;
}

async function complete(f, player, route, trace) {
  const opening = await f.act(player, 'open', { route });
  f.advance(60_000);
  const outcome = await f.act(player, 'finish', { ...opening, trace, delivered: 99, integrity: 9999 });
  assert.deepEqual(outcome.result, replay(getRoute(route), trace));
  return outcome;
}

function standing(result, rank, own) {
  return { rank, delivered: result.delivered, integrity: result.integrity, own };
}

test('the signed daily board defaults to the current UTC route and validates its date', async t => {
  const f = await fixture(t);
  const empty = { route: daily, date, entries: [], own: null };
  assert.deepEqual(await f.act(101, 'leaderboard'), empty);
  assert.deepEqual(await f.act(101, 'leaderboard', { route: daily }), empty);
  for (const route of [DEFAULT_ROUTE, 'daily-2026-12-4', 'daily-2026-11-31', 'daily-2026-12-05', null, { id: daily }]) {
    assert.equal((await f.act(101, 'leaderboard', { route }, { status: 404 })).code, 'UNKNOWN_ROUTE');
  }
  assert.equal((await f.act(101, 'open', { route: 'daily-2026-12-05' }, { status: 404 })).code, 'UNKNOWN_ROUTE');

  const edited = new URLSearchParams(f.launch(101));
  edited.set('user', JSON.stringify({ id: 202, first_name: 'Local test' }));
  for (const bad of [undefined, edited.toString()]) {
    const response = await f.post(bad, 'leaderboard', { route: daily, player: 202 });
    assert.equal(response.status, 401);
    assert.doesNotMatch(await response.text(), /Local test|query_id|auth_date/);
  }

  const demo = await fixture(t, { configured: false });
  assert.equal((await demo.post(demo.launch(101), 'leaderboard')).status, 503);
});

test('the daily board selects verified best scores, ranks ties and preserves viewer privacy beyond the top ten', async t => {
  const f = await fixture(t);
  const route = getRoute(daily);
  const centered = aimAt(route, [0]);
  const centerResult = replay(route, centered);
  const offsets = [-95, -82, -44, 44, 82, 95];
  const candidates = route.boxes.flatMap((_, index) =>
    offsets.map(x => route.boxes.map((_, box) => box === index ? x : 0)));
  const alternate = candidates.map(targets => aimAt(route, targets)).find(trace => {
    const score = replay(route, trace);
    return centerResult.delivered === score.delivered && centerResult.integrity !== score.integrity;
  });
  assert.ok(alternate, 'the fixture should exercise integrity as a tie-break');
  const [best, near] = [centered, alternate]
    .map(trace => ({ trace, result: replay(route, trace) }))
    .sort((left, right) => right.result.integrity - left.result.integrity);
  const lower = aimAt(route, [88, 140]);
  const lowerResult = replay(route, lower);
  assert.ok(best.result.delivered > lowerResult.delivered);

  const invalid = await f.act(12, 'open', { route: daily });
  for (const trace of [[0], [1, 2, 3, 4, 5, 6], centered.map(tick => String(tick))]) {
    assert.equal((await f.act(12, 'finish', { ...invalid, trace }, { status: 422 })).code, 'INCOMPLETE_ROUND');
  }
  assert.equal((await f.act(12, 'finish', { ...invalid, trace: centered }, { status: 409 })).code, 'EARLY_ROUND');
  assert.equal((await f.act(13, 'finish', { ...invalid, trace: centered, player: 12 }, { status: 404 })).code, 'UNKNOWN_ROUND');

  const campaign = await complete(f, 12, DEFAULT_ROUTE, aimAt(getRoute(DEFAULT_ROUTE), [0]));
  assert.ok(campaign.result.delivered > 0);
  assert.deepEqual(await f.act(12, 'leaderboard'), { route: daily, date, entries: [], own: null });

  await complete(f, 101, daily, lower);
  await complete(f, 101, daily, best.trace);
  await complete(f, 101, daily, lower);
  await complete(f, 202, daily, best.trace);
  await complete(f, 303, daily, near.trace);
  for (let player = 401; player <= 407; player++) await complete(f, player, daily, best.trace);
  await complete(f, 505, daily, lower);

  const top = [...Array.from({ length: 9 }, () => standing(best.result, 1, false)), standing(near.result, 10, false)];
  assert.deepEqual(await f.act(505, 'leaderboard', { player: 101 }), {
    route: daily, date, entries: top, own: standing(lowerResult, 11, true)
  });
  assert.deepEqual(await f.act(12, 'leaderboard'), { route: daily, date, entries: top, own: null });

  const owner = await f.act(101, 'leaderboard');
  assert.equal(owner.entries.length, 10);
  assert.equal(owner.entries.filter(entry => entry.own).length, 1);
  assert.deepEqual(owner.entries.find(entry => entry.own), standing(best.result, 1, true));
  assert.deepEqual(owner.own, standing(best.result, 1, true));
  assert.deepEqual(await f.act(101, 'leaderboard'), owner);
});

test('daily invitations preserve the route across UTC midnight and archived play stays out of ranks', async t => {
  const f = await fixture(t, { now: epoch + dayMs - 1_000 });
  const route = getRoute(daily);
  const trace = aimAt(route, [0]);
  const opening = await f.act(101, 'open', { route: daily });
  f.advance(60_000);
  const owner = await f.act(101, 'finish', { ...opening, trace });
  const invite = await f.act(101, 'share', opening);

  const tomorrow = { route: 'daily-2026-12-05', date: '2026-12-05', entries: [], own: null };
  assert.deepEqual(await f.act(101, 'leaderboard'), tomorrow);
  const board = await f.act(101, 'leaderboard', { route: daily });
  assert.deepEqual(board, { route: daily, date, entries: [standing(owner.result, 1, true)], own: standing(owner.result, 1, true) });

  const viaInvite = { start: invite.code };
  const lookup = await f.act(202, 'lookup', {}, viaInvite);
  assert.equal(lookup.route, daily);
  assert.equal(lookup.ruleset, route.ruleset);
  const rematch = await f.act(202, 'open', { route: lookup.route }, viaInvite);
  f.advance(60_000);
  const guest = await f.act(202, 'finish', { ...rematch, trace }, viaInvite);
  assert.equal(guest.activated, true);
  assert.deepEqual(guest.result, owner.result);
  assert.deepEqual(guest.comparison, owner.result);
  assert.deepEqual(await f.act(202, 'leaderboard', { route: daily }), { route: daily, date, entries: [standing(owner.result, 1, false)], own: null });
  assert.deepEqual(await f.act(202, 'leaderboard'), tomorrow);
});
