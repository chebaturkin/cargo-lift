import { createHmac, timingSafeEqual } from 'node:crypto';

export function authenticateTelegram(initData, token, now = Math.floor(Date.now() / 1000)) {
  const invalid = () => Object.assign(new Error('Открой Лифт снова из Telegram'), { status: 401, code: 'UNAUTHENTICATED' });
  if (!token || typeof initData !== 'string' || initData.length > 18_000) throw invalid();
  const entries = new URLSearchParams(initData);
  const keys = [...entries.keys()];
  if (new Set(keys).size !== keys.length) throw invalid();

  const hash = entries.get('hash') ?? '';
  if (!/^[\da-f]{64}$/.test(hash)) throw invalid();
  entries.delete('hash');
  entries.sort();
  const message = [...entries].map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = createHmac('sha256', secret).update(message).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) throw invalid();

  const authDate = entries.get('auth_date') ?? '';
  const date = Number(authDate);
  if (!/^\d{1,12}$/.test(authDate) || date > now + 60 || date < now - 3600) throw invalid();
  let user;
  try {
    user = JSON.parse(entries.get('user'));
  } catch {
    throw invalid();
  }
  if (!Number.isSafeInteger(user?.id) || user.id < 1) throw invalid();
  return { player: user.id, start: entries.get('start_param') ?? '' };
}
