import { CAMPAIGN, CONTRAST_ROUTE, DEFAULT_ROUTE, getRoute } from './game/routes.js';
import { compareResults, createRun, loadSide, predictDrop, STEP_MS, step } from './game/simulation.js';
import { createScene } from './game/scene.mjs';
import { createFeedback } from './game/feedback.mjs';
import { createProgress, medalFor } from './game/progress.mjs';
import { createRouteMenu } from './game/route-menu.mjs';
import { lightDisplay, showText, stopMotion, watchDialog } from './game/motion.mjs';
import { createHaptics, getTelegram, requestImmersive } from './telegram.mjs';
import { createService, isPermanentFinishError } from './service.mjs';

const game = document.querySelector('.game');
const shaft = document.querySelector('#shaft');
const dropButton = document.querySelector('#drop');
const againButton = document.querySelector('#again');
const watchLoss = document.querySelector('#watch-loss');
const stopReplay = document.querySelector('#stop-replay');
const shareButton = document.querySelector('#share');
const challengeStrip = document.querySelector('#challenge-strip');
const challengeTarget = document.querySelector('#challenge-target');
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
const floorDisplay = document.querySelector('.floor-digits');
const floorDigits = [...document.querySelectorAll('.floor-digit')];
const floorList = document.querySelector('#floors');
const routeButton = document.querySelector('#route-menu');
const aimCue = document.querySelector('#aim-cue');
const deliveryCue = document.querySelector('#delivery-cue');
const landingCue = document.querySelector('#landing-cue');
const parcels = document.querySelector('#parcels');
const delivered = document.querySelector('#delivered');
const integrity = document.querySelector('#integrity');
const routeName = document.querySelector('#route-name');
const comparison = document.querySelector('#comparison');
const personalResult = document.querySelector('#personal-result');
const medal = document.querySelector('#medal');
const watchReplay = document.querySelector('#watch-replay');
const receiptRanking = document.querySelector('#receipt-ranking');
const routesDialog = document.querySelector('#route-dialog');
const shareDialog = document.querySelector('#share-dialog');
const shareField = document.querySelector('#share-field');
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
const medalNames = { bronze: 'Бронзовая медаль', silver: 'Серебряная медаль', gold: 'Золотая медаль' };
const missTip = 'Дождись коробки над настилом';
const firstDropTip = 'Сбрось, когда коробка над меткой';
const retryTips = {
  slip: 'Уравновесь груз коробкой с другой стороны',
  miss: 'Отпусти коробку ближе к центру настила',
  crushed: 'Положи тяжёлую коробку рядом с хрупкой'
};
const params = new URLSearchParams(location.search);
const telegram = getTelegram();
const service = createService(telegram);
const telegramStart = telegram?.initDataUnsafe?.start_param;
const scene = createScene(shaft);
const feedback = createFeedback();
let storage;
try { storage = globalThis.localStorage; } catch { /* The game can keep progress in memory. */ }
const progression = createProgress(storage);
const haptics = createHaptics(telegram, storage);
const backButton = telegram?.BackButton;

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
let shareSession = 0;
let challenge = null;
let signedInvite = null;
let demoOpponent = readDemoTarget();
let recording = null;
let firstLoss = null;
let replayUntil = null;
let immersiveRequested = false;
let floorMarkers = [];
let mastery = false;
let backShown = false;
let showedMissTip = false;
let hintBeforeDrop = false;
let landingStreak = 0;

watchDialog(routesDialog, syncBackButton);
watchDialog(shareDialog, syncBackButton);
backButton?.onClick?.(() => {
  if (shareDialog.open) shareDialog.close();
  else if (routesDialog.open) routesDialog.close();
  else if (recording) endReplay();
});

const routeMenu = createRouteMenu({
  progression, service, selected: () => route, select: selectRoute, onOpen: invalidateShare, haptics,
  inviteMode, switchInvite
});
renderRoute();
updateMastery();
soundButton.setAttribute('aria-pressed', String(feedback.isEnabled()));

function renderRoute() {
  showText(routeName, route.name);
  game.dataset.route = route.id;
  floorMarkers = route.floors.map(position => {
    const marker = document.createElement('span');
    marker.dataset.floor = String(position);
    marker.textContent = String(position).padStart(2, '0');
    return marker;
  });
  floorList.replaceChildren(...floorMarkers);
  if (lastFloor !== null) lightDisplay(floorList);
}

function syncBackButton() {
  const visible = Boolean(shareDialog.open || routesDialog.open || recording);
  if (visible === backShown) return;
  backShown = visible;
  if (visible) backButton?.show?.();
  else backButton?.hide?.();
}

function updateMastery() {
  mastery = progression.mastered();
  game.dataset.mastery = String(mastery);
}

function nextCampaignRoute() {
  const index = CAMPAIGN.findIndex(candidate => candidate.id === route.id);
  return index < 0 ? null : CAMPAIGN[index + 1] ?? null;
}

function readDemoTarget() {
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

function invalidateShare() {
  shareSession += 1;
  checkReply.disabled = false;
  sendLink.disabled = false;
  if (shareDialog.open) shareDialog.close();
}

function showPanel(element, visible) {
  element.inert = !visible;
  element.hidden = !visible;
}

function renderStatus() {
  if (lastFloor !== run.displayFloor) {
    const changedDuringRun = lastFloor !== null && run.phase !== 'aim';
    lastFloor = run.displayFloor;
    const number = String(lastFloor).padStart(2, '0');
    floor.textContent = number;
    floorDigits.forEach((digit, index) => { digit.dataset.digit = number[index]; });
    if (changedDuringRun) lightDisplay(floorDisplay);
  }
  if (run.phase === lastPhase && run.nextBox === lastCount) return;
  lastPhase = run.phase;
  lastCount = run.nextBox;
  game.dataset.phase = run.phase;
  game.dataset.box = String(run.nextBox);
  const ready = run.phase === 'aim' && !loading;
  const done = run.phase === 'finished';
  const next = nextCampaignRoute();
  game.dataset.replay = String(Boolean(recording));
  game.dataset.mode = loading ? 'loading' : challenge ? 'challenge' : demoOpponent ? 'demo' : route.date ? 'daily' : 'campaign';
  syncBackButton();
  dropButton.disabled = !ready || paused || Boolean(recording);
  showPanel(dropButton, !done && !recording);
  showPanel(stopReplay, Boolean(recording));
  routeButton.disabled = Boolean(recording);
  showPanel(againButton, done);
  showPanel(watchLoss, done && firstLoss !== null);
  showPanel(nextRouteButton, Boolean(done && next && progression.unlocked(next.id) && !challenge && !demoOpponent));
  if (!nextRouteButton.hidden) nextRouteButton.textContent = next.id === CONTRAST_ROUTE ? 'Рейс потяжелее' : 'Следующий рейс';
  showPanel(receipt, done);
  machineFoot.hidden = done;
  const arrived = run.phase === 'arrival' ? run.outgoing.length : 0;
  deliveryCue.hidden = !arrived || paused;
  if (arrived) showText(deliveryCue, `Доставлено +${arrived}`);
  const cleanLanding = run.phase === 'settle' && landingStreak > 0 && !paused && !recording;
  landingCue.hidden = !cleanLanding;
  game.dataset.cleanLanding = String(cleanLanding);
  if (cleanLanding) showText(landingCue, landingStreak === 1 ? 'Точная посадка' : `Точная посадка ×${landingStreak}`);

  for (const marker of floorMarkers) {
    const position = Number(marker.dataset.floor);
    const current = position === run.route.floors[run.stage];
    marker.classList.toggle('current', current && !done);
    marker.classList.toggle('past', position <= run.floor);
    if (current && !done) marker.setAttribute('aria-current', 'step');
    else marker.removeAttribute('aria-current');
  }

  if (paused) {
    showText(instruction, 'Рейс на паузе');
  } else if (loading) {
    showText(instruction, 'Открываем вызов…');
  } else if (replayUntil !== null) {
    const box = run.route.boxes[firstLoss.box];
    showText(nextLabel, `${boxNames[box.kind]} · ${box.floor} этаж`);
    showText(progressLabel, `Посылка ${firstLoss.box + 1} из ${run.route.boxes.length}`);
    showText(instruction, run.tick >= firstLoss.tick ? firstLoss.description : 'Разбор потери');
  } else if (ready) {
    const box = run.route.boxes[run.nextBox];
    showText(nextLabel, `${boxNames[box.kind]} · ${box.floor} этаж`);
    showText(progressLabel, `Посылка ${run.nextBox + 1} из ${run.route.boxes.length}`);
    if (recording) {
      showText(instruction, 'Запись рейса · ×2');
    } else if (run.nextBox === 0) {
      const target = challenge?.own ? null : challenge?.ownerResult ?? demoOpponent;
      if (challenge?.own && challenge.friendResult) {
        showText(instruction, `Твой результат ${challenge.ownerResult.delivered}/6, у друга ${challenge.friendResult.delivered}/6`);
      } else {
        const prompt = target ? `Друг доставил ${target.delivered} из 6. Попробуй этот рейс` : firstDropTip;
        showText(instruction, message || `${demoOpponent ? 'Демо · ' : ''}${prompt}`);
      }
    } else {
      const { fragileBlocksBalance, loadSide: side } = predictDrop(run);
      const guidance = fragileBlocksBalance ? 'Положи рядом с хрупкой' : balanceInstructions[side];
      showText(instruction, hintBeforeDrop ? missTip : guidance);
    }
  } else if (run.phase === 'travel' || run.phase === 'arrival') {
    const deliveryCount = run.parcels.filter(parcel => parcel.status === 'delivered').length;
    showText(progressLabel, `Доставлено ${deliveryCount} из ${run.route.boxes.length}`);
    if (run.phase === 'travel') {
      showText(nextLabel, `К этажу ${run.route.floors[run.stage]}`);
      showText(instruction, message || 'Груз в пути');
    } else {
      showText(nextLabel, `Остановка · этаж ${run.floor}`);
      if (run.outgoing.length === 0) showText(instruction, 'Двери открываются');
      else showText(instruction, unloadInstructions[loadSide(run)] ??
        (run.outgoing.length === 1 ? 'Посылка доставлена' : 'Посылки доставлены'));
    }
  } else if (done) {
    receipt.scrollTop = 0;
    showText(instruction, '');
  } else {
    showText(instruction, run.phase === 'fall' ? 'Коробка падает' : message || 'Платформа приняла груз');
  }
}

function draw(run) {
  const preview = !loading && !paused && !recording ? predictDrop(run) : null;
  const status = preview?.status ?? '';
  if (aimCue.dataset.aim !== status) {
    aimCue.dataset.aim = status;
    aimCue.hidden = !status;
    aimCue.textContent = aimLabels[status] ?? '';
  }
  if (!paused) scene.draw(run, preview, { mastery });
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
  showText(comparison, `${demo ? 'Демо · ' : ''}${headline}${detail}`);
  comparison.hidden = false;
}

async function confirmResult(completed, opening) {
  const id = (await opening)?.runId;
  const isCurrent = () => run === completed || recording === completed;
  if (!id) {
    if (isCurrent() && challenge && !challenge.own) {
      showText(comparison, 'Рейс сохранён на устройстве. Сравнение недоступно.');
      comparison.hidden = false;
    }
    return null;
  }
  try {
    const outcome = await service.finish(id, completed.trace);
    if (isCurrent()) {
      if (outcome.comparison) renderComparison(outcome.result, outcome.comparison);
      else renderComparison(completed.result, demoOpponent, true);
    }
    return outcome;
  } catch (error) {
    if (isCurrent()) {
      showText(comparison, isPermanentFinishError(error)
        ? 'Сервер отклонил рейс. Результат остался на устройстве'
        : 'Результат сохранён. Подтверждение ждёт связи');
      comparison.hidden = false;
    }
    return null;
  }
}

function renderReceipt() {
  const result = run.result;
  const complete = result.delivered === run.route.boxes.length;
  const lossTip = firstLoss && retryTips[firstLoss.reason];
  receipt.dataset.outcome = complete ? 'complete' : 'partial';
  showText(receiptKicker, complete ? 'Все посылки доставлены' : 'Доставлено');
  receiptTip.hidden = !lossTip;
  showText(receiptTip, lossTip || '');
  delivered.textContent = result.delivered;
  integrity.textContent = result.delivered ? `Сохранность ${result.integrity} из ${result.delivered * 100}` : 'На этот раз посылки не доехали';
  const { previous: best, improved } = progression.record(route.id, result);
  personalResult.hidden = false;
  if (best) {
    const previous = best.delivered > 0 && best.delivered === result.delivered
      ? `${best.integrity} из ${best.delivered * 100} по сохранности`
      : `${best.delivered} из ${route.boxes.length}`;
    showText(personalResult, improved ? `Новый лучший рейс · было ${previous}` : `Твой лучший результат · ${previous}`);
  } else {
    personalResult.textContent = improved
      ? `Личный рекорд · ${result.delivered} из ${route.boxes.length}`
      : `Результат попытки · ${result.delivered} из ${route.boxes.length}`;
  }
  const award = medalFor(result);
  medal.hidden = !award;
  medal.dataset.medal = award ?? '';
  showText(medal, medalNames[award] ?? '');
  receiptRanking.hidden = !route.date;
  updateMastery();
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
  if (challenge && !challenge.own && service) {
    showText(comparison, 'Сверяем результаты…');
    comparison.hidden = false;
  } else renderComparison(result, demoOpponent, true);
  challengeTarget.textContent = `Те же посылки. Твой счёт ${result.delivered}/${route.boxes.length}`;
  showPanel(challengeStrip, true);
  if (service) verification = confirmResult(run, attempt);
}

function triggerDrop() {
  if (paused || loading || recording || routeMenu.isOpen() || run.phase !== 'aim' || dropQueued) return;
  dropQueued = true;
  message = '';
  hintBeforeDrop = false;
  if (telegram && !immersiveRequested) {
    immersiveRequested = true;
    requestImmersive(telegram);
  }
  if (service && run.trace.length === 0) {
    const solo = Boolean(telegramStart && !challenge);
    attempt = service.open(route.id, { solo }).catch(() => null);
  }
  feedback.unlock();
}

function selectRoute(selected) {
  const wasInvited = Boolean(challenge || demoOpponent || loading);
  loading = false;
  challenge = null;
  demoOpponent = null;
  if (wasInvited || selected.id !== route.id || run.result) startAgain(selected);
  else if (!dropButton.disabled) dropButton.focus({ preventScroll: true });
}

function inviteMode() {
  if (loading) return { label: 'Открываем вызов', action: 'Сыграть обычный рейс' };
  if (challenge || demoOpponent) {
    return { label: demoOpponent ? 'Демо-вызов' : 'Вызов по ссылке', action: 'Сыграть обычный рейс' };
  }
  if (signedInvite) return { label: 'Вызов по ссылке', action: 'Вернуться к вызову' };
  return null;
}

function switchInvite() {
  if (loading || challenge || demoOpponent) {
    const normalRoute = !route.date && progression.unlocked(route.id) ? route : getRoute(DEFAULT_ROUTE);
    selectRoute(normalRoute);
  } else if (signedInvite) {
    challenge = signedInvite;
    startAgain(getRoute(challenge.route));
  }
}

function startAgain(selected = route) {
  if (!selected) return;
  stopMotion();
  invalidateShare();
  feedback.unlock();
  route = selected;
  renderRoute();
  run = createRun(route);
  dropQueued = false;
  previousTime = null;
  lastPhase = null;
  paused = false;
  showPanel(pausePanel, false);
  elapsed = 0;
  message = '';
  hintBeforeDrop = false;
  firstLoss = null;
  comparison.hidden = true;
  landingStreak = 0;
  showPanel(challengeStrip, false);
  nextAttempt();
  renderStatus();
  draw(run);
  dropButton.focus({ preventScroll: true });
}

function startReplay(loss = null) {
  if (!run.result || recording) return;
  stopMotion();
  invalidateShare();
  feedback.unlock();
  recording = run;
  run = createRun(route);
  timeReplayTransition();
  if (loss) {
    const lead = Math.round(650 / STEP_MS);
    const tail = Math.round(950 / STEP_MS);
    while (run.tick < loss.tick - lead) step(run, recording.trace[run.nextBox] === run.tick);
    replayUntil = loss.tick + tail;
  }
  showPanel(challengeStrip, false);
  renderStatus();
  draw(run);
  stopReplay.focus({ preventScroll: true });
}

function endReplay() {
  if (!recording) return;
  stopMotion();
  run = recording;
  recording = null;
  replayUntil = null;
  paused = false;
  showPanel(pausePanel, false);
  timeReplayTransition();
  showPanel(challengeStrip, true);
  renderStatus();
  draw(run);
  againButton.focus({ preventScroll: true });
}

function timeReplayTransition() {
  previousTime = null;
  lastPhase = null;
  elapsed = 0;
  dropQueued = false;
  message = '';
}

function registerContact(event, events) {
  const body = run.deck.find(item => item.index === event.box);
  const support = run.deck.find(item => item.index === body?.support);
  const interrupted = events.some(item => item.kind === 'damage' || item.kind === 'lost');
  const clean = !recording && Boolean(body) && support?.kind !== 'fragile' && !interrupted && loadSide(run) === 'balanced';
  if (!recording) landingStreak = clean ? landingStreak + 1 : 0;
  scene.contact(run, event, clean);
  if (clean) feedback.play({ kind: 'clean' });
}

function playFrame(now) {
  if (previousTime === null) previousTime = now;
  const speed = recording && replayUntil === null ? 2 : 1;
  elapsed += Math.min(120, now - previousTime) * speed;
  previousTime = now;
  if (paused || loading || document.hidden || routeMenu.isOpen()) elapsed = 0;
  while (elapsed >= STEP_MS) {
    elapsed -= STEP_MS;
    const events = step(run, recording ? recording.trace[run.nextBox] === run.tick : dropQueued);
    dropQueued = false;
    for (const event of events) {
      feedback.play(event);
      if (!recording) haptics.play(event);
      if (event.kind === 'contact') registerContact(event, events);
      if (event.kind === 'departure') message = '';
      if (event.kind === 'damage') message = 'Сильный удар по коробке';
      if (event.kind === 'lost') {
        if (event.reason === 'miss' && !recording) landingStreak = 0;
        const body = run.fallingOff.find(parcel => parcel.index === event.box);
        const side = body?.x < 0 ? 'влево' : 'вправо';
        const description = event.reason === 'slip' ? `Груз соскользнул ${side}` : parcelStates[event.reason];
        if (!recording && !firstLoss) firstLoss = { tick: run.tick, box: event.box, reason: event.reason, description };
        message = description;
        if (event.reason === 'miss' && !showedMissTip && !recording) {
          showedMissTip = true;
          hintBeforeDrop = true;
          message = `Мимо. ${missTip}`;
        }
        lastPhase = null;
      }
      if (event.kind === 'finish') {
        if (recording) endReplay();
        else renderReceipt();
      }
    }
    if (replayUntil !== null && run.tick >= replayUntil) endReplay();
  }
  renderStatus();
  draw(run);
  requestAnimationFrame(playFrame);
}

function pause() {
  if (paused || run.trace.length === 0 || run.phase === 'finished') return;
  stopMotion();
  paused = true;
  dropQueued = false;
  showPanel(pausePanel, true);
  lastPhase = null;
  renderStatus();
  resumeButton.focus({ preventScroll: true });
}

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
telegram?.onEvent?.('deactivated', pause);
window.addEventListener('online', () => {
  const completed = recording ?? run;
  if (service && completed.result) verification = confirmResult(completed, attempt);
  service?.sync();
});
resumeButton.addEventListener('click', () => {
  feedback.unlock();
  paused = false;
  showPanel(pausePanel, false);
  previousTime = null;
  elapsed = 0;
  lastPhase = null;
  renderStatus();
  if (!dropButton.disabled) dropButton.focus({ preventScroll: true });
});

soundButton.addEventListener('click', () => soundButton.setAttribute('aria-pressed', String(feedback.toggle())));
function dropOnContact(event) {
  if (event.isPrimary && event.button === 0) triggerDrop();
}
dropButton.addEventListener('pointerdown', dropOnContact);
dropButton.addEventListener('click', event => { if (event.detail === 0) triggerDrop(); });
dropButton.addEventListener('keydown', event => {
  if (event.repeat && (event.code === 'Space' || event.code === 'Enter')) event.preventDefault();
});
shaft.addEventListener('pointerdown', dropOnContact);
againButton.addEventListener('click', () => startAgain());
nextRouteButton.addEventListener('click', () => startAgain(nextCampaignRoute()));
watchReplay.addEventListener('click', () => startReplay());
watchLoss.addEventListener('click', () => { if (firstLoss) startReplay(firstLoss); });
stopReplay.addEventListener('click', endReplay);
receiptRanking.addEventListener('click', () => routeMenu.openBoard(route.id, verification));
document.addEventListener('keydown', event => {
  if (event.code === 'Escape' && recording && !shareDialog.open && !routesDialog.open) {
    endReplay();
    return;
  }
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
  if (!run.result || routeMenu.isOpen() || shareDialog.open) return;
  const completed = run;
  const session = ++shareSession;
  const isCurrent = () => shareDialog.open && run === completed && shareSession === session;
  let link = demoLink();
  let isDemo = true;
  shareLink.value = '';
  shareField.hidden = true;
  copyLink.disabled = true;
  checkReply.hidden = true;
  sendLink.hidden = true;
  showText(shareStatus, 'Готовим ссылку…');
  shareDialog.showModal();
  try {
    if (service) {
      const confirmed = await verification ?? await confirmResult(completed, attempt);
      if (confirmed && isCurrent()) {
        const ticket = shareTicket ?? await service.share(confirmed.runId);
        if (!isCurrent()) return;
        shareTicket = ticket;
        link = ticket.url;
        isDemo = false;
      }
    }
  } catch {
    // The local route still has a shareable web address.
  }
  if (!isCurrent()) return;
  shareLink.value = link;
  shareField.hidden = false;
  copyLink.disabled = false;
  showText(shareStatus, isDemo ? 'Ссылка на тот же рейс в веб-демо' : 'У друга будут те же посылки. Сравните результаты');
  checkReply.hidden = isDemo;
  sendLink.hidden = typeof telegram?.openTelegramLink !== 'function' && typeof navigator.share !== 'function';
  if (!service) {
    shareLink.focus();
    shareLink.select();
  }
}

shareButton.addEventListener('click', launchShare);
shareDialog.addEventListener('close', () => {
  if (!shareDialog.open) invalidateShare();
});
shareLink.addEventListener('click', () => shareLink.select());
copyLink.addEventListener('click', async () => {
  const session = shareSession;
  try {
    await navigator.clipboard.writeText(shareLink.value);
    if (shareDialog.open && session === shareSession) showText(shareStatus, 'Ссылка скопирована');
  } catch {
    if (!shareDialog.open || session !== shareSession) return;
    shareLink.focus();
    shareLink.select();
    showText(shareStatus, 'Выдели и скопируй ссылку из поля');
  }
});

sendLink.addEventListener('click', async () => {
  const result = run.result;
  if (!result) return;
  const count = `${result.delivered}/${route.boxes.length}`;
  const condition = result.delivered ? ` · сохранность ${result.integrity}/${result.delivered * 100}` : '';
  const challengeText = `Тот же рейс в Drop Duty. У меня ${count}${condition}. Сравним?`;
  const session = shareSession;
  sendLink.disabled = true;
  try {
    if (telegram?.openTelegramLink) {
      const url = new URL('https://t.me/share/url');
      url.searchParams.set('url', shareLink.value);
      url.searchParams.set('text', challengeText);
      telegram.openTelegramLink(url.href);
      await new Promise(resolve => setTimeout(resolve, 350));
    } else {
      await navigator.share({ title: 'Drop Duty', text: challengeText, url: shareLink.value });
    }
  } catch (error) {
    if (error.name !== 'AbortError' && shareDialog.open && session === shareSession) showText(shareStatus, 'Скопируй ссылку из поля');
  } finally {
    if (session === shareSession) sendLink.disabled = false;
  }
});

checkReply.addEventListener('click', async () => {
  if (!shareTicket) return;
  const completed = run;
  const session = shareSession;
  const isCurrent = () => shareDialog.open && session === shareSession && run === completed;
  checkReply.disabled = true;
  try {
    const response = await service.lookup(shareTicket.code);
    if (!isCurrent()) return;
    if (response.friendResult) {
      showText(shareStatus, `Друг завершил рейс · ${response.friendResult.delivered} из 6`);
      if (!challenge || challenge.own) renderComparison(response.ownerResult, response.friendResult);
    } else {
      showText(shareStatus, 'По этой ссылке пока нет завершённого рейса');
    }
  } catch {
    if (isCurrent()) showText(shareStatus, 'Не удалось получить ответ. Можно повторить запрос');
  } finally {
    if (isCurrent()) checkReply.disabled = false;
  }
});

async function boot() {
  renderStatus();
  draw(run);
  requestAnimationFrame(playFrame);
  service?.sync();
  if (loading) {
    try {
      const invite = await service.lookup();
      const matchingRoute = getRoute(invite.route);
      if (matchingRoute?.ruleset !== invite.ruleset) throw new Error('Unavailable route');
      signedInvite = invite;
      if (!loading) return;
      route = matchingRoute;
      challenge = invite;
      demoOpponent = null;
      run = createRun(route);
      renderRoute();
    } catch {
      if (!loading) return;
      demoOpponent = null;
      message = 'Приглашение недоступно. Можно сыграть обычный рейс';
    } finally {
      if (loading) {
        loading = false;
        lastPhase = null;
        renderStatus();
        draw(run);
      }
      routeMenu.refreshInvite();
    }
  }
}

boot();
