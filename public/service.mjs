import { createPendingRuns } from './game/pending.mjs';

const permanent = new Set(['INCOMPLETE_ROUND', 'UNKNOWN_ROUTE', 'UNKNOWN_ROUND']);
const REQUEST_TIMEOUT = 8_500;

export function isPermanentFinishError(error) {
  return permanent.has(error?.code);
}

async function callHttp(endpoint, initData, action, data) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData, action, data }),
      signal: controller.signal
    });
    const value = await response.json().catch(() => null);
    if (!response.ok || !value) throw Object.assign(new Error(value?.error ?? 'Серверный режим пока недоступен'), { code: value?.code });
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

export function createService(app) {
  const transport = document.querySelector('meta[name="lift-transport"]')?.content;
  const http = transport === 'http';
  if (!app?.initData || transport === 'demo' || (!http && typeof app.Serverless?.call !== 'function')) return null;
  const base = http ? new URL('./', document.baseURI) : null;
  const endpoint = base && new URL('./api/action', base);
  const pending = createPendingRuns(app.initDataUnsafe?.user?.id, base?.pathname);
  const inFlight = new Map();

  function call(action, input = {}) {
    if (endpoint) return callHttp(endpoint, app.initData, action, input);
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Telegram request timed out')), REQUEST_TIMEOUT);
      app.Serverless.call('lift', { ...input, action }, (error, value) => {
        clearTimeout(deadline);
        if (error) reject(Object.assign(new Error(error.message), { code: error.parameters?.code }));
        else resolve(value);
      });
    });
  }

  function sendFinish(runId, trace) {
    if (inFlight.has(runId)) return inFlight.get(runId);
    const request = call('finish', { runId, trace }).then(result => {
      pending.remove(runId);
      return result;
    }).catch(error => {
      if (isPermanentFinishError(error)) pending.remove(runId);
      throw error;
    }).finally(() => inFlight.delete(runId));
    inFlight.set(runId, request);
    return request;
  }

  return {
    lookup: code => call('lookup', code ? { code } : {}),
    leaderboard: route => call('leaderboard', route ? { route } : {}),
    open: (route, { solo = false } = {}) => call('open', solo ? { route, challenge: false } : { route }),
    finish(runId, trace) {
      if (!inFlight.has(runId)) pending.add(runId, trace);
      return sendFinish(runId, trace);
    },
    share: runId => call('share', { runId }),
    sync: () => Promise.allSettled(pending.entries().map(([id, { trace }]) => sendFinish(id, trace)))
  };
}
