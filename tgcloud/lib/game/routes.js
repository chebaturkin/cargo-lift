export const DEFAULT_ROUTE = 'morning-1';

const morning = Object.freeze({
  id: DEFAULT_ROUTE,
  ruleset: 1,
  number: '01',
  name: 'Утренний рейс',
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

export function getRoute(id) {
  return id === DEFAULT_ROUTE ? morning : null;
}
