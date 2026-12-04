import { CAMPAIGN, dailyStart } from './routes.js';
import { compareResults } from './simulation.js';

const STORAGE_KEY = 'drop-duty-progress-v1';
const DAILY_LIMIT = 3;
const routeIndexes = new Map(CAMPAIGN.map((route, index) => [route.id, index]));

function score(result) {
  const { delivered, integrity } = result ?? {};
  if (!Number.isInteger(delivered) || delivered < 0 || delivered > 6 ||
      !Number.isInteger(integrity) || integrity < 0 || integrity > delivered * 100) return null;
  return { delivered, integrity };
}

export function medalFor(result) {
  const best = score(result);
  if (!best) return null;
  if (best.delivered === 6 && best.integrity >= 540) return 'gold';
  if (best.delivered >= 5) return 'silver';
  if (best.delivered >= 3) return 'bronze';
  return null;
}

function browserStorage() {
  try { return globalThis.localStorage; }
  catch { return null; }
}

function readProgress(storage) {
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    return typeof saved === 'string' && saved.length <= 1_024 ? JSON.parse(saved) : null;
  } catch { return null; }
}

function rememberDaily(bests, id, result) {
  const previous = bests.get(id);
  const best = previous && compareResults(previous, result) > 0 ? previous : result;
  bests.delete(id);
  bests.set(id, best);
  if (bests.size > DAILY_LIMIT) bests.delete(bests.keys().next().value);
}

export function createProgress(storage = browserStorage()) {
  const campaign = new Map();
  const daily = new Map();
  const unsavedDaily = new Map();

  function mergeSavedBests() {
    const saved = readProgress(storage);
    if (!saved) return;
    for (const route of CAMPAIGN) {
      const result = score(saved.campaign?.[route.id]);
      const previous = campaign.get(route.id);
      if (result && (!previous || compareResults(result, previous) > 0)) campaign.set(route.id, result);
    }
    daily.clear();
    const entries = Array.isArray(saved.daily) ? saved.daily : [saved.daily];
    for (const entry of entries) {
      const id = entry?.id;
      const result = score(entry?.result);
      if (dailyStart(id) !== null && result) rememberDaily(daily, id, result);
    }
    for (const [id, result] of unsavedDaily) rememberDaily(daily, id, result);
  }

  mergeSavedBests();

  function best(routeId) {
    const result = campaign.get(routeId) ?? daily.get(routeId);
    return result ? { ...result } : null;
  }

  function record(routeId, result) {
    mergeSavedBests();
    const previous = best(routeId);
    const next = score(result);
    const inCampaign = routeIndexes.has(routeId);
    const playedDaily = next !== null && dailyStart(routeId) !== null;
    const improved = Boolean(next && (inCampaign || playedDaily) && (!previous || compareResults(next, previous) > 0));
    if (inCampaign && improved) campaign.set(routeId, next);
    if (playedDaily) {
      rememberDaily(daily, routeId, next);
      rememberDaily(unsavedDaily, routeId, daily.get(routeId));
    }
    if (improved || playedDaily) {
      try {
        const entries = [...daily].map(([id, result]) => ({ id, result }));
        storage?.setItem(STORAGE_KEY, JSON.stringify({ campaign: Object.fromEntries(campaign), daily: entries }));
        unsavedDaily.clear();
      } catch {
        // The current session can still keep personal records when storage is disabled.
      }
    }
    return { previous, improved };
  }

  function unlocked(routeId) {
    const index = routeIndexes.get(routeId);
    if (index === undefined) return dailyStart(routeId) !== null;
    if (index === 0) return true;
    return (campaign.get(CAMPAIGN[index - 1].id)?.delivered ?? 0) >= 4;
  }

  function mastered() {
    return CAMPAIGN.every(route => medalFor(campaign.get(route.id)) === 'gold');
  }

  return { best, record, unlocked, mastered };
}
