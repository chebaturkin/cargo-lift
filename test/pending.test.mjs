import assert from 'node:assert/strict';
import test from 'node:test';
import { createService } from '../public/service.mjs';

const trace = [11, 120, 600, 720, 1190, 1300];
const id = number => number.toString(16).padStart(24, '0');

function fixture(scope, saved, { blocked = false } = {}) {
  const storage = new Map(saved);
  const calls = [];
  const confirmed = new Set([id(99)]);
  const rejected = new Set();
  const key = 'cargo-lift:pending:17';
  const previous = { document: globalThis.document, localStorage: globalThis.localStorage };
  globalThis.document = { querySelector: () => ({ content: 'serverless' }) };
  const browserStorage = {
    get length() { return storage.size; },
    key: index => [...storage.keys()][index] ?? null,
    getItem: name => storage.get(name),
    setItem: (name, value) => storage.set(name, value),
    removeItem: name => storage.delete(name)
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      if (blocked) throw new Error('Storage access denied');
      return browserStorage;
    }
  });
  scope.after(() => {
    delete globalThis.localStorage;
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  const window = (player = 17) => createService({
    initData: 'test-launch', initDataUnsafe: { user: { id: player } },
    Serverless: { call(_endpoint, data, reply) {
      calls.push(data);
      if (confirmed.has(data.runId)) reply(null, {});
      else if (rejected.has(data.runId)) reply({ message: 'Round unavailable', parameters: { code: 'UNKNOWN_ROUND' } });
      else reply({ message: 'Network failure' });
    } }
  });
  return { key, storage, calls, confirmed, rejected, window };
}

test('offline recovery restores a bounded, validated queue for the current identity only', async t => {
  const legacy = Object.fromEntries(Array.from({ length: 14 }, (_, index) => [id(index), trace]));
  legacy[id(9)] = [14, 14, 16, 17, 18, 19];
  const otherKey = 'cargo-lift:pending:18';
  const { key, storage, calls, window } = fixture(t, [
    ['cargo-lift:pending:17', JSON.stringify(legacy)],
    [otherKey, JSON.stringify({ [id(49)]: trace })]
  ]);
  const service = window();
  const second = window();
  await service.sync();
  assert.deepEqual(calls.map(call => call.runId), Array.from({ length: 13 }, (_, index) => index + 1).filter(n => n !== 9).map(id));
  await assert.rejects(service.finish(id(20), trace));
  await assert.rejects(second.finish(id(21), trace));
  const accountKeys = [...storage.keys()].filter(name => name.startsWith(`${key}:`));
  assert.equal(accountKeys.length, 12);
  assert.equal(storage.has(`${key}:${id(2)}`), false);
  assert.equal(storage.has(key), false);
  assert.ok(storage.has(otherKey));
});

test('a confirmed retry removes the empty queue from storage', async t => {
  const { storage, calls, window } = fixture(t, [['cargo-lift:pending:17', JSON.stringify({ [id(99)]: trace })]]);
  await window().sync();
  assert.equal(storage.size, 0);
  assert.equal(calls.length, 1);
});

test('independent tabs remove only their own completed or rejected entry', async t => {
  const { calls, confirmed, rejected, window } = fixture(t);
  const first = window();
  const second = window();
  await assert.rejects(first.finish(id(1), trace));
  await assert.rejects(second.finish(id(2), trace));
  await assert.rejects(window(18).finish(id(3), trace));

  confirmed.add(id(1));
  await first.finish(id(1), trace);
  calls.length = 0;
  await window().sync();
  assert.deepEqual(calls.map(call => call.runId), [id(2)]);

  rejected.add(id(2));
  await assert.rejects(second.finish(id(2), trace), { code: 'UNKNOWN_ROUND' });
  calls.length = 0;
  await window().sync();
  assert.equal(calls.length, 0);
  await window(18).sync();
  assert.deepEqual(calls.map(call => call.runId), [id(3)]);
});

test('storage access denial keeps retryable traces in memory', async t => {
  const { calls, confirmed, window } = fixture(t, [], { blocked: true });
  const service = window();
  await assert.rejects(service.finish(id(1), trace));
  confirmed.add(id(1));
  const retry = await service.sync();
  assert.equal(retry[0]?.status, 'fulfilled');
  assert.deepEqual(await service.sync(), []);
  assert.deepEqual(calls.map(call => call.runId), [id(1), id(1)]);
});
