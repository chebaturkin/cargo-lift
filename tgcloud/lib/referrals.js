import { dailyRouteId, dailyStart, getRoute } from './game/routes.js';
import { replay, STEP_MS } from './game/simulation.js';

const ROUND_ID = /^[a-f0-9]{24}$/;
const INVITE = /^lift_([a-f0-9]{24})$/;
const BOT_USERNAME = /^[a-z0-9_]{5,32}$/i;
const DAY_MS = 86_400_000;
const LEADERBOARD_SIZE = 10;

export class ReferralError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const fail = code => { throw new ReferralError(code); };
const bind = params => Object.fromEntries(Object.entries(params).map(([key, value]) => [`:${key}`, value]));

export function createReferrals(db, { clock = Date.now, botUsername }) {
  const get = (sql, params) => db.get(sql, bind(params));
  const run = (sql, params) => db.run(sql, bind(params));

  function getInvite(value) {
    const code = typeof value === 'string' ? INVITE.exec(value)?.[1] : null;
    if (!code) return null;
    return get('SELECT code, owner, route, ruleset, result FROM challenges WHERE code = :code', { code });
  }

  async function getRound(runId, player) {
    if (typeof runId !== 'string' || !ROUND_ID.test(runId)) fail('UNKNOWN_ROUND');
    const record = await get(`SELECT id, route, ruleset, opened, challenge, result, completed, first_round
      FROM runs WHERE id = :id AND player = :player`, { id: runId, player });
    if (!record) fail('UNKNOWN_ROUND');
    return record;
  }

  async function lookup(input, caller) {
    const invite = await getInvite(input.code ?? caller.start);
    if (!invite) fail('UNKNOWN_INVITE');
    const own = invite.owner === caller.player;
    const params = { code: invite.code, owner: invite.owner };
    const [friend, count] = own ? await Promise.all([
      get(`SELECT result FROM runs WHERE challenge = :code AND player <> :owner AND completed IS NOT NULL
        ORDER BY completed DESC, id DESC LIMIT 1`, params),
      get('SELECT count(*) AS total FROM runs WHERE challenge = :code AND player <> :owner AND first_round = 1', params)
    ]) : [null, null];
    return {
      route: invite.route,
      ruleset: invite.ruleset,
      ownerResult: JSON.parse(invite.result),
      own,
      friendResult: friend ? JSON.parse(friend.result) : null,
      activations: count?.total ?? null
    };
  }

  async function open(input, caller) {
    const route = getRoute(input.route);
    if (!route) fail('UNKNOWN_ROUTE');
    const start = dailyStart(route.id);
    if (start !== null && start > caller.now) fail('UNKNOWN_ROUTE');
    const invite = input.challenge === false ? null : await getInvite(caller.start);
    const challenge = invite?.route === route.id && invite.ruleset === route.ruleset && invite.owner !== caller.player ? invite.code : null;
    const result = await run(`INSERT INTO runs (id, player, route, ruleset, opened, challenge)
      VALUES (lower(hex(randomblob(12))), :player, :route, :ruleset, :opened, :challenge) RETURNING id`, {
      player: caller.player, route: route.id, ruleset: route.ruleset, opened: caller.now, challenge
    });
    return { runId: result.rows[0].id };
  }

  async function outcome(record) {
    const invite = record.challenge && await get('SELECT result FROM challenges WHERE code = :code', { code: record.challenge });
    return {
      runId: record.id,
      result: JSON.parse(record.result),
      activated: Boolean(record.first_round && invite),
      comparison: invite ? JSON.parse(invite.result) : null
    };
  }

  async function finish(input, caller) {
    const record = await getRound(input.runId, caller.player);
    if (record.completed !== null) return outcome(record);
    const route = getRoute(record.route);
    if (!route || route.ruleset !== record.ruleset) fail('UNKNOWN_ROUTE');
    const result = replay(route, input.trace);
    if (!result) fail('INCOMPLETE_ROUND');
    if (caller.now - record.opened + 2_500 < (result.durationTicks - input.trace[0]) * STEP_MS) fail('EARLY_ROUND');
    const updated = await run(`UPDATE runs SET result = :result, completed = :at,
        first_round = CASE WHEN NOT EXISTS (
          SELECT 1 FROM runs AS prior WHERE prior.player = :player AND prior.completed IS NOT NULL
        ) THEN 1 END
      WHERE id = :id AND player = :player AND completed IS NULL
      RETURNING id, challenge, result, first_round`, {
      result: JSON.stringify(result), at: caller.now, player: caller.player, id: record.id
    });
    return outcome(updated.rows[0] ?? await getRound(record.id, caller.player));
  }

  async function share(input, caller) {
    const record = await getRound(input.runId, caller.player);
    if (record.completed === null) fail('UNKNOWN_ROUND');
    const username = await botUsername();
    if (!BOT_USERNAME.test(username ?? '')) fail('INVITES_UNAVAILABLE');
    const insert = await run(`INSERT INTO challenges (code, run_id, owner, route, ruleset, result)
      VALUES (lower(hex(randomblob(12))), :run, :owner, :route, :ruleset, :result)
      ON CONFLICT(run_id) DO NOTHING RETURNING code`, {
      run: record.id, owner: caller.player, route: record.route, ruleset: record.ruleset, result: record.result
    });
    const invite = insert.rows[0] ?? await get('SELECT code FROM challenges WHERE run_id = :run AND owner = :owner', { run: record.id, owner: caller.player });
    const code = `lift_${invite.code}`;
    return { code, url: `https://t.me/${username}?startapp=${code}` };
  }

  async function leaderboard(input, caller) {
    const id = input.route === undefined ? dailyRouteId(caller.now) : input.route;
    const start = dailyStart(id);
    if (start === null || start > caller.now) fail('UNKNOWN_ROUTE');
    const route = getRoute(id);
    if (!route) fail('UNKNOWN_ROUTE');

    // Completion may arrive after midnight. Only the server's opening time assigns a day.
    const { rows } = await run(`
      WITH scores AS (
        SELECT id, player, completed,
          json_extract(result, '$.delivered') AS delivered,
          json_extract(result, '$.integrity') AS integrity
        FROM runs
        WHERE route = :route AND ruleset = :ruleset AND opened >= :start AND opened < :end
          AND completed IS NOT NULL AND result IS NOT NULL
      ),
      attempts AS (
        SELECT *, ROW_NUMBER() OVER (
          PARTITION BY player ORDER BY delivered DESC, integrity DESC, completed, id
        ) AS attempt
        FROM scores
      ),
      standings AS (
        SELECT delivered, integrity, player = :viewer AS own,
          RANK() OVER (ORDER BY delivered DESC, integrity DESC) AS rank,
          ROW_NUMBER() OVER (ORDER BY delivered DESC, integrity DESC, completed, id) AS position
        FROM attempts
        WHERE attempt = 1
      )
      SELECT rank, delivered, integrity, own
      FROM standings
      WHERE position <= :limit OR own
      ORDER BY position
    `, { route: id, ruleset: route.ruleset, start, end: start + DAY_MS, viewer: caller.player, limit: LEADERBOARD_SIZE });
    const entries = rows.map(({ rank, delivered, integrity, own }) => ({ rank, delivered, integrity, own: Boolean(own) }));
    return {
      route: id,
      date: route.date,
      entries: entries.slice(0, LEADERBOARD_SIZE),
      own: entries.find(entry => entry.own) ?? null
    };
  }

  const operations = { open, finish, share, lookup, leaderboard };
  return async (input, identity) => {
    if (!Number.isSafeInteger(identity?.player) || identity.player < 1) fail('UNAUTHENTICATED');
    if (!Object.hasOwn(operations, input?.action)) fail('UNKNOWN_ACTION');
    return operations[input.action](input, { ...identity, now: clock() });
  };
}
