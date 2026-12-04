export const STEP_MS = 1000 / 60;
export const UNITS_PER_PIXEL = 1000;
export const DECK_HALF_WIDTH = 112;
export const MAX_ATTEMPT_TICKS = 36_000;

const HALF_DECK = DECK_HALF_WIDTH * UNITS_PER_PIXEL;
const RELEASE_HEIGHT = 153_000;
const GRAVITY = 820;
const LANDING_PAUSE = 33;
const TRIP_TICKS = 258;
const ARRIVAL_TICKS = 72;
const BALANCED_MOMENT = 75_000;
const between = (value, min, max) => Math.min(max, Math.max(min, value));

function carriageAt(index, ticks) {
  const half = index === 0 ? 123 : 105 - Math.min(index, 4) * 5;
  const reach = index === 0 ? 96_000 : 146_000;
  const elapsed = (ticks + index * 29 + 32) % (half * 2);
  const along = elapsed <= half ? elapsed : half * 2 - elapsed;
  return Math.trunc((along * 2 * reach) / half) - reach;
}

export function createRun(route) {
  return {
    route,
    phase: 'aim',
    phaseTicks: 0,
    tick: 0,
    stage: 0,
    floor: 0,
    displayFloor: 0,
    carriageX: carriageAt(0, 0),
    nextBox: 0,
    dropping: null,
    deck: [],
    fallingOff: [],
    outgoing: [],
    angle: 0,
    angularSpeed: 0,
    compression: 0,
    tripProgress: 0,
    parcels: route.boxes.map(box => ({ floor: box.floor, integrity: 100, status: 'waiting' })),
    trace: [],
    result: null
  };
}

function changePhase(run, phase) {
  run.phase = phase;
  run.phaseTicks = 0;
  if (phase === 'aim') run.carriageX = carriageAt(run.nextBox, 0);
}

function overlap(body, other) {
  return (body.width + other.width) * 500 - Math.abs(body.x - other.x);
}

function moment(run) {
  return run.deck.reduce((sum, body) => sum + body.x * body.mass, 0);
}

function momentSide(value) {
  if (value < -BALANCED_MOMENT) return 'left';
  return value > BALANCED_MOMENT ? 'right' : 'balanced';
}

export function loadSide(run) {
  return momentSide(moment(run));
}

function landingSupport(run, body) {
  let support = null;
  for (const other of run.deck) {
    if (other.support === null && overlap(body, other) >= body.width * 330 &&
        (!support || other.height > support.height)) support = other;
  }
  return support;
}

function deckLimit(body) {
  return HALF_DECK - body.width * 130;
}

function balanceZones(run, body, left, right) {
  if (left > right) return [];
  const supports = run.deck.filter(other => other.support === null);
  if (!supports.some(other => other.kind === 'fragile')) return [[left, right]];

  // The chosen support can change only when the drop crosses one of its overlap boundaries.
  const edges = new Set([left, right + 1]);
  for (const other of supports) {
    const reach = (body.width + other.width) * 500 - body.width * 330;
    for (const edge of [other.x - reach, other.x + reach + 1]) {
      if (edge > left && edge <= right) edges.add(edge);
    }
  }
  const sorted = [...edges].sort((a, b) => a - b);
  const zones = [];
  for (let index = 0; index < sorted.length - 1; index++) {
    const start = sorted[index];
    if (landingSupport(run, { ...body, x: start })?.kind === 'fragile') continue;
    const end = sorted[index + 1] - 1;
    const previous = zones.at(-1);
    if (previous?.[1] === start - 1) previous[1] = end;
    else zones.push([start, end]);
  }
  return zones;
}

export function predictDrop(run) {
  if (run.phase !== 'aim') return null;
  const { mass, width } = run.route.boxes[run.nextBox];
  const body = { x: run.carriageX, width };
  const support = landingSupport(run, body);
  const limit = deckLimit(body);
  const current = moment(run);
  const left = Math.max(-limit, Math.ceil((-BALANCED_MOMENT - current) / mass));
  const right = Math.min(limit, Math.floor((BALANCED_MOMENT - current) / mass));
  const targetZones = balanceZones(run, body, left, right);

  let status = momentSide(current + mass * body.x);
  if (!support && Math.abs(body.x) > limit) status = 'miss';
  else if (support?.kind === 'fragile') status = 'fragile';

  return {
    loadSide: momentSide(current),
    status,
    surface: support?.height ?? 0,
    targetZones,
    fragileBlocksBalance: left <= right && targetZones.length === 0
  };
}

function setLost(run, body, reason, events) {
  const parcel = run.parcels[body.index];
  parcel.status = reason;
  parcel.integrity = 0;
  run.fallingOff.push({ ...body, velocityY: 500, time: 0 });
  events.push({ kind: 'lost', box: body.index, reason });
}

function damage(run, body, amount, events) {
  const parcel = run.parcels[body.index];
  parcel.integrity = Math.max(0, parcel.integrity - amount);
  if (parcel.integrity === 0) {
    setLost(run, body, 'crushed', events);
    run.deck = run.deck.filter(candidate => candidate !== body);
  } else if (amount >= 9) {
    events.push({ kind: 'damage', box: body.index });
  }
}

function land(run, events) {
  const body = run.dropping;
  const support = landingSupport(run, body);
  const surface = (support?.height ?? 0) * UNITS_PER_PIXEL;
  if (body.bottom > surface) return;

  run.dropping = null;
  changePhase(run, 'settle');
  if (!support && Math.abs(body.x) > deckLimit(body)) {
    setLost(run, body, 'miss', events);
    return;
  }

  body.bottom = surface;
  body.support = support?.index ?? null;
  const parcel = run.parcels[body.index];
  parcel.status = 'aboard';
  run.deck.push(body);
  run.compression = Math.min(7_500, 1400 + body.mass * 850);
  events.push({ kind: 'contact', box: body.index, mass: body.mass });

  const remainingWidth = HALF_DECK - Math.abs(body.x);
  const edgePenalty = Math.max(0, Math.trunc((29_000 - remainingWidth) / 1600));
  damage(run, body, Math.max(0, Math.trunc(body.velocityY / 1000) - body.cushion) + edgePenalty, events);
  if (support) {
    damage(run, support, Math.max(0, body.mass * (support.kind === 'fragile' ? 13 : 3) - 3), events);
  }
}

function leave(run, events) {
  changePhase(run, 'travel');
  run.tripProgress = 0;
  events.push({ kind: 'departure', floor: run.route.floors[run.stage] });
}

function arrive(run, events) {
  run.floor = run.route.floors[run.stage];
  run.displayFloor = run.floor;
  events.push({ kind: 'arrival', floor: run.floor });
  const delivered = run.deck.filter(body => body.floor === run.floor);
  if (delivered.length > 0) {
    run.outgoing = delivered.map(body => ({ ...body }));
    run.deck = run.deck.filter(body => body.floor !== run.floor);
    for (const body of delivered) {
      run.parcels[body.index].status = 'delivered';
      events.push({ kind: 'delivered', box: body.index, floor: run.floor });
    }
  }
  changePhase(run, 'arrival');
}

function simulateCabin(run, events) {
  const travel = run.phase === 'travel';
  const speed = travel ? Math.min(run.phaseTicks * 3, (TRIP_TICKS - run.phaseTicks) * 3, 108) : 0;
  const direction = run.stage % 2 === 0 ? 1 : -1;
  const traction = travel ? 6100 - speed * 23 : 11500;
  const guides = travel ? Math.trunc(speed * direction * (run.phaseTicks < TRIP_TICKS / 2 ? 0.28 : -0.22)) : 0;
  const force = between(Math.trunc(moment(run) / traction) + guides, -290, 290);
  run.angularSpeed = Math.trunc((run.angularSpeed * 862 + (force - run.angle) * 57) / 1000);
  run.angle += run.angularSpeed;
  if (Math.abs(run.angle - force) < 14 && Math.abs(run.angularSpeed) < 2) run.angle = force;
  run.compression = Math.trunc(run.compression * 788 / 1000);

  for (const body of [...run.deck]) {
    const support = run.deck.find(other => other.index === body.support);
    if (travel) {
      const grip = body.grip - (support ? 24 : 0);
      const traction = Math.max(0, Math.abs(run.angle) - grip);
      body.slide = Math.trunc((body.slide * 938 + Math.sign(run.angle) * traction * 1660) / 1000);
      body.x += body.slide;
      if (support) body.x += support.slide;
    } else {
      body.slide = 0;
    }

    if (support && overlap(body, support) >= body.width * 205) {
      body.bottom = support.bottom + support.height * UNITS_PER_PIXEL;
    } else {
      body.support = null;
      body.bottom = 0;
    }

    if (Math.abs(body.x) > HALF_DECK + body.width * 180) {
      setLost(run, body, 'slip', events);
      run.deck = run.deck.filter(other => other !== body);
    }
  }
}

function release(run, events) {
  const index = run.nextBox;
  const box = run.route.boxes[index];
  run.trace.push(run.tick);
  run.nextBox += 1;
  run.dropping = { ...box, index, bottom: RELEASE_HEIGHT, x: run.carriageX, velocityY: 0, slide: 0, support: null };
  events.push({ kind: 'release', box: index });
  changePhase(run, 'fall');
}

function finish(run, events) {
  const parcels = run.parcels.map(parcel => ({ ...parcel }));
  const delivered = parcels.filter(parcel => parcel.status === 'delivered');
  run.result = {
    delivered: delivered.length,
    integrity: delivered.reduce((total, parcel) => total + parcel.integrity, 0),
    parcels,
    durationTicks: run.tick + 1
  };
  changePhase(run, 'finished');
  events.push({ kind: 'finish' });
}

export function step(run, drop = false) {
  if (run.phase === 'finished') return [];
  const events = [];
  const phase = run.phase;

  if (phase === 'aim') {
    if (drop) release(run, events);
    else run.carriageX = carriageAt(run.nextBox, run.phaseTicks + 1);
  } else if (phase === 'fall') {
    run.dropping.velocityY += GRAVITY;
    run.dropping.bottom -= run.dropping.velocityY;
    land(run, events);
  } else if (phase === 'settle' && run.phaseTicks >= LANDING_PAUSE) {
    if (run.nextBox % 2 === 0) leave(run, events);
    else changePhase(run, 'aim');
  } else if (phase === 'travel') {
    const progress = run.phaseTicks / TRIP_TICKS;
    run.tripProgress = progress;
    run.displayFloor = Math.floor(run.floor + (run.route.floors[run.stage] - run.floor) * progress);
    if (run.phaseTicks >= TRIP_TICKS) arrive(run, events);
  } else if (phase === 'arrival' && run.phaseTicks >= ARRIVAL_TICKS) {
    run.outgoing = [];
    if (run.stage === run.route.floors.length - 1) finish(run, events);
    else {
      run.stage += 1;
      changePhase(run, 'aim');
    }
  }

  simulateCabin(run, events);
  for (const body of run.fallingOff) {
    body.time += 1;
    body.velocityY += GRAVITY;
    body.bottom -= body.velocityY;
    body.x += body.slide || Math.sign(body.x) * 1050;
  }
  run.fallingOff = run.fallingOff.filter(body => body.time < 42);
  if (run.phase === phase) run.phaseTicks += 1;
  run.tick += 1;
  return events;
}

export function replay(route, trace) {
  if (!route || !Array.isArray(trace) || trace.length !== route.boxes.length) return null;
  if (trace.some((tick, index) => !Number.isSafeInteger(tick) || tick < 0 || tick > MAX_ATTEMPT_TICKS || (index > 0 && tick <= trace[index - 1]))) return null;

  const run = createRun(route);
  let action = 0;
  while (run.tick <= trace[trace.length - 1] + TRIP_TICKS + ARRIVAL_TICKS + 120) {
    const drop = trace[action] === run.tick;
    if (drop && run.phase !== 'aim') return null;
    if (drop) action += 1;
    step(run, drop);
    if (run.phase === 'finished') return action === trace.length ? run.result : null;
  }
  return null;
}

export function compareResults(left, right) {
  return Math.sign(left.delivered - right.delivered || left.integrity - right.integrity);
}
