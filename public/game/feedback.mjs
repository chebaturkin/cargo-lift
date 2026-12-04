const sounds = {
  release: { frequency: 490, end: 240, duration: .07, level: .034, wave: 'square' },
  contact: { frequency: 154, end: 53, duration: .18, level: .15, wave: 'triangle' },
  damage: { frequency: 325, end: 89, duration: .11, level: .08, wave: 'sawtooth' },
  lost: { frequency: 123, end: 31, duration: .27, level: .14, wave: 'triangle' },
  arrival: { frequency: 587, end: 560, duration: .23, level: .08, wave: 'sine' }
};

export function createFeedback() {
  let audio;
  let enabled = false;
  try { enabled = localStorage.getItem('cargo-lift:sound') === 'on'; } catch { /* Storage can be disabled. */ }

  function unlock() {
    if (!enabled) return;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* Motion still provides feedback without Web Audio. */ }
  }

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem('cargo-lift:sound', enabled ? 'on' : 'off'); } catch { /* Optional preference. */ }
    unlock();
    return enabled;
  }

  function play(event) {
    const sound = sounds[event.kind];
    if (!sound || !enabled || audio?.state !== 'running') return;
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const low = event.mass && event.mass >= 5 ? .71 : 1;
    oscillator.type = sound.wave;
    oscillator.frequency.setValueAtTime(sound.frequency * low, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.end * low, now + sound.duration);
    gain.gain.setValueAtTime(.001, now);
    gain.gain.exponentialRampToValueAtTime(sound.level, now + .008);
    gain.gain.exponentialRampToValueAtTime(.001, now + sound.duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + sound.duration + .01);
  }

  return { isEnabled: () => enabled, unlock, toggle, play };
}
