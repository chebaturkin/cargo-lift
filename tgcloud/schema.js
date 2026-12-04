import { index, integer, table, text, uniqueIndex } from 'sdk/db';

export const runs = table('runs', {
  id: text('id').primaryKey(),
  player: integer('player').notNull(),
  route: text('route').notNull(),
  ruleset: integer('ruleset').notNull(),
  opened: integer('opened').notNull(),
  challenge: text('challenge'),
  result: text('result'),
  completed: integer('completed'),
  firstRound: integer('first_round')
}, row => ({
  first: uniqueIndex('idx_lift_first').on(row.player, row.firstRound),
  finished: index('idx_lift_finished').on(row.player, row.completed),
  comparison: index('idx_lift_comparison').on(row.challenge, row.completed),
  daily: index('idx_lift_daily').on(row.route, row.ruleset, row.opened)
}));

export const challenges = table('challenges', {
  code: text('code').primaryKey(),
  runId: text('run_id').notNull().unique(),
  owner: integer('owner').notNull(),
  route: text('route').notNull(),
  ruleset: integer('ruleset').notNull(),
  result: text('result').notNull()
});
