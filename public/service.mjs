const permanent = new Set(['INCOMPLETE_ROUND', 'UNKNOWN_ROUTE', 'UNKNOWN_ROUND']);
const REQUEST_TIMEOUT = 8_500;

async function callHttp(app, action, data) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(new URL('./api/action', document.baseURI), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: app.initData, action, data }),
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
  const player = app.initDataUnsafe?.user?.id;
  const key = Number.isSafeInteger(player) ? `cargo-lift:pending:${player}` : null;
  const inFlight = new Map();
  let pending = Object.create(null);
  if (key) {
    try { Object.assign(pending, JSON.parse(localStorage.getItem(key) || '{}')); } catch { /* Optional offline storage. */ }
  }

  const persist = () => {
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify(pending)); } catch { /* Keep the queue in this tab. */ }
  };

  function call(action, input = {}) {
    if (http) return callHttp(app, action, input);
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Telegram request timed out')), REQUEST_TIMEOUT);
      app.Serverless.call('lift', { ...input, action }, (error, value) => {
        clearTimeout(deadline);
        if (error) reject(Object.assign(new Error(error.message), { code: error.parameters?.code }));
        else resolve(value);
      });
    });
  }

  function finish(runId, trace) {
    if (inFlight.has(runId)) return inFlight.get(runId);
    pending[runId] = trace;
    persist();
    const request = call('finish', { runId, trace }).then(result => {
      delete pending[runId];
      persist();
      return result;
    }).catch(error => {
      if (permanent.has(error.code)) {
        delete pending[runId];
        persist();
      }
      throw error;
    }).finally(() => inFlight.delete(runId));
    inFlight.set(runId, request);
    return request;
  }

  return {
    lookup: code => call('lookup', code ? { code } : {}),
    open: route => call('open', { route }),
    finish,
    share: runId => call('share', { runId }),
    sync: () => Promise.allSettled(Object.entries(pending).map(([id, trace]) => finish(id, trace)))
  };
}
