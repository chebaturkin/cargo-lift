export function getTelegram() {
  const app = globalThis.Telegram?.WebApp;
  if (!app?.initData) return null;
  app.ready?.();
  app.expand?.();
  app.setHeaderColor?.('#ede8d9');
  app.setBackgroundColor?.('#e4dfd1');
  return app;
}

export function haptic(app, event) {
  if (!app?.isVersionAtLeast?.('6.1')) return;
  if (event.kind === 'contact') app.HapticFeedback?.impactOccurred(event.mass >= 5 ? 'medium' : 'light');
  if (event.kind === 'lost') app.HapticFeedback?.notificationOccurred('warning');
  if (event.kind === 'arrival') app.HapticFeedback?.impactOccurred('light');
}
