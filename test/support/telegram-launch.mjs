import { createHmac } from 'node:crypto';

export function signedLaunch(token, player, at, start = '') {
  const fields = new URLSearchParams({ user: JSON.stringify({ id: player, first_name: 'Local test' }), auth_date: String(Math.floor(at / 1000)), query_id: `test-${player}` });
  if (start) fields.set('start_param', start);
  fields.sort();
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const message = [...fields].map(record => record.join('=')).join('\n');
  fields.set('hash', createHmac('sha256', key).update(message).digest('hex'));
  return fields.toString();
}
