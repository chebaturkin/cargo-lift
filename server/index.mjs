import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReferrals, ReferralError } from '../tgcloud/lib/referrals.js';
import { openLiftStore } from './store.mjs';
import { authenticateTelegram } from './telegram-auth.mjs';

const DEFAULT_PUBLIC = fileURLToPath(new URL('../dist', import.meta.url));
const MAX_BODY_BYTES = 24 * 1024;
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};
const referralErrors = {
  UNKNOWN_ACTION: [404, 'Действие не найдено'],
  UNKNOWN_INVITE: [404, 'Приглашение недоступно'],
  UNKNOWN_ROUND: [404, 'Рейс не найден'],
  UNKNOWN_ROUTE: [404, 'Маршрут недоступен'],
  INCOMPLETE_ROUND: [422, 'Рейс не завершён'],
  EARLY_ROUND: [409, 'Рейс ещё в пути'],
  UNAUTHENTICATED: [401, 'Открой Drop Duty снова из Telegram'],
  INVITES_UNAVAILABLE: [503, 'Приглашения пока недоступны']
};
const refuse = (status, message, code) => Object.assign(new Error(message), { status, code });

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const mediaType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') throw refuse(415, 'Ожидается запрос приложения');
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      request.resume();
      throw refuse(413, 'Запрос слишком большой');
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw refuse(400, 'Не удалось прочитать запрос');
  }
}

function respondError(response, error) {
  if (error instanceof ReferralError) {
    const [status, message] = referralErrors[error.code] ?? [500, 'Рейс не удалось сохранить'];
    return sendJson(response, status, { error: message, code: error.code });
  }
  if (error.status) return sendJson(response, error.status, { error: error.message, code: error.code });
  return sendJson(response, 500, { error: 'Рейс не удалось сохранить' });
}

export function createLiftServer({ token, botUsername = 'ParcelLiftBot', databasePath = ':memory:',
  publicRoot = DEFAULT_PUBLIC, serverlessPreview = false, clock = Date.now } = {}) {
  const root = resolve(publicRoot);
  const index = resolve(root, 'index.html');
  const store = token ? openLiftStore(databasePath) : null;
  const transport = store ? 'http' : serverlessPreview ? 'serverless' : 'demo';
  const referrals = store && createReferrals(store, { clock, botUsername: async () => botUsername });

  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/api/action') {
        if (request.method !== 'POST') throw refuse(405, 'Используй приложение');
        if (!referrals) throw refuse(503, 'Серверный режим пока недоступен');
        const { initData, action, data = {} } = await readJson(request);
        const identity = authenticateTelegram(initData, token, Math.floor(clock() / 1000));
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw refuse(400, 'Проверь данные рейса');
        return sendJson(response, 200, await referrals({ ...data, action }, identity));
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') throw refuse(405, 'Метод не поддерживается');
      if (url.pathname === '/healthz') {
        if (request.method === 'HEAD') return response.writeHead(200).end();
        return sendJson(response, 200, { ok: true });
      }
      const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      const path = resolve(root, `.${pathname}`);
      const type = contentTypes[extname(path)];
      if (!path.startsWith(`${root}${sep}`) || !type) throw refuse(404, 'Страница не найдена');
      let bytes = await readFile(path).catch(() => { throw refuse(404, 'Страница не найдена'); });
      if (path === index) {
        bytes = bytes.toString().replace(/(<meta name="lift-transport" content=")[a-z]+(">)/, `$1${transport}$2`);
      }
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      respondError(response, error);
    }
  });
  if (store) server.once('close', () => store.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 4392);
  const server = createLiftServer({
    token: process.env.TELEGRAM_BOT_TOKEN,
    botUsername: process.env.TELEGRAM_BOT_NAME,
    databasePath: process.env.LIFT_DATABASE_PATH ?? './data/lift.sqlite'
  });
  server.listen(port, host, () => console.log(`Drop Duty · http://${host}:${port}/`));
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}
