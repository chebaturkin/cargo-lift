import { DECK_HALF_WIDTH, UNITS_PER_PIXEL } from './simulation.js';

const width = 384;
const height = 432;
const center = width / 2;
const deckY = 312;
const scale = 1 / UNITS_PER_PIXEL;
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

  ctx.fillStyle = '#314239';
  ctx.fillRect(68, 109, 248, 254);
  ctx.fillStyle = '#1e3129';
  ctx.fillRect(74, 115, 236, 248);
  ctx.fillStyle = '#536254';
  ctx.fillRect(81, 122, 102, 237);
  ctx.fillRect(201, 122, 102, 237);
  ctx.fillStyle = '#46574c';
  ctx.fillRect(84, 125, 97, 234);
  ctx.fillRect(203, 125, 97, 234);
  ctx.fillStyle = '#5a695b';
  ctx.fillRect(88, 125, 3, 234);
  ctx.fillRect(294, 125, 3, 234);
  ctx.fillStyle = '#273b31';
  ctx.fillRect(178, 125, 5, 237);
  ctx.fillRect(201, 125, 5, 237);
  ctx.fillRect(166, 207, 7, 24);
  ctx.fillRect(211, 207, 7, 24);
  if (run.phase === 'arrival') {
    const opening = Math.min(42, run.phaseTicks * 3);
    ctx.fillStyle = '#172d23';
    ctx.fillRect(center - opening, 123, opening * 2, deckY - 113);
    if (run.outgoing.length) {
      const light = ctx.createLinearGradient(center, 123, center, deckY + 10);
      light.addColorStop(0, '#f2d594');
      light.addColorStop(.63, '#bdb879');
      light.addColorStop(1, '#6d825f');
      ctx.fillStyle = light;
      ctx.fillRect(center - opening, 123, opening * 2, deckY - 113);
    }
    ctx.fillStyle = run.outgoing.length ? '#efe3b5' : '#a4b67f';
    ctx.fillRect(center - opening, 123, 2, deckY - 113);
    ctx.fillRect(center + opening - 2, 123, 2, deckY - 113);
  }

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

function carriage(ctx, run, preview) {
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
  ctx.fillStyle = '#a7793a';
  ctx.fillRect(x - 23, 67, 46, 4);
  ctx.fillStyle = '#dfb461';
  ctx.fillRect(x - 20, 72, 40, 16);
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

function contactPulse(ctx, impact, tick, reducedMotion) {
  if (!impact || tick - impact.tick >= 21) return;
  const progress = (tick - impact.tick) / 21;
  const radius = reducedMotion ? 21 : 18 + progress * (31 + impact.mass * 3);
  ctx.save();
  ctx.globalAlpha = (1 - progress) * .9;
  ctx.strokeStyle = '#ffe4a8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(impact.x, impact.y, radius, radius * .27, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function platform(ctx, run, impact, reducedMotion) {
  ctx.save();
  ctx.translate(center, deckY + run.compression * scale);
  ctx.rotate(run.angle / 1000);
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
  contactPulse(ctx, impact, run.tick, reducedMotion);
  for (const body of run.deck) box(ctx, body, body.x * scale, -body.bottom * scale, run.parcels[body.index].integrity);
  ctx.restore();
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
  let lastRun;
  let lastTick;
  let impact;
  const resize = () => {
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    lastRun = null;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  let lastPreview;
  function draw(run, preview) {
    if (run === lastRun && run.tick === lastTick && preview?.status === lastPreview) return;
    lastRun = run;
    lastTick = run.tick;
    lastPreview = preview?.status;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    shaft(ctx, run, reducedMotion);
    platform(ctx, run, impact?.run === run ? impact : null, reducedMotion);
    carriage(ctx, run, preview);
    if (run.dropping) box(ctx, run.dropping, center + run.dropping.x * scale, deckY - run.dropping.bottom * scale);
    for (const body of run.fallingOff) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - body.time / 46);
      const x = center + body.x * scale;
      const y = deckY - body.bottom * scale;
      ctx.translate(x, y);
      ctx.rotate(Math.sign(body.x) * body.time * .039);
      box(ctx, body, 0, 0, 0);
      ctx.restore();
    }
    for (const body of run.outgoing) {
      ctx.save();
      const progress = Math.min(1, run.phaseTicks / 39);
      ctx.globalAlpha = 1 - progress;
      box(ctx, body, center + body.x * scale * (1 - progress), deckY - body.bottom * scale - progress * 62);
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
  }

  return { draw, contact };
}
