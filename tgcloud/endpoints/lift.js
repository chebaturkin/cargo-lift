import { api, db, EndpointError } from 'sdk';
import { createReferrals, ReferralError } from '../lib/referrals.js';

const handle = createReferrals(db, { botUsername: async () => (await api.getMe()).username });

export default async function endpoint(input, ctx) {
  try {
    return await handle(input, { player: ctx.initData?.user?.id, start: ctx.initData?.start_param });
  } catch (error) {
    if (error instanceof ReferralError) throw new EndpointError('Не удалось обработать рейс', { code: error.code });
    throw error;
  }
}
