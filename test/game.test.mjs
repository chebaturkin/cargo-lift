import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ROUTE, getRoute } from '../tgcloud/lib/game/routes.js';
import { createRun, replay, step } from '../tgcloud/lib/game/simulation.js';

const route = getRoute(DEFAULT_ROUTE);

function throughRoute(targets) {
  const run = createRun(route);
  const events = [];
  for (let frame = 0; frame < 5_000 && run.phase !== 'finished'; frame++) {
    const target = targets[run.nextBox];
    const release = run.phase === 'aim' && Math.abs(run.carriageX - target) < 3_000;
    events.push(...step(run, release));
  }
  assert.equal(run.phase, 'finished');
  return { run, events };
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
