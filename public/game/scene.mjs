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
const aimColor = { balanced: '#dcf4c8', left: '#ffe0a2', right: '#ffe0a2', miss: '#ffac97', fragile: '#ffac97' };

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
  ctx.fillStyle = '#202f2b';
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8c9887';
  ctx.fillRect(x - 2, y - 1, 4, 1);
}

function progress(tick, from, to) {
  return Math.min(1, Math.max(0, (tick - from) / (to - from)));
}

function ease(value) {
  return value * value * (3 - 2 * value);
}

function doorLeaf(ctx, x, right) {
  ctx.fillStyle = '#46574c';
  ctx.fillRect(x, 123, 113, 236);
  ctx.fillStyle = '#596b5c';
  ctx.fillRect(x + 3, 125, 3, 232);
  ctx.fillStyle = '#526354';
  ctx.fillRect(x + 8, 125, 97, 3);
  ctx.fillStyle = '#273b31';
  ctx.fillRect(x + (right ? 0 : 109), 123, 4, 236);
  ctx.fillRect(x + (right ? 14 : 92), 207, 7, 24);
}

function floorDoors(ctx, run, reducedMotion) {
  let opening = 0;
  if (run.phase === 'arrival') {
    opening = reducedMotion ? (run.phaseTicks < closeEnd ? 1 : 0)
      : ease(progress(run.phaseTicks, 0, unloadStart)) * (1 - ease(progress(run.phaseTicks, closeStart, closeEnd)));
  }
  const gap = Math.round(opening * doorHalfWidth);
  ctx.fillStyle = '#314239';
  ctx.fillRect(68, 109, 248, 254);
  ctx.fillStyle = '#1e3129';
  ctx.fillRect(74, 115, 236, 248);
  ctx.save();
  ctx.beginPath();
  ctx.rect(78, 123, 228, 236);
  ctx.clip();
  if (gap) {
    const light = ctx.createLinearGradient(center, 123, center, deckY + 10);
    const delivering = run.outgoing.length > 0;
    light.addColorStop(0, delivering ? '#f2d594' : '#6e826d');
    light.addColorStop(.63, delivering ? '#bdb879' : '#4a6353');
    light.addColorStop(1, delivering ? '#6d825f' : '#344c40');
    ctx.fillStyle = light;
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 236);
    ctx.fillStyle = delivering ? '#efe3b5' : '#91a58a';
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 2);
  }
  doorLeaf(ctx, 78 - gap, false);
  doorLeaf(ctx, 193 + gap, true);
  ctx.restore();
}

function shaft(ctx, run, reducedMotion) {
  const backdrop = ctx.createRadialGradient(center, 213, 25, center, 200, 264);
  backdrop.addColorStop(0, '#596d5d');
  backdrop.addColorStop(1, '#273c33');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const offset = run.phase === 'travel' && !reducedMotion ? (run.tripProgress * 550) % 120 : 0;
  ctx.fillStyle = '#1f302c';
  ctx.fillRect(46, 0, 7, height);
  ctx.fillRect(331, 0, 7, height);
  for (let y = -29 + offset; y < height; y += 120) {
    ctx.fillStyle = '#182a25';
    ctx.fillRect(54, y, 276, 3);
    ctx.fillStyle = '#5b6b5d';
    ctx.fillRect(54, y + 3, 276, 1);
    bolt(ctx, 48, y + 4);
    bolt(ctx, 335, y + 4);
  }

  floorDoors(ctx, run, reducedMotion);

  for (const side of [0, width - 18]) {
    ctx.fillStyle = '#516258';
    ctx.fillRect(side, 0, 18, height);
    ctx.fillStyle = '#283b32';
    ctx.fillRect(side + 3, 0, 8, height);
    for (let y = 12; y < height; y += 54) bolt(ctx, side + 10, y);
  }

  for (let i = 0; i < 13; i++) {
    const y = 119 + i * 19;
    ctx.fillStyle = i % 4 === 0 ? '#a2a57a' : '#697968';
    ctx.fillRect(25, y, i % 4 === 0 ? 13 : 7, 1);
    ctx.fillRect(width - 31, y, i % 4 === 0 ? 13 : 7, 1);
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
  ctx.font = '850 14px "Roboto Condensed", sans-serif';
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
    ctx.fillStyle = '#b9db9d';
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
  ctx.fillStyle = '#192c26';
  ctx.fillRect(22, 64, 340, 23);
  ctx.fillStyle = '#879582';
  ctx.fillRect(23, 65, 338, 3);
  ctx.fillStyle = '#607369';
  ctx.fillRect(23, 81, 338, 3);
  [28, 355].forEach(x => bolt(ctx, x, 75));
  const x = center + run.carriageX * scale;
  ctx.fillStyle = '#141f1b';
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
    ctx.fillStyle = '#a1aaa0';
    ctx.fillRect(x - 2, 87, 4, bottom - body.height - 86);
    ctx.fillStyle = '#d5a649';
    ctx.fillRect(x - 9, bottom - body.height - 6, 18, 5);
    box(ctx, body, x, bottom);
    if (preview) landingGuide(ctx, run, preview, x, bottom);
  } else {
    ctx.fillStyle = '#aab4a0';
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
  ctx.strokeStyle = '#ffe4a8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(impact.x, impact.y, radius, radius * .27, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function springOffset(impact, age, reducedMotion) {
  if (!impact || reducedMotion || age >= 24) return 0;
  const strength = Math.min(12, impact.mass * 1.65);
  return strength * (1 - age / 24) ** 3 * Math.cos(age / 4.5);
}

function deckSprings(ctx, base, angle) {
  const mount = 365;
  for (const side of [-1, 1]) {
    const x = center + side * 73;
    const top = base + Math.sin(angle) * side * 73 + 14;
    const coilHeight = Math.max(6, mount - top - 7);
    ctx.fillStyle = '#27362c';
    ctx.fillRect(x - 12, mount - 1, 24, 5);
    ctx.fillRect(x - 5, top, 10, coilHeight + 9);
    ctx.strokeStyle = '#9b9e83';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, top + 2);
    for (let turn = 0; turn < 8; turn++) {
      ctx.lineTo(x + (turn % 2 ? 8 : -8), top + 2 + coilHeight * (turn + .5) / 8);
    }
    ctx.lineTo(x, top + 2 + coilHeight);
    ctx.stroke();
  }
}

function platform(ctx, run, impact, reducedMotion) {
  const age = impact ? run.tick - impact.tick : 0;
  const angle = run.angle / 1000;
  const base = deckY + run.compression * scale + springOffset(impact, age, reducedMotion);
  deckSprings(ctx, base, angle);
  ctx.save();
  ctx.translate(center, base);
  ctx.rotate(angle);
  ctx.fillStyle = '#161f19';
  ctx.fillRect(-DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 20);
  ctx.fillStyle = '#b7bd9e';
  ctx.fillRect(-DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 3);
  ctx.fillStyle = '#66715f';
  ctx.fillRect(-DECK_HALF_WIDTH + 4, 4, (DECK_HALF_WIDTH - 4) * 2, 9);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-DECK_HALF_WIDTH + 4, 13, (DECK_HALF_WIDTH - 4) * 2, 7);
  ctx.clip();
  ctx.fillStyle = '#c6994e';
  ctx.fillRect(-DECK_HALF_WIDTH, 13, DECK_HALF_WIDTH * 2, 7);
  for (let x = -DECK_HALF_WIDTH - 9; x < DECK_HALF_WIDTH; x += 16) {
    polygon(ctx, '#3f4935', [x, 20], [x + 7, 20], [x + 13, 13], [x + 6, 13]);
  }
  ctx.restore();
  for (const body of run.fallingOff) {
    if (body.time > 20 || run.parcels[body.index].status !== 'slip') continue;
    const edge = Math.sign(body.x) * DECK_HALF_WIDTH;
    const inside = edge - Math.sign(edge) * 20;
    ctx.fillStyle = '#ff9276';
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
  ctx.fillStyle = '#212d25';
  ctx.fillRect(x - 5, y - 5, 108, 26);
  ctx.strokeStyle = '#617660';
  ctx.strokeRect(x - 4.5, y - 4.5, 107, 25);
  for (let i = 0; i <= 12; i++) {
    ctx.fillStyle = i === 6 ? '#b9c68a' : '#8c9674';
    ctx.fillRect(x + i * 8, y + (i % 3 === 0 ? 2 : 5), 1, i % 3 === 0 ? 9 : 5);
  }
  const offset = Math.min(47, Math.max(-47, run.angle / 5.7));
  const pointer = center + offset;
  polygon(ctx, Math.abs(run.angle) > 102 ? '#ef7959' : '#f1cc82', [pointer - 3, y + 14], [pointer + 3, y + 14], [pointer, y + 6]);
}

export function createScene(canvas) {
  const ctx = canvas.getContext('2d');
  const motionSetting = matchMedia('(prefers-reduced-motion: reduce)');
  let lastRun;
  let lastTick;
  let lastPreview;
  let lastMastery;
  let lastReduced;
  let impact;
  const resize = () => {
    const density = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(canvas.clientWidth * density));
    const pixelHeight = Math.max(1, Math.round(canvas.clientHeight * density));
    if (canvas.width === pixelWidth && canvas.height === pixelHeight) return;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    lastRun = null;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  function draw(run, preview, { mastery = false } = {}) {
    const reducedMotion = motionSetting.matches;
    if (run === lastRun && run.tick === lastTick && preview?.status === lastPreview &&
        mastery === lastMastery && reducedMotion === lastReduced) return;
    lastRun = run;
    lastTick = run.tick;
    lastPreview = preview?.status;
    lastMastery = mastery;
    lastReduced = reducedMotion;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    shaft(ctx, run, reducedMotion);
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

  function contact(run, event) {
    const body = run.deck.find(item => item.index === event.box);
    impact = {
      run,
      tick: run.tick,
      x: (body?.x ?? run.carriageX) * scale,
      y: -(body?.bottom ?? 0) * scale,
      mass: event.mass
    };
    lastRun = null;
  }

  return { draw, contact };
}
