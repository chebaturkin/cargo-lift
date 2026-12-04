import { DECK_HALF_WIDTH, UNITS_PER_PIXEL } from './simulation.js';

const width = 384;
const height = 432;
const center = width / 2;
const deckY = 312;
const scale = 1 / UNITS_PER_PIXEL;
const doorHalfWidth = 65;
const unloadStart = 11;
const unloadEnd = 41;
const closeStart = 47;
const closeEnd = 64;
const signal = '#d1f866';
const aimColor = { balanced: signal, left: '#e8b477', right: '#e8b477', miss: '#ff9b88', fragile: '#ff9b88' };

const carton = {
  light: { face: '#ccaa70', side: '#a8804b', top: '#e5c38c', mark: '#55412c' },
  heavy: { face: '#ae8051', side: '#795331', top: '#c89964', mark: '#432c1d' },
  fragile: { face: '#dbb47e', side: '#ae794e', top: '#eac691', mark: '#922e29' }
};

function polygon(ctx, color, ...points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
}

function bolt(ctx, x, y) {
  ctx.fillStyle = '#222d30';
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#778783';
  ctx.fillRect(x - 2, y - 1, 4, 1);
}

function progress(tick, from, to) {
  return Math.min(1, Math.max(0, (tick - from) / (to - from)));
}

function ease(value) {
  return value * value * (3 - 2 * value);
}

function doorLeaf(ctx, x, right) {
  const coating = ctx.createLinearGradient(x, 0, x + 113, 0);
  coating.addColorStop(0, right ? '#202728' : '#283537');
  coating.addColorStop(1, right ? '#283537' : '#202728');
  ctx.fillStyle = coating;
  ctx.fillRect(x, 123, 113, 236);
  ctx.fillStyle = '#445651';
  ctx.fillRect(x + 3, 125, 2, 232);
  ctx.fillRect(x + 8, 125, 97, 2);
  ctx.fillStyle = '#111a1b';
  ctx.fillRect(x + (right ? 0 : 109), 123, 4, 236);
  ctx.fillStyle = '#566761';
  ctx.fillRect(x + (right ? 14 : 92), 206, 6, 25);
}

function floorDoors(ctx, run, reducedMotion) {
  let opening = 0;
  if (run.phase === 'arrival') {
    opening = reducedMotion ? (run.phaseTicks < closeEnd ? 1 : 0)
      : ease(progress(run.phaseTicks, 0, unloadStart)) * (1 - ease(progress(run.phaseTicks, closeStart, closeEnd)));
  }
  const gap = Math.round(opening * doorHalfWidth);
  ctx.fillStyle = '#354341';
  ctx.fillRect(68, 109, 248, 254);
  ctx.fillStyle = '#141c1e';
  ctx.fillRect(74, 115, 236, 248);
  ctx.save();
  ctx.beginPath();
  ctx.rect(78, 123, 228, 236);
  ctx.clip();
  if (gap) {
    const light = ctx.createLinearGradient(center, 123, center, deckY + 10);
    const delivering = run.outgoing.length > 0;
    light.addColorStop(0, delivering ? '#e5f593' : '#71817a');
    light.addColorStop(.63, delivering ? '#bcb573' : '#435553');
    light.addColorStop(1, delivering ? '#77714b' : '#233330');
    ctx.fillStyle = light;
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 236);
    ctx.fillStyle = delivering ? '#e4f6b2' : '#9aaca3';
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 2);
  }
  doorLeaf(ctx, 78 - gap, false);
  doorLeaf(ctx, 193 + gap, true);
  ctx.restore();
}

function shaft(ctx, run, reducedMotion) {
  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, '#101719');
  backdrop.addColorStop(.56, '#242d2e');
  backdrop.addColorStop(1, '#101719');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const light = ctx.createLinearGradient(0, 28, 0, 286);
  light.addColorStop(0, '#dce9c52b');
  light.addColorStop(1, '#dce9c500');
  polygon(ctx, light, [151, 34], [233, 34], [325, 280], [59, 280]);
  ctx.fillStyle = '#7b8977';
  ctx.fillRect(150, 31, 84, 2);

  const offset = run.phase === 'travel' && !reducedMotion ? (run.tripProgress * 550) % 120 : 0;
  ctx.fillStyle = '#495a59';
  ctx.fillRect(46, 0, 7, height);
  ctx.fillRect(331, 0, 7, height);
  for (let y = -29 + offset; y < height; y += 120) {
    ctx.fillStyle = '#344544';
    ctx.fillRect(54, y, 276, 3);
    ctx.fillStyle = '#626f69';
    ctx.fillRect(54, y + 3, 276, 1);
    bolt(ctx, 48, y + 4);
    bolt(ctx, 335, y + 4);
  }

  floorDoors(ctx, run, reducedMotion);

  for (const side of [0, width - 14]) {
    ctx.fillStyle = '#1c2528';
    ctx.fillRect(side, 0, 14, height);
    ctx.fillStyle = '#4b5d5c';
    ctx.fillRect(side + 3, 0, 3, height);
    for (let y = 16; y < height; y += 96) bolt(ctx, side + 7, y);
  }

  for (let i = 0; i < 9; i++) {
    const y = 142 + i * 22;
    ctx.fillStyle = i % 2 === 0 ? '#7a8a82' : '#4b5e5c';
    ctx.fillRect(25, y, i % 2 === 0 ? 12 : 7, 1);
    ctx.fillRect(width - 36, y, i % 2 === 0 ? 12 : 7, 1);
  }
}

function box(ctx, body, x, bottom, integrity = 100) {
  const colors = carton[body.kind];
  const left = Math.round(x - body.width / 2);
  const top = Math.round(bottom - body.height);
  const right = left + body.width;
  ctx.fillStyle = colors.face;
  ctx.fillRect(left, top, body.width, body.height);
  polygon(ctx, colors.top, [left, top], [left + 6, top - 5], [right + 6, top - 5], [right, top]);
  polygon(ctx, colors.side, [right, top], [right + 6, top - 5], [right + 6, bottom - 5], [right, bottom]);
  ctx.fillStyle = '#47352729';
  for (let y = top + 5; y < bottom; y += 8) ctx.fillRect(left + 2, y, body.width - 4, 1);
  ctx.strokeStyle = '#392d246b';
  ctx.lineWidth = 1;
  ctx.strokeRect(left + .5, top + .5, body.width - 1, body.height - 1);
  ctx.fillStyle = '#ecd6a8';
  ctx.fillRect(left + 5, top + 5, 22, 18);
  ctx.font = '700 13px "IBM Plex Sans", sans-serif';
  ctx.fillStyle = '#3a3023';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(body.floor).padStart(2, '0'), left + 8, top + 19);
  ctx.fillStyle = colors.mark;
  if (body.kind === 'fragile') {
    ctx.save();
    ctx.translate(right - 10, bottom - 13);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = colors.mark;
    ctx.strokeRect(-5, -5, 10, 10);
    ctx.restore();
    ctx.fillRect(right - 10, bottom - 17, 1.5, 4);
    ctx.fillRect(right - 10, bottom - 11.5, 1.5, 1.5);
  } else {
    const count = body.kind === 'heavy' ? 3 : 1;
    for (let i = 0; i < count; i++) ctx.fillRect(right - 8 - i * 3, bottom - 15, 2, 8);
  }
  if (integrity < 95) {
    ctx.strokeStyle = '#6e4632b0';
    ctx.beginPath();
    ctx.moveTo(right - 1, top + 15);
    ctx.lineTo(right - 10, top + 19);
    ctx.lineTo(right - 6, top + 23);
    ctx.lineTo(right - 18, top + 25);
    ctx.stroke();
  }
}

function landingGuide(ctx, run, preview, x, bottom) {
  const { status, surface, targetZones } = preview;
  for (const [start, end] of targetZones) {
    const left = center + start * scale;
    const right = center + end * scale;
    const cap = Math.min(2.5, (right - left) / 2);
    ctx.fillStyle = signal;
    ctx.fillRect(left, 91, right - left, 2.5);
    ctx.fillRect(left, 88, cap, 7);
    ctx.fillRect(right - cap, 88, cap, 7);
  }

  const localX = x - center;
  const angle = run.angle / 1000;
  const y = -surface;
  const contactX = center + localX * Math.cos(angle) - y * Math.sin(angle);
  const contactY = deckY + run.compression * scale + localX * Math.sin(angle) + y * Math.cos(angle);
  const color = aimColor[status];
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(x, bottom + 7);
  ctx.lineTo(contactX, contactY - 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.translate(contactX, contactY);
  ctx.beginPath();
  if (status === 'miss' || status === 'fragile') {
    ctx.moveTo(-6, -6);
    ctx.lineTo(6, 6);
    ctx.moveTo(6, -6);
    ctx.lineTo(-6, 6);
  } else {
    ctx.moveTo(-10, -5);
    ctx.lineTo(0, 0);
    ctx.lineTo(10, -5);
  }
  ctx.stroke();
  ctx.restore();
}

function carriage(ctx, run, preview, mastery) {
  ctx.fillStyle = '#232e30';
  ctx.fillRect(22, 64, 340, 23);
  ctx.fillStyle = '#9baba1';
  ctx.fillRect(23, 65, 338, 3);
  ctx.fillStyle = '#50615d';
  ctx.fillRect(23, 81, 338, 3);
  [28, 355].forEach(x => bolt(ctx, x, 75));
  const x = center + run.carriageX * scale;
  ctx.fillStyle = '#354851';
  ctx.fillRect(x - 23, 67, 46, 24);
  ctx.fillStyle = mastery ? '#ae7039' : '#a7793a';
  ctx.fillRect(x - 23, 67, 46, 4);
  ctx.fillStyle = mastery ? '#eed9ac' : '#dfb461';
  ctx.fillRect(x - 20, 72, 40, 16);
  if (mastery) {
    ctx.fillStyle = '#a87838';
    ctx.fillRect(x - 20, 84, 40, 3);
    ctx.fillStyle = '#905b36';
    ctx.fillRect(x - 18, 74, 4, 9);
    ctx.fillRect(x + 14, 74, 4, 9);
  }
  ctx.fillStyle = '#614b30';
  for (let i = -10; i <= 10; i += 5) ctx.fillRect(x + i, 76, 2, 7);

  if (run.phase === 'aim') {
    const body = run.route.boxes[run.nextBox];
    const bottom = deckY - 153;
    ctx.fillStyle = '#647b86';
    ctx.fillRect(x - 2, 87, 4, bottom - body.height - 86);
    ctx.fillStyle = '#d5a649';
    ctx.fillRect(x - 9, bottom - body.height - 6, 18, 5);
    box(ctx, body, x, bottom);
    if (preview) landingGuide(ctx, run, preview, x, bottom);
  } else {
    ctx.fillStyle = '#647b86';
    ctx.fillRect(x - 1, 87, 2, 14);
    ctx.fillStyle = '#d5a649';
    ctx.fillRect(x - 9, 100, 8, 3);
    ctx.fillRect(x + 2, 100, 8, 3);
  }
}

function contactPulse(ctx, impact, age, reducedMotion) {
  if (!impact || age >= 15) return;
  const fade = 1 - age / 15;
  const radius = reducedMotion ? 20 : 13 + (1 - fade) * (18 + impact.mass * 3);
  ctx.save();
  ctx.globalAlpha = fade * .88;
  ctx.strokeStyle = impact.clean ? signal : '#fff0bd';
  ctx.lineWidth = impact.clean ? 3.2 : 2.2;
  ctx.beginPath();
  ctx.ellipse(impact.x, impact.y, radius, radius * .27, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (!reducedMotion) {
    for (const direction of [-1, 1]) {
      const x = impact.x + direction * radius * .82;
      ctx.beginPath();
      ctx.moveTo(x, impact.y - 2);
      ctx.lineTo(x + direction * 7, impact.y - 7 - (1 - fade) * 5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function springOffset(impact, age, reducedMotion) {
  if (!impact || reducedMotion || age >= 26) return 0;
  const strength = Math.min(13, impact.mass * 2);
  return strength * (1 - age / 26) ** 2.5 * Math.cos(age / 3.8);
}

function deckSprings(ctx, base, angle) {
  const mount = 365;
  ctx.save();
  for (const side of [-1, 1]) {
    const x = center + side * 73;
    const top = base + Math.sin(angle) * side * 73 + 14;
    const coilHeight = Math.max(6, mount - top - 7);
    ctx.fillStyle = '#597581';
    ctx.fillRect(x - 14, mount - 1, 28, 5);
    ctx.fillStyle = '#667e89';
    ctx.fillRect(x - 5, top, 10, coilHeight + 9);
    ctx.strokeStyle = '#5b4731';
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, top + 2);
    for (let turn = 0; turn < 8; turn++) {
      ctx.lineTo(x + (turn % 2 ? 9 : -9), top + 2 + coilHeight * (turn + .5) / 8);
    }
    ctx.lineTo(x, top + 2 + coilHeight);
    ctx.stroke();
    ctx.strokeStyle = '#f1cb80';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
}

function platform(ctx, run, impact, reducedMotion) {
  const age = impact ? run.tick - impact.tick : 0;
  const angle = run.angle / 1000;
  const base = deckY + run.compression * scale + springOffset(impact, age, reducedMotion);
  deckSprings(ctx, base, angle);
  ctx.save();
  ctx.translate(center, base);
  ctx.rotate(angle);
  ctx.fillStyle = '#344b53';
  ctx.fillRect(-DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 20);
  ctx.fillStyle = '#f3ead2';
  ctx.fillRect(-DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 3);
  ctx.fillStyle = '#758b8e';
  ctx.fillRect(-DECK_HALF_WIDTH + 4, 4, (DECK_HALF_WIDTH - 4) * 2, 9);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-DECK_HALF_WIDTH + 4, 13, (DECK_HALF_WIDTH - 4) * 2, 7);
  ctx.clip();
  ctx.fillStyle = '#b6d864';
  ctx.fillRect(-DECK_HALF_WIDTH, 13, DECK_HALF_WIDTH * 2, 7);
  for (let x = -DECK_HALF_WIDTH - 9; x < DECK_HALF_WIDTH; x += 16) {
    polygon(ctx, '#273135', [x, 20], [x + 7, 20], [x + 13, 13], [x + 6, 13]);
  }
  ctx.restore();
  for (const body of run.fallingOff) {
    if (body.time > 20 || run.parcels[body.index].status !== 'slip') continue;
    const edge = Math.sign(body.x) * DECK_HALF_WIDTH;
    const inside = edge - Math.sign(edge) * 20;
    ctx.fillStyle = '#a23929';
    ctx.fillRect(Math.min(edge, inside), 0, 20, 4);
  }
  contactPulse(ctx, impact, age, reducedMotion);
  for (const body of run.deck) box(ctx, body, body.x * scale, -body.bottom * scale, run.parcels[body.index].integrity);
  ctx.restore();
}

function unload(ctx, run, reducedMotion) {
  if (run.phase !== 'arrival' || !run.outgoing.length || run.phaseTicks >= unloadEnd) return;
  const amount = ease(progress(run.phaseTicks, unloadStart, unloadEnd));
  const angle = run.angle / 1000;
  for (const body of run.outgoing) {
    const x = body.x * scale;
    const y = -body.bottom * scale;
    const deckPointX = x * Math.cos(angle) - y * Math.sin(angle);
    const deckPointY = deckY + run.compression * scale + x * Math.sin(angle) + y * Math.cos(angle);
    const doorPointX = Math.min(35, Math.max(-35, x * .4));
    const move = reducedMotion ? 1 : amount;
    const size = reducedMotion ? .72 : 1 - amount * .46;
    ctx.save();
    ctx.globalAlpha = reducedMotion ? 1 : 1 - progress(run.phaseTicks, 31, unloadEnd);
    ctx.translate(center + deckPointX * (1 - move) + doorPointX * move, deckPointY * (1 - move) + 253 * move);
    ctx.rotate(angle * (1 - move));
    ctx.scale(size, size);
    box(ctx, body, 0, 0, run.parcels[body.index].integrity);
    ctx.restore();
  }
}

function gauge(ctx, run) {
  const x = center - 49;
  const y = 366;
  ctx.fillStyle = '#344a53';
  ctx.fillRect(x - 5, y - 5, 108, 26);
  ctx.strokeStyle = '#a6bec6';
  ctx.strokeRect(x - 4.5, y - 4.5, 107, 25);
  for (let i = 0; i <= 12; i++) {
    ctx.fillStyle = i === 6 ? '#ebe5c7' : '#a9bdc2';
    ctx.fillRect(x + i * 8, y + (i % 3 === 0 ? 2 : 5), 1, i % 3 === 0 ? 9 : 5);
  }
  const offset = Math.min(47, Math.max(-47, run.angle / 5.7));
  const pointer = center + offset;
  polygon(ctx, Math.abs(run.angle) > 102 ? '#f38c72' : '#f1cc82', [pointer - 3, y + 14], [pointer + 3, y + 14], [pointer, y + 6]);
}

function landingLine(ctx, run, reducedMotion) {
  if (run.phase !== 'arrival') return;
  const seat = reducedMotion ? 1 : ease(progress(run.phaseTicks, 0, 11));
  const depart = reducedMotion ? Number(run.phaseTicks < closeEnd) : 1 - ease(progress(run.phaseTicks, closeStart, closeEnd));
  ctx.save();
  ctx.globalAlpha = seat * depart;
  ctx.translate(center, 345);
  ctx.rotate((1 - seat) * -.23);
  ctx.fillStyle = '#516a73';
  ctx.fillRect(-43, -3, 86, 6);
  ctx.fillStyle = run.outgoing.length ? signal : '#a9b9af';
  for (let x = -37; x < 36; x += 13) ctx.fillRect(x, -1, 9, 2);
  ctx.restore();
}

export function createScene(canvas) {
  const ctx = canvas.getContext('2d');
  const motionSetting = matchMedia('(prefers-reduced-motion: reduce)');
  let lastRun;
  let lastTick;
  let lastPreview;
  let lastMastery;
  let lastReduced;
  const lastFrame = { run: null, preview: null, mastery: false };
  let impact;
  const resize = () => {
    const density = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(canvas.clientWidth * density));
    const pixelHeight = Math.max(1, Math.round(canvas.clientHeight * density));
    if (canvas.width === pixelWidth && canvas.height === pixelHeight) return;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    lastRun = null;
    if (lastFrame.run) draw(lastFrame.run, lastFrame.preview, { mastery: lastFrame.mastery });
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  motionSetting.addEventListener('change', () => {
    if (lastFrame.run) draw(lastFrame.run, lastFrame.preview, { mastery: lastFrame.mastery });
  });

  function draw(run, preview, { mastery = false } = {}) {
    const reducedMotion = motionSetting.matches;
    if (run === lastRun && run.tick === lastTick && preview?.status === lastPreview &&
        mastery === lastMastery && reducedMotion === lastReduced) return;
    lastRun = run;
    lastTick = run.tick;
    lastPreview = preview?.status;
    lastMastery = mastery;
    lastReduced = reducedMotion;
    lastFrame.run = run;
    lastFrame.preview = preview;
    lastFrame.mastery = mastery;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    shaft(ctx, run, reducedMotion);
    landingLine(ctx, run, reducedMotion);
    const unloadBehindDeck = reducedMotion || run.phaseTicks > 26;
    if (unloadBehindDeck) unload(ctx, run, reducedMotion);
    platform(ctx, run, impact?.run === run ? impact : null, reducedMotion);
    if (!unloadBehindDeck) unload(ctx, run, reducedMotion);
    carriage(ctx, run, preview, mastery);
    if (run.dropping) box(ctx, run.dropping, center + run.dropping.x * scale, deckY - run.dropping.bottom * scale);
    for (const body of run.fallingOff) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - body.time / 46);
      const x = center + body.x * scale;
      const y = deckY - body.bottom * scale;
      ctx.translate(x, y);
      if (!reducedMotion) ctx.rotate(Math.sign(body.x) * body.time * .039);
      box(ctx, body, 0, 0, 0);
      ctx.restore();
    }
    gauge(ctx, run);
  }

  function contact(run, event, clean = false) {
    const body = run.deck.find(item => item.index === event.box);
    impact = {
      run,
      tick: run.tick,
      x: (body?.x ?? run.carriageX) * scale,
      y: -(body?.bottom ?? 0) * scale,
      mass: event.mass,
      clean
    };
    lastRun = null;
  }

  return { draw, contact };
}
