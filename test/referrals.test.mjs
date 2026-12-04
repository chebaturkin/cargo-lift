import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createReferrals } from '../tgcloud/lib/referrals.js';
import { DEFAULT_ROUTE } from '../tgcloud/lib/game/routes.js';

const balanced = [190, 326, 778, 846, 1280, 1364];
const tilted = [77, 151, 601, 657, 1093, 1194];

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE runs (
      id TEXT PRIMARY KEY NOT NULL, player INTEGER NOT NULL, route TEXT NOT NULL, ruleset INTEGER NOT NULL,
      opened INTEGER NOT NULL, challenge TEXT, result TEXT, completed INTEGER, first_round INTEGER,
      UNIQUE (player, first_round)
    );
    CREATE TABLE challenges (
      code TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL UNIQUE, owner INTEGER NOT NULL,
      route TEXT NOT NULL, ruleset INTEGER NOT NULL, result TEXT NOT NULL
    );
  `);
  let now = 100_000;
  const run = async (sql, params) => ({ rows: db.prepare(sql).all(params) });
  const get = async (sql, params) => db.prepare(sql).get(params);
  const handler = createReferrals({ run, get }, { clock: () => now, botUsername: async () => 'CargoLiftExampleBot' });
  const call = (player, action, input = {}, start = null) => handler({ ...input, action }, { player, start });
  const open = (player, start = null) => call(player, 'open', { route: DEFAULT_ROUTE }, start);
  const advance = () => { now += 60_000; };

  async function ownerInvite() {
    const { runId } = await open(1);
    advance();
    const completion = await call(1, 'finish', { runId, trace: balanced });
    assert.equal(completion.result.delivered, 6);
    return call(1, 'share', { runId });
  }
  return { call, advance, open, ownerInvite };
}

test('a valid invitation reuses the saved route and earns a single activation after replay', async t => {
  const { call, advance, open, ownerInvite } = fixture(t);
  const invite = await ownerInvite();
  assert.equal(invite.url, `https://t.me/CargoLiftExampleBot?startapp=${invite.code}`);
  const challenge = await call(2, 'lookup', {}, invite.code);
  assert.equal(challenge.route, DEFAULT_ROUTE);
  assert.equal(challenge.ownerResult.delivered, 6);

  const { runId } = await open(2, invite.code);
  assert.equal((await call(1, 'lookup', { code: invite.code })).activations, 0);
  await assert.rejects(() => call(2, 'finish', { runId, trace: tilted }), { code: 'EARLY_ROUND' });
  advance();
  await assert.rejects(() => call(2, 'finish', { runId, trace: [] }), { code: 'INCOMPLETE_ROUND' });
  const outcome = await call(2, 'finish', { runId, trace: tilted, score: 9999 });
  assert.equal(outcome.activated, true);
  assert.equal(outcome.result.delivered, 5);
  assert.equal(outcome.comparison.delivered, 6);
  assert.deepEqual(await call(2, 'finish', { runId, trace: balanced }), outcome);
  assert.equal((await call(1, 'lookup', { code: invite.code })).activations, 1);
});

test('existing players and self-invites do not activate', async t => {
  const { call, advance, open, ownerInvite } = fixture(t);
  const invite = await ownerInvite();
  const previous = await open(2);
  advance();
  await call(2, 'finish', { runId: previous.runId, trace: balanced });
  const [self, existing] = await Promise.all([open(1, invite.code), open(2, invite.code)]);
  advance();
  const a = await call(1, 'finish', { runId: self.runId, trace: balanced });
  const b = await call(2, 'finish', { runId: existing.runId, trace: tilted });
  assert.equal(a.comparison, null);
  assert.equal(a.activated, false);
  assert.equal(b.comparison.delivered, 6);
  assert.equal(b.activated, false);
  assert.equal((await call(1, 'lookup', { code: invite.code })).activations, 0);
});

test('simultaneous valid finishes by one invitee count once', async t => {
  const { call, advance, open, ownerInvite } = fixture(t);
  const invite = await ownerInvite();
  const attempts = await Promise.all([open(2, invite.code), open(2, invite.code)]);
  advance();
  const results = await Promise.all(attempts.map(({ runId }) => call(2, 'finish', { runId, trace: tilted })));
  assert.equal(results.filter(result => result.activated).length, 1);
  assert.equal((await call(1, 'lookup', { code: invite.code })).activations, 1);
});

test('a request body cannot overwrite the signed invitation or round owner', async t => {
  const { call, advance, open, ownerInvite } = fixture(t);
  const invite = await ownerInvite();
  await assert.rejects(() => call(null, 'lookup', { code: invite.code }), { code: 'UNAUTHENTICATED' });
  const { runId } = await call(2, 'open', { route: DEFAULT_ROUTE, code: invite.code });
  advance();
  await assert.rejects(() => call(3, 'finish', { runId, trace: balanced }), { code: 'UNKNOWN_ROUND' });
  await assert.rejects(() => call(1, 'share', { runId }), { code: 'UNKNOWN_ROUND' });
  const result = await call(2, 'finish', { runId, trace: balanced });
  assert.equal(result.activated, false);
  assert.equal(result.comparison, null);
  await assert.rejects(() => call(1, 'lookup', { code: 'invalid' }), { code: 'UNKNOWN_INVITE' });
});
