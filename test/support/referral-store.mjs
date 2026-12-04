import { createReferrals } from '../../tgcloud/lib/referrals.js';
import { openLiftStore } from '../../server/store.mjs';

export const BOT = 'CargoLiftExampleBot';

export function createReferralStore() {
  const db = openLiftStore(':memory:');
  let now = 100_000;
  const handler = createReferrals(db, { clock: () => now, botUsername: async () => BOT });
  return {
    call: (player, action, input = {}, start = null) => handler({ ...input, action }, { player, start }),
    advance: (milliseconds = 60_000) => { now += milliseconds; },
    close: db.close
  };
}
