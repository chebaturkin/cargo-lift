import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openLiftStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const database = new DatabaseSync(path);
  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY NOT NULL,
        player INTEGER NOT NULL,
        route TEXT NOT NULL,
        ruleset INTEGER NOT NULL,
        opened INTEGER NOT NULL,
        challenge TEXT,
        result TEXT,
        completed INTEGER,
        first_round INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_lift_first ON runs (player, first_round);
      CREATE INDEX IF NOT EXISTS idx_lift_finished ON runs (player, completed);
      CREATE INDEX IF NOT EXISTS idx_lift_comparison ON runs (challenge, completed);
      CREATE INDEX IF NOT EXISTS idx_lift_daily ON runs (route, ruleset, opened);

      CREATE TABLE IF NOT EXISTS challenges (
        code TEXT PRIMARY KEY NOT NULL,
        run_id TEXT NOT NULL UNIQUE,
        owner INTEGER NOT NULL,
        route TEXT NOT NULL,
        ruleset INTEGER NOT NULL,
        result TEXT NOT NULL
      );
    `);
  } catch (error) {
    database.close();
    throw error;
  }

  return {
    get: (sql, params) => database.prepare(sql).get(params),
    run: (sql, params) => ({ rows: database.prepare(sql).all(params) }),
    close: () => database.close()
  };
}
