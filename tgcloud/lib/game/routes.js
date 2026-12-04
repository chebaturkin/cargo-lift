export const DEFAULT_ROUTE = 'morning-1';
export const CONTRAST_ROUTE = 'rush-2';

const morning = Object.freeze({
  id: DEFAULT_ROUTE,
  ruleset: 1,
  number: '01',
  name: 'Утренний рейс',
  description: 'Поймай момент сброса и выровняй платформу.',
  floors: Object.freeze([2, 4, 7]),
  boxes: Object.freeze([
    { floor: 2, kind: 'light', width: 49, height: 40, mass: 2, grip: 124, cushion: 23 },
    { floor: 4, kind: 'heavy', width: 61, height: 47, mass: 5, grip: 86, cushion: 19 },
    { floor: 4, kind: 'fragile', width: 45, height: 49, mass: 2, grip: 107, cushion: 13 },
    { floor: 7, kind: 'heavy', width: 56, height: 45, mass: 5, grip: 96, cushion: 19 },
    { floor: 7, kind: 'fragile', width: 43, height: 55, mass: 2, grip: 112, cushion: 13 },
    { floor: 7, kind: 'light', width: 52, height: 38, mass: 2, grip: 134, cushion: 24 }
  ].map(Object.freeze))
});

const [light, heavy, fragile] = morning.boxes;
const rush = Object.freeze({
  id: CONTRAST_ROUTE,
  ruleset: 1,
  number: '02',
  name: 'Тяжёлый рейс',
  description: 'Оставь тяжёлой посылке место рядом с хрупкой.',
  floors: morning.floors,
  boxes: Object.freeze([
    { ...fragile, floor: 2 },
    { ...heavy, floor: 7, grip: 94 },
    { ...light, floor: 4, mass: 3, grip: 110 },
    { ...fragile, floor: 4, grip: 100 },
    { ...heavy, floor: 7, grip: 84 },
    { ...fragile, floor: 7, grip: 102 }
  ].map(Object.freeze))
});

function campaignRoute(id, number, name, description, floors, boxes) {
  return Object.freeze({
    id,
    ruleset: 1,
    number,
    name,
    description,
    floors: Object.freeze(floors),
    boxes: Object.freeze(boxes.map(Object.freeze))
  });
}

const carry = campaignRoute('carry-3', '03', 'Груз до верхнего этажа',
  'Учитывай груз, который останется после разгрузки.', [1, 5, 8], [
    { ...light, floor: 8, kind: 'heavy', mass: 5, grip: 86 },
    { ...heavy, floor: 1, grip: 93 },
    { ...fragile, floor: 5, grip: 101 },
    { ...morning.boxes[3], floor: 8 },
    { ...morning.boxes[5], floor: 8 },
    { ...morning.boxes[4], floor: 8 }
  ]);

const protect = campaignRoute('fragile-4', '04', 'Хрупкая доставка',
  'Защити хрупкую посылку до последнего этажа.', [3, 6, 9], [
    { ...fragile, floor: 9, grip: 108 },
    { ...light, floor: 3, mass: 3 },
    { ...heavy, floor: 6, grip: 88 },
    { ...morning.boxes[3], floor: 9, grip: 83 },
    { ...morning.boxes[4], floor: 9 },
    { ...morning.boxes[5], floor: 9 }
  ]);

const full = campaignRoute('full-5', '05', 'Полная кабина',
  'Распредели вес четырёх посылок перед последним подъёмом.', [2, 5, 10], [
    { ...heavy, floor: 2 },
    { ...fragile, floor: 10, grip: 110 },
    { ...heavy, floor: 10, mass: 6, grip: 82 },
    { ...morning.boxes[3], floor: 5, grip: 82 },
    { ...morning.boxes[4], floor: 10, grip: 104 },
    { ...morning.boxes[3], floor: 10, grip: 80 }
  ]);

export const CAMPAIGN = Object.freeze([morning, rush, carry, protect, full]);
const routes = new Map(CAMPAIGN.map(route => [route.id, route]));
const DAILY_LAYOUTS = [carry, protect, full];
const DAY_MS = 86_400_000;

export function dailyRouteId(epochMs = Date.now()) {
  const [date] = new Date(epochMs).toISOString().split('T');
  return `daily-${date}`;
}

export function dailyStart(id) {
  if (typeof id !== 'string' || id.length !== 16 || !/^daily-\d{4}-\d{2}-\d{2}$/.test(id)) return null;
  const start = Date.parse(`${id.slice(6)}T00:00:00Z`);
  return Number.isFinite(start) && dailyRouteId(start) === id ? start : null;
}

function dailyRoute(id, start) {
  const day = start / DAY_MS;
  const template = DAILY_LAYOUTS[(day % DAILY_LAYOUTS.length + DAILY_LAYOUTS.length) % DAILY_LAYOUTS.length];
  let seed = day >>> 0;
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 16;
  }
  const floors = [1 + next() % 3, 4 + next() % 3, 7 + next() % 4];
  const boxes = template.boxes.map(box => ({
    ...box,
    floor: floors[template.floors.indexOf(box.floor)],
    grip: box.grip + next() % 6,
    cushion: box.cushion + next() % 3
  }));
  // Daily IDs are replayable by date, so this generator is part of ruleset 1.
  return Object.freeze({
    ...campaignRoute(id, 'Д', 'Рейс дня', 'Один маршрут на день для всех игроков.', floors, boxes),
    date: id.slice(6)
  });
}

export function getRoute(id) {
  if (routes.has(id)) return routes.get(id);
  const start = dailyStart(id);
  return start === null ? null : dailyRoute(id, start);
}
