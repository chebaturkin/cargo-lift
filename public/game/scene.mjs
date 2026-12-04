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
const signal = '#ffd091';
const aimColor = { balanced: signal, left: '#e8b477', right: '#e8b477', miss: '#f5ad93', fragile: '#f5ad93' };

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

function roundedFill(ctx, color, x, y, w, h, radius) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

function bolt(ctx, x, y) {
  ctx.fillStyle = '#22344b';
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8296ac';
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
  coating.addColorStop(0, right ? '#2b405b' : '#3c526d');
  coating.addColorStop(1, right ? '#3d5571' : '#2c425d');
  roundedFill(ctx, coating, x, 123, 113, 236, 10);
  roundedFill(ctx, '#6d839957', x + 8, 127, 97, 2, 1);
  roundedFill(ctx, '#7890a875', x + (right ? 14 : 92), 206, 6, 25, 3);
}

function floorDoors(ctx, run, reducedMotion) {
  let opening = 0;
  if (run.phase === 'arrival') {
    opening = reducedMotion ? (run.phaseTicks < closeEnd ? 1 : 0)
      : ease(progress(run.phaseTicks, 0, unloadStart)) * (1 - ease(progress(run.phaseTicks, closeStart, closeEnd)));
  }
  const gap = Math.round(opening * doorHalfWidth);
  const casing = ctx.createLinearGradient(0, 109, 0, 363);
  casing.addColorStop(0, '#64809a');
  casing.addColorStop(1, '#344c68');
  roundedFill(ctx, casing, 68, 109, 248, 254, 24);
  roundedFill(ctx, '#172940', 74, 115, 236, 248, 18);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(78, 123, 228, 236, 14);
  ctx.clip();
  if (gap) {
    const light = ctx.createLinearGradient(center, 123, center, deckY + 10);
    const delivering = run.outgoing.length > 0;
    light.addColorStop(0, delivering ? '#ffdda3' : '#8499ac');
    light.addColorStop(.63, delivering ? '#edab66' : '#5a7088');
    light.addColorStop(1, delivering ? '#956343' : '#344c68');
    ctx.fillStyle = light;
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 236);
    ctx.fillStyle = delivering ? '#fff0bd' : '#b2c2d3';
    ctx.fillRect(center - gap - 1, 123, (gap + 1) * 2, 2);
  }
  doorLeaf(ctx, 78 - gap, false);
  doorLeaf(ctx, 193 + gap, true);
  ctx.restore();
}

function shaft(ctx, run, reducedMotion) {
  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, '#384f6a');
  backdrop.addColorStop(.50, '#233a55');
  backdrop.addColorStop(1, '#182c45');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const light = ctx.createRadialGradient(center, 35, 3, center, 74, 201);
  light.addColorStop(0, '#ffdda358');
  light.addColorStop(1, '#ffdda300');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, 276);
  roundedFill(ctx, '#253953', 158, 23, 68, 12, 6);
  roundedFill(ctx, '#ffdfac', 162, 26, 60, 5, 3);

  const offset = run.phase === 'travel' && !reducedMotion ? (run.tripProgress * 550) % 120 : 0;
  ctx.fillStyle = '#4d6885';
  ctx.fillRect(46, 0, 7, height);
  ctx.fillRect(331, 0, 7, height);
  for (let y = -29 + offset; y < height; y += 120) {
    ctx.fillStyle = '#6e86a149';
    ctx.fillRect(54, y + 3, 276, 1.5);
    bolt(ctx, 48, y + 4);
    bolt(ctx, 335, y + 4);
  }

  floorDoors(ctx, run, reducedMotion);

  for (const side of [0, width - 14]) {
    ctx.fillStyle = '#243a5559';
    ctx.fillRect(side, 0, 14, height);
    ctx.fillStyle = '#5a75934f';
    ctx.fillRect(side + 3, 0, 2, height);
    for (let y = 16; y < height; y += 96) bolt(ctx, side + 7, y);
  }

  for (let i = 0; i < 9; i++) {
    const y = 142 + i * 22;
    ctx.fillStyle = i % 2 === 0 ? '#7d96ae' : '#526e89';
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
  const aligned = status === 'balanced';
  for (const [start, end] of targetZones) {
    const left = center + start * scale;
    const right = center + end * scale;
    const cap = Math.min(3, (right - left) / 2);
    roundedFill(ctx, signal, left, 91, right - left, aligned ? 4 : 2, 1);
    roundedFill(ctx, signal, left, 87, cap, 8, 1);
    roundedFill(ctx, signal, right - cap, 87, cap, 8, 1);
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
  ctx.lineCap = 'round';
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
  const rail = ctx.createLinearGradient(0, 64, 0, 87);
  rail.addColorStop(0, '#526b87');
  rail.addColorStop(.27, '#344a64');
  rail.addColorStop(1, '#1c324c');
  roundedFill(ctx, rail, 22, 64, 340, 23, 11);
  roundedFill(ctx, '#a8bbcebb', 34, 67, 315, 2, 1);
  roundedFill(ctx, '#68849b', 34, 81, 315, 2, 1);
  [28, 355].forEach(x => bolt(ctx, x, 75));
  const x = center + run.carriageX * scale;
  roundedFill(ctx, mastery ? '#ae7039' : '#a7793a', x - 23, 67, 46, 24, 7);
  roundedFill(ctx, mastery ? '#eed9ac' : '#dfb461', x - 20, 72, 40, 16, 5);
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
    ctx.fillStyle = '#92a7b9';
    ctx.fillRect(x - 2, 87, 4, bottom - body.height - 86);
    ctx.fillStyle = '#d5a649';
    ctx.fillRect(x - 9, bottom - body.height - 6, 18, 5);
    box(ctx, body, x, bottom);
    if (preview) landingGuide(ctx, run, preview, x, bottom);
  } else {
    ctx.fillStyle = '#92a7b9';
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
  roundedFill(ctx, '#344d68', -DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 20, 6);
  roundedFill(ctx, '#f3ead2', -DECK_HALF_WIDTH, 0, DECK_HALF_WIDTH * 2, 3, 1);
  roundedFill(ctx, '#859aaf', -DECK_HALF_WIDTH + 4, 4, (DECK_HALF_WIDTH - 4) * 2, 9, 3);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-DECK_HALF_WIDTH + 4, 13, (DECK_HALF_WIDTH - 4) * 2, 7, 3);
  ctx.clip();
  ctx.fillStyle = '#e0ad68';
  ctx.fillRect(-DECK_HALF_WIDTH, 13, DECK_HALF_WIDTH * 2, 7);
  for (let x = -DECK_HALF_WIDTH - 9; x < DECK_HALF_WIDTH; x += 16) {
    polygon(ctx, '#384d66', [x, 20], [x + 7, 20], [x + 13, 13], [x + 6, 13]);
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
  roundedFill(ctx, '#66849e', x - 5, y - 5, 108, 26, 10);
  roundedFill(ctx, '#2b455f', x - 4, y - 4, 106, 24, 9);
  for (let i = 0; i <= 12; i++) {
    ctx.fillStyle = i === 6 ? '#ebe5c7' : '#a9bdc2';
    ctx.fillRect(x + i * 8, y + (i % 3 === 0 ? 2 : 5), 1, i % 3 === 0 ? 9 : 5);
  }
  const offset = Math.min(47, Math.max(-47, run.angle / 5.7));
  const pointer = center + offset;
  polygon(ctx, Math.abs(run.angle) > 102 ? '#f5ad93' : '#f1cc82', [pointer - 3, y + 14], [pointer + 3, y + 14], [pointer, y + 6]);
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
  ctx.fillStyle = run.outgoing.length ? signal : '#a9bacb';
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
