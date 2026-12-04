const sounds = {
  release: { frequency: 510, end: 290, duration: .055, level: .028, wave: 'square' },
  contact: { frequency: 210, end: 83, duration: .12, level: .12, wave: 'triangle' },
  clean: { frequency: 610, end: 742, duration: .075, level: .032, wave: 'sine' },
  heavy: { frequency: 142, end: 57, duration: .18, level: .17, wave: 'triangle' },
  damage: { frequency: 370, end: 126, duration: .09, level: .052, wave: 'sawtooth' },
  lost: { frequency: 118, end: 44, duration: .20, level: .10, wave: 'triangle' },
  arrival: { frequency: 380, end: 340, duration: .09, level: .048, wave: 'triangle' },
  delivered: { frequency: 623, end: 783, duration: .15, level: .077, wave: 'sine' },
  finish: { frequency: 184, end: 75, duration: .16, level: .075, wave: 'triangle' }
};

export function createFeedback() {
  let audio;
  let volume;
  let enabled = false;
  let lastDelivery = -Infinity;
  try { enabled = localStorage.getItem('cargo-lift:sound') === 'on'; } catch { /* Storage can be disabled. */ }

  function unlock() {
    if (!enabled) return;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (!volume) {
        volume = audio.createGain();
        volume.connect(audio.destination);
      }
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* Motion still provides feedback without Web Audio. */ }
  }

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem('cargo-lift:sound', enabled ? 'on' : 'off'); } catch { /* Optional preference. */ }
    unlock();
    if (volume) volume.gain.value = Number(enabled);
    return enabled;
  }

  function play(event) {
    const heavy = event.kind === 'contact' && event.mass >= 5;
    const sound = sounds[heavy ? 'heavy' : event.kind];
    if (!sound || !enabled || !volume || audio?.state !== 'running') return;
    let start = audio.currentTime;
    if (event.kind === 'delivered') {
      // One confirmation chord per stop, even if several parcels share the address.
      if (start - lastDelivery < .12) return;
      lastDelivery = start;
      start += .08;
    }
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = sound.wave;
    oscillator.frequency.setValueAtTime(sound.frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(sound.end, start + sound.duration);
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(sound.level, start + .008);
    gain.gain.exponentialRampToValueAtTime(.001, start + sound.duration);
    oscillator.connect(gain).connect(volume);
    oscillator.start(start);
    oscillator.stop(start + sound.duration + .01);
  }

  return { isEnabled: () => enabled, unlock, toggle, play };
}
