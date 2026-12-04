const immersiveRequested = new WeakSet();
const vibrationKey = 'cargo-lift:vibration';
const vibrationDurations = { release: 6, contact: 12, lost: 45, arrival: 7, delivered: 18, finish: 10 };

export function getTelegram() {
  const app = globalThis.Telegram?.WebApp;
  if (!app?.initData) return null;
  app.ready?.();
  app.expand?.();
  const surface = getComputedStyle(document.documentElement).getPropertyValue('--page').trim() || '#f3ece1';
  app.setHeaderColor?.(surface);
  app.setBackgroundColor?.(surface);
  return app;
}

export function requestImmersive(app) {
  if (!app || app.isFullscreen || immersiveRequested.has(app)) return;
  immersiveRequested.add(app);

  const expand = () => {
    try { app.expand?.(); } catch { /* The regular web layout remains available. */ }
  };
  if (!app.isVersionAtLeast?.('8.0') || typeof app.requestFullscreen !== 'function') {
    expand();
    return;
  }

  let pending = true;
  const clear = () => {
    pending = false;
    app.offEvent?.('fullscreenFailed', failed);
    app.offEvent?.('fullscreenChanged', changed);
  };
  const failed = ({ error } = {}) => {
    if (!pending) return;
    clear();
    if (error !== 'ALREADY_FULLSCREEN' && !app.isFullscreen) expand();
  };
  const changed = () => { if (pending && app.isFullscreen) clear(); };
  try {
    app.onEvent?.('fullscreenFailed', failed);
    app.onEvent?.('fullscreenChanged', changed);
    app.requestFullscreen();
    changed();
  } catch {
    failed();
  }
}

export function haptic(app, event) {
  const api = app?.HapticFeedback;
  if (!api || !app.isVersionAtLeast?.('6.1')) return false;
  if (event.kind === 'release' && typeof api.selectionChanged === 'function') {
    api.selectionChanged();
    return true;
  }
  if (event.kind === 'lost' && typeof api.notificationOccurred === 'function') {
    api.notificationOccurred('warning');
    return true;
  }

  let intensity;
  if (event.kind === 'contact') intensity = event.mass >= 5 ? 'heavy' : 'light';
  if (event.kind === 'delivered') intensity = 'medium';
  if (event.kind === 'arrival' || event.kind === 'finish') intensity = 'light';
  if (!intensity || typeof api.impactOccurred !== 'function') return false;
  api.impactOccurred(intensity);
  return true;
}

export function createHaptics(app, storage) {
  let enabled = true;
  let lastDelivery = -Infinity;
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    enabled = storage?.getItem(vibrationKey) !== 'off';
  } catch { /* A blocked store can keep the preference in memory. */ }

  function toggle() {
    enabled = !enabled;
    try { storage?.setItem(vibrationKey, enabled ? 'on' : 'off'); } catch { /* Optional preference. */ }
    return enabled;
  }

  function play(event) {
    if (!enabled) return;
    if (event.kind === 'delivered') {
      const now = performance.now();
      if (now - lastDelivery < 125) return;
      lastDelivery = now;
    }
    try { if (haptic(app, event)) return; } catch { /* Try the browser's vibration API. */ }
    const heavy = event.kind === 'contact' && event.mass >= 5;
    const duration = heavy ? 34 : vibrationDurations[event.kind];
    try { if (duration) globalThis.navigator?.vibrate?.(duration); } catch { /* Vibration is optional. */ }
  }

  return { isEnabled: () => enabled, toggle, play };
}
