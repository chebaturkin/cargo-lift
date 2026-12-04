import { CAMPAIGN, dailyRouteId, getRoute } from './routes.js';
import { medalFor } from './progress.mjs';
import { showText } from './motion.mjs';

const medals = { bronze: 'Бронза', silver: 'Серебро', gold: 'Золото' };
const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function createRouteMenu({ progression, service, selected, select, onOpen, haptics, inviteMode, switchInvite }) {
  const dialog = document.querySelector('#route-dialog');
  const campaign = document.querySelector('#campaign');
  const dailyDate = document.querySelector('#daily-date');
  const dailyButton = document.querySelector('#play-daily');
  const tableButton = document.querySelector('#open-ranking');
  const ranking = document.querySelector('#ranking');
  const rankingTitle = document.querySelector('#ranking-title');
  const rankingStatus = document.querySelector('#ranking-status');
  const rankingList = document.querySelector('#ranking-list');
  const rankingOwn = document.querySelector('#ranking-own');
  const mastery = document.querySelector('#mastery');
  const vibration = document.querySelector('#vibration');
  const inviteOption = document.querySelector('#invite-option');
  const inviteLabel = document.querySelector('#invite-mode');
  const inviteButton = document.querySelector('#switch-invite');
  let opening = 0;
  let tableRequest = 0;

  function updateDailyDate(route) {
    dailyDate.dateTime = route.date;
    showText(dailyDate, dateFormat.format(new Date(`${route.date}T00:00:00Z`)));
  }

  function pick(route) {
    if (!route || !dialog.open) return;
    dialog.close();
    select(route);
  }

  function campaignRow(route) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    const number = document.createElement('span');
    const name = document.createElement('strong');
    const note = document.createElement('span');
    const best = progression.best(route.id);
    const medal = best && medals[medalFor(best)];
    button.disabled = !progression.unlocked(route.id);
    button.type = 'button';
    button.dataset.route = route.id;
    button.setAttribute('aria-label', route.name);
    if (selected().id === route.id) button.setAttribute('aria-current', 'true');
    number.className = 'campaign-number';
    number.textContent = route.number;
    name.textContent = route.name;
    note.className = 'campaign-detail';
    if (button.disabled) note.textContent = 'Закрыт · доставь 4 на предыдущем рейсе';
    else if (best) note.textContent = `${medal ? `${medal} · ` : ''}Рекорд ${best.delivered}/6 · сохранность ${best.integrity}`;
    else note.textContent = route.description;
    note.id = `route-note-${route.id}`;
    button.setAttribute('aria-describedby', note.id);
    button.addEventListener('click', () => pick(route));
    button.append(number, name, note);
    row.append(button);
    return row;
  }

  function hideRanking() {
    tableRequest += 1;
    ranking.hidden = true;
    tableButton.setAttribute('aria-expanded', 'false');
    rankingList.removeAttribute('aria-busy');
    rankingList.replaceChildren();
    rankingOwn.hidden = true;
  }

  function open() {
    if (dialog.open) return;
    onOpen();
    opening += 1;
    dailyButton.disabled = false;
    dailyButton.textContent = 'Начать рейс дня';
    renderInviteOption();
    updateDailyDate(getRoute(dailyRouteId()));
    hideRanking();
    campaign.replaceChildren(...CAMPAIGN.map(campaignRow));
    mastery.textContent = progression.mastered()
      ? 'Латунная каретка установлена'
      : 'Латунная каретка за золото на всех пяти рейсах кампании';
    vibration.setAttribute('aria-pressed', String(haptics.isEnabled()));
    dialog.showModal();
  }

  function renderInviteOption() {
    const invite = inviteMode();
    const focused = document.activeElement === inviteButton;
    inviteOption.hidden = !invite;
    if (invite) {
      inviteLabel.textContent = invite.label;
      inviteButton.textContent = invite.action;
    } else if (focused) {
      dialog.querySelector('button').focus();
    }
  }

  async function showRanking(route, confirmation) {
    const request = ++tableRequest;
    ranking.hidden = false;
    tableButton.setAttribute('aria-expanded', String(!route));
    showText(rankingTitle, 'Подтверждённые результаты');
    rankingList.replaceChildren();
    rankingOwn.hidden = true;
    if (!service) {
      showText(rankingStatus, 'Таблица доступна при запуске из Telegram.');
      return;
    }
    showText(rankingStatus, 'Загружаем результаты с сервера');
    rankingList.setAttribute('aria-busy', 'true');
    try {
      if (confirmation) await confirmation;
      if (request !== tableRequest || !dialog.open) return;
      const board = await service.leaderboard(route);
      if (request !== tableRequest || !dialog.open) return;
      const daily = getRoute(board.route);
      if (!daily?.date) throw new Error('Unrecognized daily route');
      if (!route) {
        updateDailyDate(daily);
      }
      showText(rankingTitle, `Подтверждённые результаты · ${dateFormat.format(new Date(`${daily.date}T00:00:00Z`))}`);
      showText(rankingStatus, board.entries.length ? '' : 'Подтверждённых рейсов пока нет.');
      rankingList.replaceChildren(...board.entries.map(entry => {
        const row = document.createElement('li');
        const name = document.createElement('strong');
        const score = document.createElement('span');
        row.dataset.own = String(entry.own);
        name.textContent = `${entry.rank}. ${entry.own ? 'Ты' : 'Участник'}`;
        score.textContent = `${entry.delivered}/6 · ${entry.integrity} баллов`;
        row.append(name, score);
        return row;
      }));
      if (board.own && !board.entries.some(entry => entry.own)) {
        rankingOwn.hidden = false;
        showText(rankingOwn, `Твоё место ${board.own.rank} · ${board.own.delivered}/6 · ${board.own.integrity} баллов`);
      }
    } catch {
      if (request === tableRequest && dialog.open) showText(rankingStatus, 'Не удалось загрузить таблицу. Попробуй ещё раз.');
    } finally {
      if (request === tableRequest) rankingList.removeAttribute('aria-busy');
    }
  }

  document.querySelector('#route-menu').addEventListener('click', open);
  inviteButton.addEventListener('click', () => {
    dialog.close();
    switchInvite();
  });
  dialog.addEventListener('close', () => { if (!dialog.open) hideRanking(); });
  tableButton.addEventListener('click', () => {
    if (tableButton.getAttribute('aria-expanded') === 'true') hideRanking();
    else void showRanking();
  });
  dailyButton.addEventListener('click', async () => {
    const instance = opening;
    let daily;
    if (service) {
      dailyButton.disabled = true;
      dailyButton.textContent = 'Открываем рейс…';
      try { daily = getRoute((await service.leaderboard()).route); } catch { /* Local date still selects a playable route. */ }
      if (!dialog.open || instance !== opening) return;
      dailyButton.disabled = false;
    }
    pick(daily ?? getRoute(dailyRouteId()));
  });
  vibration.addEventListener('click', () => vibration.setAttribute('aria-pressed', String(haptics.toggle())));

  return {
    isOpen: () => dialog.open,
    refreshInvite() {
      if (!dialog.open) return;
      renderInviteOption();
      const current = selected().id;
      for (const button of campaign.querySelectorAll('button[data-route]')) {
        if (button.dataset.route === current) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      }
    },
    openBoard(route, confirmation) {
      open();
      void showRanking(route, confirmation);
    }
  };
}
