import { CONTRAST_ROUTE, DEFAULT_ROUTE, getRoute } from './game/routes.js';
import { compareResults, createRun, loadSide, predictDrop, STEP_MS, step } from './game/simulation.js';
import { createScene } from './game/scene.mjs';
import { createFeedback } from './game/feedback.mjs';
import { getTelegram, haptic } from './telegram.mjs';
import { createService } from './service.mjs';

const game = document.querySelector('.game');
const shaft = document.querySelector('#shaft');
const dropButton = document.querySelector('#drop');
const againButton = document.querySelector('#again');
const shareButton = document.querySelector('#share');
const nextRouteButton = document.querySelector('#next-route');
const soundButton = document.querySelector('.sound');
const pausePanel = document.querySelector('#paused');
const resumeButton = document.querySelector('#resume');
const instruction = document.querySelector('#instruction');
const receipt = document.querySelector('#receipt');
const receiptKicker = document.querySelector('#receipt-kicker');
const receiptTip = document.querySelector('#receipt-tip');
const machineFoot = document.querySelector('#machine-foot');
const nextLabel = document.querySelector('#next-label');
const progressLabel = document.querySelector('#progress-label');
const floor = document.querySelector('#floor');
const floorMarkers = [...document.querySelectorAll('[data-floor]')];
const aimCue = document.querySelector('#aim-cue');
const deliveryCue = document.querySelector('#delivery-cue');
const parcels = document.querySelector('#parcels');
const delivered = document.querySelector('#delivered');
const integrity = document.querySelector('#integrity');
const routeName = document.querySelector('#route-name');
const comparison = document.querySelector('#comparison');
const personalResult = document.querySelector('#personal-result');
const shareDialog = document.querySelector('#share-dialog');
const shareLink = document.querySelector('#share-link');
const shareStatus = document.querySelector('#share-status');
const copyLink = document.querySelector('#copy-link');
const sendLink = document.querySelector('#send-link');
const checkReply = document.querySelector('#check-reply');

const boxNames = { light: 'Лёгкая коробка', heavy: 'Тяжёлая коробка', fragile: 'Хрупкая посылка' };
const parcelStates = { delivered: 'Доставлена', slip: 'Соскользнула', miss: 'Мимо настила', crushed: 'Разбилась' };
const aimLabels = { balanced: 'Баланс', left: 'Крен влево', right: 'Крен вправо', miss: 'Мимо настила', fragile: 'На хрупкую' };
const balanceInstructions = { left: 'Груз слева. Добавь справа', right: 'Груз справа. Добавь слева', balanced: 'Сбрось в отмеченную зону' };
const unloadInstructions = { left: 'После выгрузки груз слева', right: 'После выгрузки груз справа' };
const retryTips = {
  slip: 'Положи следующую коробку с другой стороны, чтобы уравновесить груз',
  miss: 'Дождись, пока коробка окажется над центром настила',
  crushed: 'Ставь тяжёлую коробку рядом с хрупкой'
};
const params = new URLSearchParams(location.search);
const telegram = getTelegram();
const service = createService(telegram);
const telegramStart = telegram?.initDataUnsafe?.start_param;
const scene = createScene(shaft);
const feedback = createFeedback();
const bestByRoute = new Map();

let route = getRoute(params.get('route')) ?? getRoute(DEFAULT_ROUTE);
let run = createRun(route);
let dropQueued = false;
let paused = false;
let loading = Boolean(service && telegramStart);
let previousTime = null;
let elapsed = 0;
let lastFloor = null;
let lastPhase;
let lastCount;
let message = '';
let attempt;
let verification;
let shareTicket;
let challenge = null;

routeName.textContent = route.name;
soundButton.setAttribute('aria-pressed', String(feedback.isEnabled()));

function demoTarget() {
  if (params.get('route') !== route.id) return null;
  const parsed = /^(\d)\.(\d{1,3})$/.exec(params.get('result') ?? '');
  if (!parsed) return null;
  const delivered = Number(parsed[1]);
  const integrity = Number(parsed[2]);
  return delivered <= 6 && integrity <= delivered * 100 ? { delivered, integrity } : null;
}

function nextAttempt() {
  attempt = null;
  verification = null;
  shareTicket = null;
}

function renderStatus() {
  if (lastFloor !== run.displayFloor) {
    lastFloor = run.displayFloor;
    floor.textContent = String(lastFloor).padStart(2, '0');
  }
  if (run.phase === lastPhase && run.nextBox === lastCount) return;
  lastPhase = run.phase;
  lastCount = run.nextBox;
  game.dataset.phase = run.phase;
  game.dataset.box = String(run.nextBox);
  const ready = run.phase === 'aim' && !loading;
  const done = run.phase === 'finished';
  dropButton.disabled = !ready || paused;
  dropButton.hidden = done;
  againButton.hidden = !done;
  nextRouteButton.hidden = !done || route.id !== DEFAULT_ROUTE || run.result.delivered < 5 || Boolean(challenge || demoTarget());
  receipt.hidden = !done;
  machineFoot.hidden = done;
  const arrived = run.phase === 'arrival' ? run.outgoing.length : 0;
  deliveryCue.hidden = !arrived || paused;
  if (arrived) deliveryCue.textContent = `Доставлено +${arrived}`;

  for (const marker of floorMarkers) {
    const position = Number(marker.dataset.floor);
    const current = position === run.route.floors[run.stage];
    marker.classList.toggle('current', current && !done);
    marker.classList.toggle('past', position <= run.floor);
    if (current && !done) marker.setAttribute('aria-current', 'step');
    else marker.removeAttribute('aria-current');
  }

  if (paused) {
    instruction.textContent = 'Рейс на паузе';
  } else if (loading) {
    instruction.textContent = 'Загружаем рейс по приглашению';
  } else if (ready) {
    const box = run.route.boxes[run.nextBox];
    nextLabel.textContent = `${boxNames[box.kind]} · ${box.floor} этаж`;
    progressLabel.textContent = `Посылка ${run.nextBox + 1} из ${run.route.boxes.length}`;
    if (run.nextBox === 0) {
      const target = challenge?.own ? null : challenge?.ownerResult ?? demoTarget();
      if (challenge?.own && challenge.friendResult) {
        instruction.textContent = `Твой результат ${challenge.ownerResult.delivered}/6, у друга ${challenge.friendResult.delivered}/6`;
      } else {
        instruction.textContent = target ? `Друг доставил ${target.delivered} из 6. Попробуй этот рейс` : (message || 'Сбрось в отмеченную зону');
      }
    } else {
      const { fragileBlocksBalance, loadSide: side } = predictDrop(run);
      instruction.textContent = fragileBlocksBalance ? 'Положи рядом с хрупкой' : balanceInstructions[side];
    }
  } else if (run.phase === 'travel' || run.phase === 'arrival') {
    const deliveryCount = run.parcels.filter(parcel => parcel.status === 'delivered').length;
    progressLabel.textContent = `Доставлено ${deliveryCount} из ${run.route.boxes.length}`;
    if (run.phase === 'travel') {
      nextLabel.textContent = `Лифт едет на ${run.route.floors[run.stage]} этаж`;
      instruction.textContent = message || 'Груз в пути';
    } else {
      nextLabel.textContent = `Остановка на ${run.floor} этаже`;
      if (run.outgoing.length === 0) instruction.textContent = 'Двери открываются';
      else instruction.textContent = unloadInstructions[loadSide(run)] ??
        (run.outgoing.length === 1 ? 'Посылка доставлена' : 'Посылки доставлены');
    }
  } else if (done) {
    receipt.scrollTop = 0;
    instruction.textContent = '';
  } else {
    instruction.textContent = run.phase === 'fall' ? 'Коробка падает' : message || 'Платформа приняла груз';
  }
}

function draw(run) {
  const preview = !loading && !paused ? predictDrop(run) : null;
  const status = preview?.status ?? '';
  if (aimCue.dataset.aim !== status) {
    aimCue.dataset.aim = status;
    aimCue.hidden = !status;
    aimCue.textContent = aimLabels[status] ?? '';
  }
  if (!paused) scene.draw(run, preview);
}

function renderComparison(result, target, demo = false) {
  if (!target) {
    comparison.hidden = true;
    return;
  }
  const rank = compareResults(result, target);
  const headline = rank > 0 ? 'Ты впереди' : rank < 0 ? 'Друг впереди' : 'Ничья';
  const detail = rank && result.delivered === target.delivered
    ? ` по сохранности. У друга ${target.integrity} из ${target.delivered * 100}`
    : ` · у друга ${target.delivered} из 6`;
  comparison.textContent = `${demo ? 'Демо · ' : ''}${headline}${detail}`;
  comparison.hidden = false;
}

async function confirmResult(completed, opening) {
  const id = (await opening)?.runId;
  if (!id) return null;
  try {
    const outcome = await service.finish(id, completed.trace);
    if (run === completed && outcome.comparison) renderComparison(outcome.result, outcome.comparison);
    return outcome;
  } catch {
    if (run === completed) {
      comparison.textContent = 'Результат сохранён. Подтверждение ждёт связи';
      comparison.hidden = false;
    }
    return null;
  }
}

function renderReceipt() {
  const result = run.result;
  const complete = result.delivered === run.route.boxes.length;
  const lostParcel = result.parcels.find(parcel => retryTips[parcel.status]);
  receipt.dataset.outcome = complete ? 'complete' : 'partial';
  receiptKicker.textContent = complete ? 'Все посылки доставлены' : 'Доставлено';
  receiptTip.hidden = !lostParcel;
  receiptTip.textContent = lostParcel ? retryTips[lostParcel.status] : '';
  delivered.textContent = result.delivered;
  integrity.textContent = result.delivered ? `Сохранность ${result.integrity} из ${result.delivered * 100}` : 'На этот раз посылки не доехали';
  const best = bestByRoute.get(route.id);
  const improved = !best || compareResults(result, best) > 0;
  personalResult.hidden = !best;
  if (best) {
    const previous = best.delivered > 0 && best.delivered === result.delivered
      ? `${best.integrity} из ${best.delivered * 100} по сохранности`
      : `${best.delivered} из ${route.boxes.length}`;
    personalResult.textContent = improved ? `Новый лучший рейс · было ${previous}` : `Твой лучший результат · ${previous}`;
  }
  if (improved) bestByRoute.set(route.id, result);
  parcels.replaceChildren(...result.parcels.map(parcel => {
    const row = document.createElement('li');
    row.dataset.status = parcel.status;
    const title = document.createElement('strong');
    title.textContent = `Этаж ${parcel.floor}`;
    const details = document.createElement('span');
    details.textContent = parcelStates[parcel.status] ?? 'Не доставлена';
    row.append(title, details);
    return row;
  }));
  renderComparison(result, demoTarget(), true);
  shareButton.hidden = false;
  if (service) verification = confirmResult(run, attempt);
}

function triggerDrop() {
  if (paused || loading || run.phase !== 'aim' || dropQueued) return;
  message = '';
  if (service && run.trace.length === 0) attempt = service.open(route.id).catch(() => null);
  feedback.unlock();
  dropQueued = true;
}

function startAgain(selected = route) {
  feedback.unlock();
  route = selected;
  routeName.textContent = route.name;
  run = createRun(route);
  dropQueued = false;
  elapsed = 0;
  message = '';
  comparison.hidden = true;
  shareButton.hidden = true;
  shareButton.disabled = false;
  nextAttempt();
  renderStatus();
  draw(run);
  dropButton.focus({ preventScroll: true });
}

function playFrame(now) {
  if (previousTime === null) previousTime = now;
  elapsed += Math.min(120, now - previousTime);
  previousTime = now;
  if (paused || document.hidden) elapsed = 0;
  while (elapsed >= STEP_MS) {
    elapsed -= STEP_MS;
    const events = step(run, dropQueued);
    dropQueued = false;
    for (const event of events) {
      feedback.play(event);
      haptic(telegram, event);
      if (event.kind === 'contact') scene.contact(run, event);
      if (event.kind === 'departure') message = '';
      if (event.kind === 'damage') message = 'Сильный удар по коробке';
      if (event.kind === 'lost') {
        const body = run.fallingOff.find(parcel => parcel.index === event.box);
        const side = body?.x < 0 ? 'влево' : 'вправо';
        message = event.reason === 'slip' ? `Груз соскользнул ${side}` : parcelStates[event.reason];
        lastPhase = null;
      }
      if (event.kind === 'finish') renderReceipt();
    }
  }
  renderStatus();
  draw(run);
  requestAnimationFrame(playFrame);
}

function pause() {
  if (paused || run.trace.length === 0 || run.phase === 'finished') return;
  paused = true;
  dropQueued = false;
  pausePanel.hidden = false;
  lastPhase = null;
  renderStatus();
  resumeButton.focus({ preventScroll: true });
}

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
telegram?.onEvent?.('deactivated', pause);
window.addEventListener('online', () => {
  if (service && run.result) verification = confirmResult(run, attempt);
  service?.sync();
});
resumeButton.addEventListener('click', () => {
  feedback.unlock();
  paused = false;
  pausePanel.hidden = true;
  previousTime = null;
  elapsed = 0;
  lastPhase = null;
  renderStatus();
  if (!dropButton.disabled) dropButton.focus({ preventScroll: true });
});

soundButton.addEventListener('click', () => soundButton.setAttribute('aria-pressed', String(feedback.toggle())));
dropButton.addEventListener('click', triggerDrop);
shaft.addEventListener('pointerdown', event => { if (event.isPrimary && event.button === 0) triggerDrop(); });
againButton.addEventListener('click', () => startAgain());
nextRouteButton.addEventListener('click', () => startAgain(getRoute(CONTRAST_ROUTE)));
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.repeat || event.target !== document.body) return;
  event.preventDefault();
  triggerDrop();
});

function demoLink() {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('route', route.id);
  url.searchParams.set('result', `${run.result.delivered}.${run.result.integrity}`);
  return url.href;
}

async function launchShare() {
  if (!run.result) return;
  const completed = run;
  let link = demoLink();
  let isDemo = true;
  shareButton.disabled = true;
  try {
    if (service) {
      const confirmed = await verification ?? await confirmResult(completed, attempt);
      if (confirmed && run === completed) {
        const ticket = shareTicket ?? await service.share(confirmed.runId);
        if (run !== completed) return;
        shareTicket = ticket;
        link = ticket.url;
        isDemo = false;
      }
    }
  } catch {
    // The local route still has a shareable web address.
  } finally {
    shareButton.disabled = false;
  }
  if (run !== completed) return;
  shareLink.value = link;
  shareStatus.textContent = isDemo && service ? 'Ссылка на тот же рейс в веб-демо' : 'У друга будут те же посылки. Сравните результаты';
  checkReply.hidden = isDemo;
  sendLink.hidden = typeof telegram?.openTelegramLink !== 'function' && typeof navigator.share !== 'function';
  shareDialog.showModal();
  shareLink.focus();
  shareLink.select();
}

shareButton.addEventListener('click', launchShare);
shareLink.addEventListener('click', () => shareLink.select());
copyLink.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareLink.value);
    shareStatus.textContent = 'Ссылка скопирована';
  } catch {
    shareLink.focus();
    shareLink.select();
    shareStatus.textContent = 'Выдели и скопируй ссылку из поля';
  }
});

sendLink.addEventListener('click', async () => {
  try {
    if (telegram?.openTelegramLink) {
      const url = new URL('https://t.me/share/url');
      url.searchParams.set('url', shareLink.value);
      url.searchParams.set('text', 'Пройди тот же рейс в Лифте');
      telegram.openTelegramLink(url.href);
    } else {
      await navigator.share({ title: 'Лифт', text: 'Пройди тот же рейс в Лифте', url: shareLink.value });
    }
  } catch (error) {
    if (error.name !== 'AbortError') shareStatus.textContent = 'Скопируй ссылку из поля';
  }
});

checkReply.addEventListener('click', async () => {
  if (!shareTicket) return;
  checkReply.disabled = true;
  try {
    const response = await service.lookup(shareTicket.code);
    if (response.friendResult) {
      shareStatus.textContent = `Друг завершил рейс · ${response.friendResult.delivered} из 6`;
      renderComparison(response.ownerResult, response.friendResult);
    } else {
      shareStatus.textContent = 'По этой ссылке пока нет завершённого рейса';
    }
  } catch {
    shareStatus.textContent = 'Не удалось получить ответ. Можно повторить запрос';
  } finally {
    checkReply.disabled = false;
  }
});

async function boot() {
  renderStatus();
  draw(run);
  if (loading) {
    try {
      const invite = await service.lookup();
      const matchingRoute = getRoute(invite.route);
      if (matchingRoute?.ruleset !== invite.ruleset) throw new Error('Unavailable route');
      route = matchingRoute;
      challenge = invite;
      run = createRun(route);
      routeName.textContent = route.name;
    } catch {
      message = 'Приглашение недоступно. Можно сыграть обычный рейс';
    } finally {
      loading = false;
      lastPhase = null;
    }
  }
  nextAttempt();
  service?.sync();
  renderStatus();
  requestAnimationFrame(playFrame);
}

boot();
