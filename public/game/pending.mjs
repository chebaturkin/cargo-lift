const MAX_PENDING = 12;
const MAX_REPLAY_TICK = 36_000;
const RUN_ID = /^[a-f0-9]{24}$/;

function isRunId(runId) {
  return typeof runId === 'string' && RUN_ID.test(runId);
}

function isTrace(trace) {
  return Array.isArray(trace) && trace.length === 6 && trace.every((tick, index) =>
    Number.isSafeInteger(tick) && tick >= 0 && tick <= MAX_REPLAY_TICK && (index === 0 || tick > trace[index - 1]));
}

function parse(raw) {
  try { return JSON.parse(raw); }
  catch { return null; }
}

function readStorage() {
  try { return globalThis.localStorage; }
  catch { return null; }
}

export function createPendingRuns(player, path = '/') {
  const mount = path === '/' ? '' : `:${path}`;
  const legacyKey = `cargo-lift:pending:${player}${mount}`;
  const prefix = `${legacyKey}:`;
  const storage = Number.isSafeInteger(player) && player > 0 ? readStorage() : null;
  const memory = new Map();
  let lastAdded = 0;

  function read(runId) {
    try {
      const entry = parse(storage?.getItem(prefix + runId));
      if (Number.isSafeInteger(entry?.added) && entry.added >= 0 && isTrace(entry.trace)) return entry;
    } catch { /* The in-memory queue is still available. */ }
    return null;
  }

  function write(runId, entry) {
    if (storage) {
      try {
        storage.setItem(prefix + runId, JSON.stringify(entry));
        memory.delete(runId);
        return true;
      } catch { /* Store the entry in this tab. */ }
    }
    memory.set(runId, entry);
    return false;
  }

  function remove(runId) {
    if (!isRunId(runId)) return;
    memory.delete(runId);
    try { storage?.removeItem(prefix + runId); }
    catch { /* The server can safely reconcile a repeated confirmation. */ }
  }

  function entries() {
    const pending = new Map(memory);
    try {
      for (let index = 0; index < storage?.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(prefix)) continue;
        const runId = key.slice(prefix.length);
        if (!isRunId(runId) || pending.has(runId)) continue;
        const entry = read(runId);
        if (entry) pending.set(runId, entry);
      }
    } catch { /* Retry whichever traces this tab can still read. */ }
    const sorted = [...pending].sort(([leftId, left], [rightId, right]) =>
      left.added - right.added || leftId.localeCompare(rightId));
    if (sorted.length > MAX_PENDING) {
      for (const [runId] of sorted.splice(0, sorted.length - MAX_PENDING)) remove(runId);
    }
    return sorted;
  }

  function add(runId, trace) {
    if (!isRunId(runId) || !isTrace(trace) || memory.has(runId) || read(runId)) return;
    lastAdded = Math.max(lastAdded + 1, Date.now());
    write(runId, { added: lastAdded, trace: [...trace] });
    entries();
  }

  try {
    const saved = storage?.getItem(legacyKey);
    if (saved != null) {
      const legacy = Object.entries(parse(saved) ?? {}).filter(([runId, trace]) => isRunId(runId) && isTrace(trace));
      let migrated = true;
      for (const [index, [runId, trace]] of legacy.slice(-MAX_PENDING).entries()) {
        if (!read(runId) && !write(runId, { added: index, trace })) migrated = false;
      }
      if (migrated) storage.removeItem(legacyKey);
      entries();
    }
  } catch { /* Keep the legacy key if storage is temporarily inaccessible. */ }

  return { add, remove, entries };
}
