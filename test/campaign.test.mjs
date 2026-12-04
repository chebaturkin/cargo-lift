import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import * as routes from '../tgcloud/lib/game/routes.js';
import { createRun, replay, step } from '../tgcloud/lib/game/simulation.js';

const { CAMPAIGN, dailyRouteId, dailyStart, getRoute } = routes;
const campaignIds = ['morning-1', 'rush-2', 'carry-3', 'fragile-4', 'full-5'];

function runAtTargets(route, targets) {
  const run = createRun(route);
  while (run.tick < 5_000 && run.phase !== 'finished') {
    const drop = run.phase === 'aim' && Math.abs(run.carriageX - targets[run.nextBox]) < 3_000;
    step(run, drop);
  }
  assert.equal(run.phase, 'finished');
  return run;
}

test('the five immutable campaign routes sequence six parcels for three reachable stops', () => {
  assert.ok(Array.isArray(CAMPAIGN));
  assert.deepEqual(CAMPAIGN.map(route => route.id), campaignIds);
  assert.ok(Object.isFrozen(CAMPAIGN));
  assert.equal(new Set(CAMPAIGN.map(route => route.boxes.map(box => box.kind).join(','))).size, 5);
  assert.equal(new Set(CAMPAIGN.map(route => route.floors.join(','))).size, 4);
  for (const [index, route] of CAMPAIGN.entries()) {
    assert.equal(route.number, String(index + 1).padStart(2, '0'));
    assert.ok(route.name && route.description);
    assert.equal(getRoute(route.id), route);
    assert.equal(route.boxes.length, 6);
    assert.equal(route.floors.length, 3);
    assert.deepEqual([...new Set(route.boxes.map(box => box.floor))].sort((a, b) => a - b), route.floors);
    for (const [boxIndex, box] of route.boxes.entries()) {
      assert.ok(route.floors.indexOf(box.floor) >= Math.floor(boxIndex / 2));
      assert.ok(Object.isFrozen(box));
    }
    assert.ok(Object.isFrozen(route) && Object.isFrozen(route.floors) && Object.isFrozen(route.boxes));
  }
});

test('a daily ID uses UTC and rejects normalized or malformed calendar dates', () => {
  assert.equal(typeof dailyRouteId, 'function');
  const midnight = Date.UTC(2026, 11, 4);
  assert.equal(dailyRouteId(midnight - 1), 'daily-2026-12-03');
  assert.equal(dailyRouteId(midnight), 'daily-2026-12-04');
  assert.equal(dailyStart('daily-2026-12-04'), midnight);
  assert.equal(dailyStart('daily-2024-02-29'), Date.UTC(2024, 1, 29));
  for (const bad of [null, '2026-12-04', 'daily-2026-2-04', 'daily-2026-02-29', 'daily-2026-06-31', 'daily-2026-00-01', 'daily-2026-12-04\n']) {
    assert.equal(dailyStart(bad), null);
    assert.equal(getRoute(bad), null);
  }
});

test('the same daily ID yields the same immutable route and replay after loading another date', () => {
  const first = getRoute('daily-2026-12-04');
  assert.ok(first);
  assert.equal(first.date, '2026-12-04');
  assert.equal(first.name, 'Рейс дня');
  assert.equal(first.boxes.length, 6);
  assert.equal(first.floors.length, 3);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.floors) && Object.isFrozen(first.boxes) && first.boxes.every(Object.isFrozen));
  const later = getRoute('daily-2026-12-05');
  assert.notDeepEqual({ floors: later.floors, boxes: later.boxes }, { floors: first.floors, boxes: first.boxes });
  const run = runAtTargets(first, [0, 0, 0, 0, 0, 0]);
  const reopened = getRoute(first.id);
  assert.deepEqual(first, reopened);
  assert.deepEqual(replay(reopened, run.trace), run.result);
});

test('gold is reproducible on all five routes and center drops fail the late campaign', () => {
  const targets = [
    [-55_000, 56_000, 12_000, -54_000, 2_000, 44_000],
    [-60_000, 18_000, -42_000, 5_000, -45_000, -18_000],
    [67_000, -40_000, -45_000, -86_000, 31_000, -13_000],
    [70_000, -14_000, -42_000, 21_000, -72_000, -17_000],
    [-21_000, 75_000, 16_000, -52_000, 9_000, -37_000]
  ];
  for (const [index, route] of CAMPAIGN.entries()) {
    const run = runAtTargets(route, targets[index]);
    assert.equal(run.result.delivered, 6, route.id);
    assert.ok(run.result.integrity >= 540, route.id);
    assert.deepEqual(replay(getRoute(route.id), run.trace), run.result);
  }
  const center = Array(6).fill(0);
  assert.equal(runAtTargets(getRoute('morning-1'), center).result.delivered, 6);
  assert.equal(runAtTargets(getRoute('fragile-4'), center).result.delivered, 5);
  assert.equal(runAtTargets(getRoute('full-5'), center).result.delivered, 5);
});

// Stage the same neighboring modules as the static web build does.
let staged;
let progressModule;
function loadProgress() {
  progressModule ??= (async () => {
    staged = await mkdtemp(join(tmpdir(), 'drop-duty-campaign-'));
    await Promise.all([
      copyFile(new URL('../tgcloud/lib/game/routes.js', import.meta.url), join(staged, 'routes.js')),
      copyFile(new URL('../tgcloud/lib/game/simulation.js', import.meta.url), join(staged, 'simulation.js')),
      copyFile(new URL('../public/game/progress.mjs', import.meta.url), join(staged, 'progress.mjs'))
    ]);
    return import(pathToFileURL(join(staged, 'progress.mjs')).href);
  })();
  return progressModule;
}
after(async () => { if (staged) await rm(staged, { recursive: true, force: true }); });

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
}

const result = (delivered, integrity) => ({ delivered, integrity });

test('medals and campaign unlocks follow the visible score thresholds', async () => {
  const { createProgress, medalFor } = await loadProgress();
  const progress = createProgress(memoryStorage());
  assert.equal(medalFor(result(2, 200)), null);
  assert.equal(medalFor(result(3, 300)), 'bronze');
  assert.equal(medalFor(result(5, 500)), 'silver');
  assert.equal(medalFor(result(6, 539)), 'silver');
  assert.equal(medalFor(result(6, 540)), 'gold');
  assert.equal(progress.unlocked(campaignIds[0]), true);
  assert.equal(progress.unlocked(campaignIds[1]), false);
  progress.record(campaignIds[0], result(3, 300));
  assert.equal(progress.unlocked(campaignIds[1]), false);
  progress.record(campaignIds[0], result(4, 200));
  assert.equal(progress.unlocked(campaignIds[1]), true);
  assert.equal(progress.unlocked(campaignIds[2]), false);
  assert.equal(progress.unlocked('daily-2026-12-04'), true);
  assert.equal(progress.unlocked('missing'), false);
  for (const id of campaignIds) progress.record(id, result(6, id === 'full-5' ? 539 : 540));
  assert.equal(progress.mastered(), false);
  progress.record('full-5', result(6, 540));
  assert.equal(progress.mastered(), true);
});

test('campaign records rank by deliveries then integrity and persist across sessions', async () => {
  const { createProgress } = await loadProgress();
  const storage = memoryStorage();
  const progress = createProgress(storage);
  assert.deepEqual(progress.record('morning-1', { ...result(4, 400), trace: [1, 2] }), { previous: null, improved: true });
  assert.deepEqual(progress.record('morning-1', result(5, 380)), { previous: result(4, 400), improved: true });
  assert.deepEqual(progress.record('morning-1', result(4, 400)), { previous: result(5, 380), improved: false });
  assert.deepEqual(progress.record('morning-1', result(5, 390)), { previous: result(5, 380), improved: true });
  assert.deepEqual(progress.record('morning-1', result(5, 390)), { previous: result(5, 390), improved: false });
  progress.best('morning-1').delivered = 1;
  for (const id of campaignIds.slice(1)) progress.record(id, result(5, 390));
  const reopened = createProgress(storage);
  for (const id of campaignIds) assert.deepEqual(reopened.best(id), result(5, 390));
  assert.equal(storage.data.size, 1);
  assert.doesNotMatch([...storage.data.values()][0], /trace/);
});

test('invalid records and inaccessible storage cannot corrupt bests', async () => {
  const { createProgress } = await loadProgress();
  const storage = memoryStorage();
  const progress = createProgress(storage);
  progress.record('morning-1', result(3, 300));
  const [key] = storage.data.keys();
  storage.setItem(key, '{ broken JSON');
  assert.equal(createProgress(storage).best('morning-1'), null);
  storage.setItem(key, JSON.stringify({ campaign: { 'morning-1': result(7, 700), 'rush-2': result(5, 400), unknown: result(6, 600) }, daily: { id: 'daily-2026-02-29', result: result(5, 400) } }));
  const loaded = createProgress(storage);
  assert.equal(loaded.best('morning-1'), null);
  assert.deepEqual(loaded.best('rush-2'), result(5, 400));
  assert.equal(loaded.best('unknown'), null);
  assert.equal(loaded.best('daily-2026-02-29'), null);
  for (const invalid of [null, result(7, 600), result(6, 601), result(0, 1), result(5.5, 500), result(5, '500')]) {
    assert.deepEqual(loaded.record('morning-1', invalid), { previous: null, improved: false });
  }
  const ephemeral = createProgress({
    getItem() { throw new Error('disabled'); },
    setItem() { throw new Error('disabled'); }
  });
  assert.equal(ephemeral.record('morning-1', result(6, 590)).improved, true);
  assert.deepEqual(ephemeral.best('morning-1'), result(6, 590));
});

test('a stale tab merges saved bests before recording its result', async () => {
  const { createProgress } = await loadProgress();
  const storage = memoryStorage();
  const first = createProgress(storage);
  const stale = createProgress(storage);
  first.record('morning-1', result(6, 590));
  first.record('daily-2026-12-05', result(6, 550));
  assert.deepEqual(stale.record('morning-1', result(6, 580)), { previous: result(6, 590), improved: false });
  assert.deepEqual(stale.record('daily-2026-12-04', result(6, 590)), { previous: null, improved: true });
  stale.record('rush-2', result(5, 400));
  const reopened = createProgress(storage);
  assert.deepEqual(reopened.best('morning-1'), result(6, 590));
  assert.deepEqual(reopened.best('rush-2'), result(5, 400));
  assert.deepEqual(reopened.best('daily-2026-12-05'), result(6, 550));
  assert.deepEqual(reopened.best('daily-2026-12-04'), result(6, 590));
});

test('today can be recorded after a future date and only the three most recently played dates are retained', async () => {
  const { createProgress } = await loadProgress();
  const storage = memoryStorage();
  const progress = createProgress(storage);
  const future = 'daily-2099-12-31';
  const today = 'daily-2026-12-04';
  const yesterday = 'daily-2026-12-03';
  const earlier = 'daily-2026-12-02';
  progress.record(future, result(6, 600));
  assert.deepEqual(progress.record(today, result(5, 400)), { previous: null, improved: true });
  progress.record(yesterday, result(6, 560));
  assert.deepEqual(progress.record(future, result(3, 300)), { previous: result(6, 600), improved: false });
  progress.record(earlier, result(4, 350));

  const reopened = createProgress(storage);
  assert.deepEqual(reopened.best(future), result(6, 600));
  assert.equal(reopened.best(today), null);
  assert.deepEqual(reopened.best(yesterday), result(6, 560));
  assert.deepEqual(reopened.best(earlier), result(4, 350));
  assert.deepEqual(reopened.record(today, result(6, 550)), { previous: null, improved: true });
  assert.equal(reopened.best(yesterday), null);
  assert.deepEqual(createProgress(storage).best(today), result(6, 550));
});

test('an existing single daily result migrates alongside a new date and survives read-only storage', async () => {
  const { createProgress } = await loadProgress();
  const storage = memoryStorage();
  createProgress(storage).record('morning-1', result(4, 300));
  const [key] = storage.data.keys();
  const previous = 'daily-2099-01-01';
  const today = 'daily-2026-12-04';
  storage.setItem(key, JSON.stringify({ campaign: { 'morning-1': result(4, 300) }, daily: { id: previous, result: result(6, 550) } }));
  const readOnly = createProgress({
    getItem: storage.getItem,
    setItem() { throw new Error('read-only'); }
  });
  assert.deepEqual(readOnly.best(previous), result(6, 550));
  assert.deepEqual(readOnly.record(today, result(5, 425)), { previous: null, improved: true });
  readOnly.record('morning-1', result(5, 400));
  assert.deepEqual(readOnly.best(today), result(5, 425));
  const current = createProgress(storage);
  current.record(today, result(5, 425));
  const reopened = createProgress(storage);
  assert.deepEqual(reopened.best(previous), result(6, 550));
  assert.deepEqual(reopened.best(today), result(5, 425));
  assert.deepEqual(reopened.best('morning-1'), result(4, 300));
});
