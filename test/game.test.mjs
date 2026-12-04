import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ROUTE, getRoute } from '../tgcloud/lib/game/routes.js';
import { createRun, predictDrop, replay, step } from '../tgcloud/lib/game/simulation.js';

const route = getRoute(DEFAULT_ROUTE);

function throughRoute(targets, selected = route) {
  const run = createRun(selected);
  const events = [];
  const predictions = [];
  for (let frame = 0; frame < 5_000 && run.phase !== 'finished'; frame++) {
    const target = targets[run.nextBox];
    const release = run.phase === 'aim' && Math.abs(run.carriageX - target) < 3_000;
    if (release) predictions.push(predictDrop(run));
    events.push(...step(run, release));
  }
  assert.equal(run.phase, 'finished');
  return { run, events, predictions };
}

test('one input releases the first box and another input while it falls has no effect', () => {
  const run = createRun(route);
  const first = step(run, true);
  assert.equal(run.phase, 'fall');
  assert.deepEqual(run.trace, [0]);
  assert.equal(first[0].kind, 'release');
  step(run, true);
  assert.deepEqual(run.trace, [0]);
});

test('a centered and balanced route delivers all six parcels to their addresses', () => {
  const { run, events } = throughRoute([-60_000, 18_000, -42_000, 5_000, -45_000, -18_000]);
  assert.equal(run.result.delivered, 6);
  assert.deepEqual(events.filter(event => event.kind === 'arrival').map(event => event.floor), [2, 4, 7]);
  assert.deepEqual(run.result.parcels.map(parcel => parcel.floor), [2, 4, 4, 7, 7, 7]);
  assert.deepEqual(replay(route, run.trace), run.result);
});

test('a box can make contact and then lose its footing after the lift starts moving', () => {
  const { run, events } = throughRoute([77_000, 92_000, -44_000, 43_000, -47_000, 42_000]);
  const contact = events.findIndex(event => event.kind === 'contact' && event.box === 1);
  const depart = events.findIndex(event => event.kind === 'departure');
  const loss = events.findIndex(event => event.kind === 'lost' && event.box === 1 && event.reason === 'slip');
  assert.ok(contact >= 0 && contact < depart && depart < loss);
  assert.ok(run.result.delivered < 6);
  assert.deepEqual(replay(route, run.trace), run.result);
});

test('replay rejects missing, repeated and out-of-phase release steps', () => {
  assert.equal(replay(route, []), null);
  assert.equal(replay(route, [0, 0, 1, 2, 3, 4]), null);
  assert.equal(replay(route, [0, 1, 2, 3, 4, 5]), null);
});


test('the same load after unloading reads as balanced or right-heavy before the third drop', () => {
  const left = throughRoute([-60_000, 18_000, -47_000, 5_000, -45_000, -18_000]);
  const right = throughRoute([-60_000, 18_000, 66_000, 5_000, -45_000, -18_000]);
  assert.deepEqual(left.run.trace.slice(0, 2), right.run.trace.slice(0, 2));
  assert.equal(left.predictions[2].loadSide, 'right');
  assert.equal(left.predictions[2].status, 'balanced');
  assert.equal(right.predictions[2].loadSide, 'right');
  assert.equal(right.predictions[2].status, 'right');
  assert.equal(left.run.result.delivered, 6);
  assert.equal(right.run.result.delivered, 3);
  assert.ok(right.events.some(event => event.kind === 'lost' && event.reason === 'slip'));
  for (const { run } of [left, right]) assert.deepEqual(replay(route, run.trace), run.result);
});

test('the preview uses the same edge and stacking geometry as a real drop and leaves the run untouched', () => {
  const run = createRun(route);
  const before = structuredClone(run);
  assert.equal(predictDrop(run).surface, 0);
  assert.deepEqual(run, before);
  step(run, true);
  while (run.phase !== 'aim') step(run);
  while (Math.abs(run.carriageX - run.deck[0].x) > 2_500) step(run);
  const preview = predictDrop(run);
  assert.equal(preview.surface, route.boxes[0].height);
  step(run, true);
  while (run.phase === 'fall') step(run);
  assert.equal(run.deck[1].support, 0);
  assert.equal(run.deck[1].bottom, preview.surface * 1_000);

  const edge = createRun(route);
  step(edge, true);
  while (edge.phase !== 'aim' || edge.carriageX < 125_000) step(edge);
  assert.equal(predictDrop(edge).status, 'miss');
  step(edge, true);
  while (edge.phase === 'fall') step(edge);
  assert.equal(edge.parcels[1].status, 'miss');
});

test('the contrast route rewards spreading the heavier cargo while the starter remains unchanged', () => {
  const rush = getRoute('rush-2');
  assert.deepEqual(rush.boxes.map(box => box.floor), [2, 7, 4, 4, 7, 7]);
  const centered = throughRoute([0, 0, 0, 0, 0, 0], rush).run;
  const spread = throughRoute([-60_000, 18_000, -42_000, 5_000, -45_000, -18_000], rush).run;
  assert.equal(centered.result.delivered, 6);
  assert.equal(spread.result.delivered, 6);
  assert.ok(spread.result.integrity >= centered.result.integrity + 50);
  assert.deepEqual(replay(rush, spread.trace), spread.result);
  assert.equal(route.boxes[1].floor, 4);
});

test('a centered fragile parcel consumes the entire balance window for the next heavy parcel', () => {
  const run = createRun(getRoute('rush-2'));
  while (run.tick < 28) step(run);
  step(run, true);
  while (run.phase !== 'aim' || Math.abs(run.carriageX) > 3_000) step(run);
  const preview = predictDrop(run);
  assert.equal(preview.status, 'fragile');
  assert.deepEqual(preview.targetZones, []);
  assert.equal(preview.fragileBlocksBalance, true);
});
