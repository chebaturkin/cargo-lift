import { DatabaseSync } from 'node:sqlite';
import { createReferrals } from '../../tgcloud/lib/referrals.js';

export const BOT = 'CargoLiftExampleBot';

export function createReferralStore() {
  const db = new DatabaseSync(':memory:');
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
  const handler = createReferrals({ run, get }, { clock: () => now, botUsername: async () => BOT });
  return {
    call: (player, action, input = {}, start = null) => handler({ ...input, action }, { player, start }),
    advance: (milliseconds = 60_000) => { now += milliseconds; },
    close: () => db.close()
  };
}
