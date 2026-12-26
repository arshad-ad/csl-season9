(() => {
  'use strict';

  // Replace with your deployed Google Apps Script Web App URL (ends in /exec).
  const API_URL = 'https://script.google.com/macros/s/AKfycbyao-7CaFeWa6ZACmysVi5VzbrRhCL5nAyv5O1OAnj7UQwoMqWaNO8m-hfbwOTygeet/exec';
  const REFRESH_INTERVAL_MS = 30000;
  const REQUEST_TIMEOUT_MS = 15000;

  const state = {
    data: null,
    filter: 'all',
    lastUpdated: null,
    isFetching: false,
    refreshTimer: null,
    cardCache: new Map(),
    standingsSignature: '',
    heroSignature: ''
  };

  const TEAM_BADGE_COLORS = [
    '#1e3a8a',
    '#991b1b',
    '#065f46',
    '#7c2d12',
    '#581c87',
    '#155e75',
    '#9a3412',
    '#3730a3',
    '#166534',
    '#9d174d',
    '#3f6212',
    '#334155'
  ];

  const els = {
    statusDot: document.getElementById('status-dot'),
    liveBadgeText: document.getElementById('live-badge-text'),
    eventMeta: document.getElementById('event-meta'),
    metaDate: document.getElementById('meta-date'),
    metaDateText: document.getElementById('meta-date-text'),
    metaGround: document.getElementById('meta-ground'),
    metaGroundText: document.getElementById('meta-ground-text'),
    warningBanner: document.getElementById('warning-banner'),
    warningText: document.getElementById('warning-text'),
    filterButtons: Array.from(document.querySelectorAll('.filter-btn')),
    progressText: document.getElementById('progress-text'),
    lastUpdated: document.getElementById('last-updated'),
    refreshBtn: document.getElementById('refresh-btn'),
    loadingState: document.getElementById('loading-state'),
    errorState: document.getElementById('error-state'),
    errorTitle: document.getElementById('error-title'),
    errorDesc: document.getElementById('error-desc'),
    retryBtn: document.getElementById('retry-btn'),
    emptyState: document.getElementById('empty-state'),
    emptyDesc: document.getElementById('empty-desc'),
    matchesList: document.getElementById('matches-list'),
    standingsSection: document.getElementById('standings-section'),
    standingsContainer: document.getElementById('standings-container'),
    heroCard: document.getElementById('hero-card'),
    navMatchesBtn: document.getElementById('nav-matches-btn'),
    navTableBtn: document.getElementById('nav-table-btn')
  };

  function isConfigured() {
    return (
      typeof API_URL === 'string' &&
      API_URL.trim().length > 0 &&
      !API_URL.includes('YOUR_APPS_SCRIPT_WEB_APP_URL')
    );
  }

  function init() {
    bindEvents();

    if (!isConfigured()) {
      showConfigError();
      return;
    }

    fetchScores({ isInitial: true });
  }

  function bindEvents() {
    els.filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.filter || 'all';
        if (nextFilter === state.filter) {
          return;
        }
        state.filter = nextFilter;
        updateFilterButtons();
        if (state.data) {
          renderMatches(state.data.matches, { highlightChanges: false });
          renderStandings(state.data.matches);
          if (els.navTableBtn) {
            els.navTableBtn.disabled = els.standingsSection.hidden;
          }
        }
      });
    });

    els.refreshBtn.addEventListener('click', () => {
      if (!isConfigured()) {
        return;
      }
      clearScheduledRefresh();
      fetchScores({ isInitial: !state.data });
    });

    els.retryBtn.addEventListener('click', () => {
      if (!isConfigured()) {
        showConfigError();
        return;
      }
      clearScheduledRefresh();
      fetchScores({ isInitial: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !isConfigured() || state.isFetching) {
        return;
      }
      const elapsed = state.lastUpdated ? Date.now() - state.lastUpdated.getTime() : Infinity;
      if (elapsed >= REFRESH_INTERVAL_MS) {
        clearScheduledRefresh();
        fetchScores({ isInitial: !state.data });
      }
    });

    if (els.navMatchesBtn && els.navTableBtn) {
      els.navMatchesBtn.addEventListener('click', () => {
        const target = document.getElementById('matches-section');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setActiveBottomNav('matches');
      });

      els.navTableBtn.addEventListener('click', () => {
        if (!els.standingsSection || els.standingsSection.hidden) {
          return;
        }
        els.standingsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveBottomNav('table');
      });

      window.addEventListener('scroll', syncBottomNavOnScroll, { passive: true });
    }
  }

  function setActiveBottomNav(active) {
    if (!els.navMatchesBtn || !els.navTableBtn) {
      return;
    }
    els.navMatchesBtn.classList.toggle('is-active', active === 'matches');
    els.navTableBtn.classList.toggle('is-active', active === 'table');
  }

  function syncBottomNavOnScroll() {
    if (!els.standingsSection || els.standingsSection.hidden) {
      setActiveBottomNav('matches');
      return;
    }
    const rect = els.standingsSection.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.45) {
      setActiveBottomNav('table');
    } else {
      setActiveBottomNav('matches');
    }
  }

  function updateFilterButtons() {
    els.filterButtons.forEach((btn) => {
      const active = btn.dataset.filter === state.filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function clearScheduledRefresh() {
    if (state.refreshTimer !== null) {
      window.clearTimeout(state.refreshTimer);
      state.refreshTimer = null;
    }
  }

  function scheduleNextRefresh() {
    clearScheduledRefresh();
    state.refreshTimer = window.setTimeout(() => {
      fetchScores({ isInitial: false });
    }, REFRESH_INTERVAL_MS);
  }

  async function fetchScores({ isInitial }) {
    if (state.isFetching) {
      return;
    }

    state.isFetching = true;
    els.refreshBtn.classList.add('is-spinning');

    if (isInitial) {
      els.loadingState.hidden = false;
      els.errorState.hidden = true;
      els.emptyState.hidden = true;
      els.matchesList.hidden = true;
      els.standingsSection.hidden = true;
      els.heroCard.hidden = true;
      if (els.navTableBtn) {
        els.navTableBtn.disabled = true;
      }
      setConnectionState('loading', 'Syncing');
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      // No custom headers so Apps Script serves the response without a CORS preflight.
      const response = await fetch(API_URL, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const payload = await response.json();

      if (!payload || payload.error || !Array.isArray(payload.matches)) {
        throw new Error(payload && payload.error ? payload.error : 'Invalid response format');
      }

      const hadPreviousData = Boolean(state.data);
      state.data = payload;
      state.lastUpdated = new Date();

      hideWarning();
      setConnectionState('live', 'Live');
      renderHeaderMeta(payload.date, payload.ground);
      renderHeroCard(payload.matches, { highlightChanges: hadPreviousData });
      renderProgress(payload.matches);
      renderMatches(payload.matches, { highlightChanges: hadPreviousData });
      renderStandings(payload.matches);
      if (els.navTableBtn) {
        els.navTableBtn.disabled = els.standingsSection.hidden;
      }
      updateLastUpdatedLabel();

      els.loadingState.hidden = true;
      els.errorState.hidden = true;
    } catch (err) {
      if (state.data) {
        // Keep the last scores visible and show a subtle warning.
        showWarning("Couldn't refresh — showing last saved scores.");
        setConnectionState('warning', 'Delayed');
      } else {
        els.loadingState.hidden = true;
        els.matchesList.hidden = true;
        els.emptyState.hidden = true;
        els.standingsSection.hidden = true;
        els.heroCard.hidden = true;
        if (els.navTableBtn) {
          els.navTableBtn.disabled = true;
        }
        els.errorTitle.textContent = 'Unable to load scores';
        els.errorDesc.textContent = 'Please check your internet connection and tap Try Again.';
        els.retryBtn.hidden = false;
        els.errorState.hidden = false;
        els.lastUpdated.textContent = 'Update failed';
        setConnectionState('warning', 'Offline');
      }
    } finally {
      window.clearTimeout(timeoutId);
      state.isFetching = false;
      els.refreshBtn.classList.remove('is-spinning');
      scheduleNextRefresh();
    }
  }

  function showConfigError() {
    els.loadingState.hidden = true;
    els.matchesList.hidden = true;
    els.emptyState.hidden = true;
    els.standingsSection.hidden = true;
    els.heroCard.hidden = true;
    if (els.navTableBtn) {
      els.navTableBtn.disabled = true;
    }
    els.errorTitle.textContent = 'Scoreboard URL not configured';
    els.errorDesc.textContent = 'Open app.js and replace YOUR_APPS_SCRIPT_WEB_APP_URL with your deployed Google Apps Script web app URL.';
    els.retryBtn.hidden = true;
    els.errorState.hidden = false;
    els.lastUpdated.textContent = 'Not connected';
    setConnectionState('warning', 'Setup');
  }

  function setConnectionState(kind, label) {
    els.statusDot.classList.remove('is-warning', 'is-loading');
    if (kind === 'warning') {
      els.statusDot.classList.add('is-warning');
    } else if (kind === 'loading') {
      els.statusDot.classList.add('is-loading');
    }
    els.liveBadgeText.textContent = label;
  }

  function showWarning(message) {
    els.warningText.textContent = message;
    els.warningBanner.hidden = false;
  }

  function hideWarning() {
    els.warningBanner.hidden = true;
  }

  function updateLastUpdatedLabel() {
    if (!state.lastUpdated) {
      return;
    }
    const formatted = state.lastUpdated.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    els.lastUpdated.textContent = `Updated ${formatted}`;
  }

  function renderHeaderMeta(dateValue, groundValue) {
    const dateText = cleanString(dateValue);
    const groundText = cleanString(groundValue);

    els.metaDateText.textContent = dateText;
    els.metaDate.hidden = !dateText;

    els.metaGroundText.textContent = groundText;
    els.metaGround.hidden = !groundText;

    els.eventMeta.hidden = !dateText && !groundText;
  }

  function renderProgress(matches) {
    if (!matches.length) {
      els.progressText.textContent = '';
      return;
    }
    const completed = matches.filter((m) => isMatchCompleted(m)).length;
    els.progressText.textContent = `${completed} / ${matches.length} completed`;
  }

  function renderMatches(rawMatches, { highlightChanges }) {
    const ordered = interleaveAndNumberMatches(rawMatches)
      .map((match, index) => ({ match, index }));

    const filtered = ordered.filter(({ match }) => matchesActiveFilter(match));

    if (!filtered.length) {
      els.matchesList.hidden = true;
      els.emptyDesc.textContent = getEmptyMessage();
      els.emptyState.hidden = false;
      return;
    }

    els.emptyState.hidden = true;
    els.matchesList.hidden = false;

    const nextNodes = [];
    const seenKeys = new Set();

    filtered.forEach(({ match, index }) => {
      const key = `${match.no !== null && match.no !== undefined ? match.no : 'row'}-${index}`;
      const signature = JSON.stringify([
        match.no,
        match.round,
        match.team1,
        match.goals1,
        match.goals2,
        match.team2,
        match.winner,
        match.status
      ]);

      seenKeys.add(key);

      const cached = state.cardCache.get(key);
      if (cached && cached.signature === signature) {
        nextNodes.push(cached.el);
        return;
      }

      const cardEl = cached ? cached.el : document.createElement('article');
      updateMatchCardElement(cardEl, match);

      if (cached && highlightChanges) {
        cardEl.classList.add('is-updated');
        window.setTimeout(() => cardEl.classList.remove('is-updated'), 1600);
      }

      state.cardCache.set(key, { el: cardEl, signature });
      nextNodes.push(cardEl);
    });

    // Replace children only when order or membership changed so unchanged refreshes never flicker.
    const currentChildren = Array.from(els.matchesList.children);
    const sameOrder =
      currentChildren.length === nextNodes.length &&
      currentChildren.every((node, i) => node === nextNodes[i]);

    if (!sameOrder) {
      const fragment = document.createDocumentFragment();
      nextNodes.forEach((node) => fragment.appendChild(node));
      els.matchesList.replaceChildren(fragment);
    }

    // Prune stale cache entries if rows were removed from the sheet.
    if (state.filter === 'all') {
      for (const cachedKey of state.cardCache.keys()) {
        if (!seenKeys.has(cachedKey)) {
          state.cardCache.delete(cachedKey);
        }
      }
    }
  }

  function renderHeroCard(rawMatches, { highlightChanges }) {
    if (!els.heroCard) {
      return;
    }

    const ordered = interleaveAndNumberMatches(rawMatches)
      .map((match, index) => ({ match, index }));

    if (!ordered.length) {
      els.heroCard.hidden = true;
      state.heroSignature = '';
      return;
    }

    const firstPending = ordered.find(({ match }) => !isMatchCompleted(match));
    const isUpNext = Boolean(firstPending);
    const chosen = isUpNext ? firstPending.match : ordered[ordered.length - 1].match;
    const signature = JSON.stringify([
      isUpNext ? 'up-next' : 'full-time',
      chosen.no,
      chosen.round,
      chosen.team1,
      chosen.goals1,
      chosen.goals2,
      chosen.team2,
      chosen.winner,
      chosen.status
    ]);

    els.heroCard.hidden = false;
    if (signature === state.heroSignature) {
      return;
    }

    const hadHero = Boolean(state.heroSignature);
    state.heroSignature = signature;

    const outcome = getMatchOutcome(chosen);
    const completed = outcome.state === 'completed';

    els.heroCard.replaceChildren();

    const top = document.createElement('div');
    top.className = 'hero-card__top';

    const label = document.createElement('span');
    label.className = `hero-label ${isUpNext ? 'hero-label--upnext' : 'hero-label--fulltime'}`;
    label.textContent = isUpNext ? 'Up next' : 'Full time';

    const meta = document.createElement('span');
    meta.className = 'hero-meta';
    const metaParts = [formatMatchNumber(chosen.no), cleanString(chosen.round)].filter(Boolean);
    meta.textContent = metaParts.join(' · ');

    top.append(label, meta);

    const matchup = document.createElement('div');
    matchup.className = 'hero-matchup';

    const team1El = createHeroTeam({
      name: cleanString(chosen.team1) || 'TBD',
      isWinner: completed && outcome.winnerSide === 'team1',
      isLoser: completed && outcome.winnerSide === 'team2',
      alignRight: false
    });

    const center = document.createElement('div');
    center.className = 'hero-center';

    if (completed) {
      const scoreBox = document.createElement('div');
      scoreBox.className = 'hero-score-box';

      const g1El = document.createElement('span');
      g1El.className = 'hero-score-num';
      if (outcome.winnerSide === 'team1') {
        g1El.classList.add('is-win');
      } else if (outcome.winnerSide === 'team2') {
        g1El.classList.add('is-muted');
      }
      g1El.textContent = hasGoal(chosen.goals1) ? String(chosen.goals1) : '–';

      const sep = document.createElement('span');
      sep.className = 'hero-score-sep';
      sep.textContent = '–';
      sep.setAttribute('aria-hidden', 'true');

      const g2El = document.createElement('span');
      g2El.className = 'hero-score-num';
      if (outcome.winnerSide === 'team2') {
        g2El.classList.add('is-win');
      } else if (outcome.winnerSide === 'team1') {
        g2El.classList.add('is-muted');
      }
      g2El.textContent = hasGoal(chosen.goals2) ? String(chosen.goals2) : '–';

      scoreBox.append(g1El, sep, g2El);
      center.appendChild(scoreBox);

      if (outcome.isDraw) {
        const drawPill = document.createElement('span');
        drawPill.className = 'hero-draw-pill';
        drawPill.textContent = 'Draw';
        center.appendChild(drawPill);
      }
    } else {
      const vsEl = document.createElement('span');
      vsEl.className = 'hero-vs';
      vsEl.textContent = 'vs';
      center.appendChild(vsEl);
    }

    const team2El = createHeroTeam({
      name: cleanString(chosen.team2) || 'TBD',
      isWinner: completed && outcome.winnerSide === 'team2',
      isLoser: completed && outcome.winnerSide === 'team1',
      alignRight: true
    });

    matchup.append(team1El, center, team2El);
    els.heroCard.append(top, matchup);

    if (hadHero && highlightChanges) {
      els.heroCard.classList.add('is-updated');
      window.setTimeout(() => els.heroCard.classList.remove('is-updated'), 1600);
    }
  }

  function createHeroTeam({ name, isWinner, isLoser, alignRight }) {
    const team = document.createElement('div');
    team.className = `hero-team${alignRight ? ' hero-team--right' : ''}`;
    if (isWinner) {
      team.classList.add('is-winner');
    } else if (isLoser) {
      team.classList.add('is-loser');
    }

    const badge = createTeamBadge(name, { large: true, isWinner });

    const textWrap = document.createElement('div');
    textWrap.className = 'hero-team-text';

    const nameEl = document.createElement('span');
    nameEl.className = 'team-name';
    nameEl.textContent = name;
    textWrap.appendChild(nameEl);

    if (isWinner) {
      const winTag = document.createElement('span');
      winTag.className = 'winner-tag';
      winTag.textContent = 'Win';
      textWrap.appendChild(winTag);
    }

    team.append(badge, textWrap);
    return team;
  }

  function createTeamBadge(name, { large = false, isWinner = false } = {}) {
    const badge = document.createElement('span');
    badge.className = `team-badge${large ? ' team-badge--lg' : ''}${isWinner ? ' is-winner-ring' : ''}`;
    badge.style.backgroundColor = getTeamBadgeColor(name);
    badge.textContent = getTeamInitials(name);
    badge.setAttribute('aria-hidden', 'true');
    return badge;
  }

  function getTeamInitials(name) {
    const cleaned = cleanString(name).replace(/[^a-zA-Z0-9\s]/g, ' ');
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (!words.length) {
      return '?';
    }
    if (words.length === 1) {
      return words[0].slice(0, 2).toUpperCase();
    }
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function getTeamBadgeColor(name) {
    const key = cleanString(name).toLowerCase();
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    }
    return TEAM_BADGE_COLORS[hash % TEAM_BADGE_COLORS.length];
  }

  function updateMatchCardElement(card, match) {
    const outcome = getMatchOutcome(match);
    const completed = outcome.state === 'completed';

    card.className = `match-card ${completed ? 'is-completed' : 'is-pending'}`;
    card.replaceChildren();

    // Header
    const header = document.createElement('div');
    header.className = 'match-card__header';

    const meta = document.createElement('div');
    meta.className = 'match-meta';

    const matchNoText = formatMatchNumber(match.no);
    if (matchNoText) {
      const noEl = document.createElement('span');
      noEl.className = 'match-no';
      noEl.textContent = matchNoText;
      meta.appendChild(noEl);
    }

    const roundText = cleanString(match.round);
    if (roundText) {
      if (matchNoText) {
        const dotEl = document.createElement('span');
        dotEl.className = 'match-dot';
        dotEl.textContent = '·';
        dotEl.setAttribute('aria-hidden', 'true');
        meta.appendChild(dotEl);
      }
      const roundEl = document.createElement('span');
      roundEl.className = 'match-round';
      roundEl.textContent = roundText;
      meta.appendChild(roundEl);
    }

    const statusBadge = document.createElement('span');
    if (completed && outcome.isDraw) {
      statusBadge.className = 'status-badge status-badge--draw';
      statusBadge.textContent = 'Draw';
    } else if (completed) {
      statusBadge.className = 'status-badge status-badge--completed';
      statusBadge.textContent = 'Completed';
    } else {
      statusBadge.className = 'status-badge status-badge--pending';
      statusBadge.textContent = 'Pending';
    }

    header.append(meta, statusBadge);

    // Body: circular badge, team name, score or VS, team name, circular badge
    const body = document.createElement('div');
    body.className = 'match-card__body';

    const team1Side = createMatchSide({
      name: cleanString(match.team1) || 'TBD',
      isWinner: completed && outcome.winnerSide === 'team1',
      isLoser: completed && outcome.winnerSide === 'team2'
    });

    const center = document.createElement('div');
    center.className = 'match-center';

    if (completed) {
      const scorePill = document.createElement('div');
      scorePill.className = 'score-pill';

      const g1El = document.createElement('span');
      g1El.className = 'score-num';
      if (outcome.winnerSide === 'team1') {
        g1El.classList.add('is-win');
      } else if (outcome.winnerSide === 'team2') {
        g1El.classList.add('is-muted');
      }
      g1El.textContent = hasGoal(match.goals1) ? String(match.goals1) : '–';

      const sep = document.createElement('span');
      sep.className = 'score-sep';
      sep.textContent = '–';
      sep.setAttribute('aria-hidden', 'true');

      const g2El = document.createElement('span');
      g2El.className = 'score-num';
      if (outcome.winnerSide === 'team2') {
        g2El.classList.add('is-win');
      } else if (outcome.winnerSide === 'team1') {
        g2El.classList.add('is-muted');
      }
      g2El.textContent = hasGoal(match.goals2) ? String(match.goals2) : '–';

      scorePill.append(g1El, sep, g2El);
      center.appendChild(scorePill);
    } else {
      const vsPill = document.createElement('span');
      vsPill.className = 'vs-pill';
      vsPill.textContent = 'vs';
      center.appendChild(vsPill);
    }

    const team2Side = createMatchSide({
      name: cleanString(match.team2) || 'TBD',
      isWinner: completed && outcome.winnerSide === 'team2',
      isLoser: completed && outcome.winnerSide === 'team1'
    });

    body.append(team1Side, center, team2Side);
    card.append(header, body);
  }

  function createMatchSide({ name, isWinner, isLoser }) {
    const side = document.createElement('div');
    side.className = 'match-side';
    if (isWinner) {
      side.classList.add('is-winner');
    } else if (isLoser) {
      side.classList.add('is-loser');
    }

    const badge = createTeamBadge(name, { isWinner });
    const nameEl = document.createElement('span');
    nameEl.className = 'team-name';
    nameEl.textContent = name;

    side.append(badge, nameEl);

    if (isWinner) {
      const winTag = document.createElement('span');
      winTag.className = 'winner-tag';
      winTag.textContent = 'Win';
      side.appendChild(winTag);
    }

    return side;
  }

  function getMatchOutcome(match) {
    if (!isMatchCompleted(match)) {
      return { state: 'pending', winnerSide: null, isDraw: false };
    }

    const g1 = hasGoal(match.goals1) ? Number(match.goals1) : null;
    const g2 = hasGoal(match.goals2) ? Number(match.goals2) : null;

    if (g1 !== null && g2 !== null) {
      if (g1 > g2) {
        return { state: 'completed', winnerSide: 'team1', isDraw: false };
      }
      if (g2 > g1) {
        return { state: 'completed', winnerSide: 'team2', isDraw: false };
      }
      // Equal goals: check Winner column in case a knockout tie was decided on penalties.
      const winnerFromCol = matchWinnerColumn(match);
      if (winnerFromCol === 'team1' || winnerFromCol === 'team2') {
        return { state: 'completed', winnerSide: winnerFromCol, isDraw: false };
      }
      return { state: 'completed', winnerSide: null, isDraw: true };
    }

    const winnerFromCol = matchWinnerColumn(match);
    if (winnerFromCol === 'team1' || winnerFromCol === 'team2') {
      return { state: 'completed', winnerSide: winnerFromCol, isDraw: false };
    }
    if (winnerFromCol === 'draw') {
      return { state: 'completed', winnerSide: null, isDraw: true };
    }

    return { state: 'completed', winnerSide: null, isDraw: false };
  }

  function matchWinnerColumn(match) {
    const winner = cleanString(match.winner).toLowerCase();
    if (!winner) {
      return null;
    }
    if (winner === 'draw' || winner === 'tie') {
      return 'draw';
    }
    const t1 = cleanString(match.team1).toLowerCase();
    const t2 = cleanString(match.team2).toLowerCase();
    if (t1 && winner === t1) {
      return 'team1';
    }
    if (t2 && winner === t2) {
      return 'team2';
    }
    return null;
  }

  function isMatchCompleted(match) {
    return cleanString(match.status).toLowerCase() === 'completed';
  }

  function hasGoal(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function getMatchGroup(match) {
    const round = cleanString(match.round);
    if (/\b(?:group|grp)\s*a\b/i.test(round) || /^a$/i.test(round)) {
      return 'group-a';
    }
    if (/\b(?:group|grp)\s*b\b/i.test(round) || /^b$/i.test(round)) {
      return 'group-b';
    }
    return null;
  }

  function matchesActiveFilter(match) {
    if (state.filter === 'all') {
      return true;
    }
    return getMatchGroup(match) === state.filter;
  }

  function calculateGroupStandings(matches, groupKey) {
    const teams = new Map();

    const ensureTeam = (rawName) => {
      const name = cleanString(rawName);
      if (!name) {
        return null;
      }
      const key = name.toLowerCase();
      if (!teams.has(key)) {
        teams.set(key, {
          name,
          p: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
          pts: 0
        });
      }
      return teams.get(key);
    };

    matches.forEach((match) => {
      if (getMatchGroup(match) !== groupKey) {
        return;
      }

      // Register every team in the group even before it has played.
      const team1 = ensureTeam(match.team1);
      const team2 = ensureTeam(match.team2);

      if (!isMatchCompleted(match) || !team1 || !team2) {
        return;
      }

      const g1 = hasGoal(match.goals1) ? Number(match.goals1) : null;
      const g2 = hasGoal(match.goals2) ? Number(match.goals2) : null;

      if (g1 === null || g2 === null) {
        return;
      }

      team1.p += 1;
      team2.p += 1;
      team1.gf += g1;
      team1.ga += g2;
      team2.gf += g2;
      team2.ga += g1;

      if (g1 > g2) {
        team1.w += 1;
        team1.pts += 3;
        team2.l += 1;
      } else if (g2 > g1) {
        team2.w += 1;
        team2.pts += 3;
        team1.l += 1;
      } else {
        team1.d += 1;
        team1.pts += 1;
        team2.d += 1;
        team2.pts += 1;
      }
    });

    const rows = Array.from(teams.values()).map((entry) => ({
      ...entry,
      gd: entry.gf - entry.ga
    }));

    rows.sort((a, b) => {
      if (b.pts !== a.pts) {
        return b.pts - a.pts;
      }
      if (b.gd !== a.gd) {
        return b.gd - a.gd;
      }
      if (b.gf !== a.gf) {
        return b.gf - a.gf;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return rows;
  }

  function renderStandings(matches) {
    const groupsToShow = [];
    if (state.filter === 'all' || state.filter === 'group-a') {
      groupsToShow.push({ key: 'group-a', label: 'Group A' });
    }
    if (state.filter === 'all' || state.filter === 'group-b') {
      groupsToShow.push({ key: 'group-b', label: 'Group B' });
    }

    const tables = groupsToShow
      .map((group) => ({
        ...group,
        rows: calculateGroupStandings(matches, group.key)
      }))
      .filter((group) => group.rows.length > 0);

    if (!tables.length) {
      els.standingsSection.hidden = true;
      state.standingsSignature = '';
      return;
    }

    const nextSignature = JSON.stringify(tables);
    els.standingsSection.hidden = false;

    if (nextSignature === state.standingsSignature) {
      return;
    }

    state.standingsSignature = nextSignature;
    const fragment = document.createDocumentFragment();
    tables.forEach((group) => {
      fragment.appendChild(createStandingsCard(group.label, group.rows));
    });
    els.standingsContainer.replaceChildren(fragment);
  }

  function createStandingsCard(groupLabel, rows) {
    const card = document.createElement('div');
    card.className = 'standings-card';

    const header = document.createElement('div');
    header.className = 'standings-card__header';

    const title = document.createElement('h3');
    title.className = 'standings-card__title';
    title.textContent = groupLabel;

    const count = document.createElement('span');
    count.className = 'standings-card__count';
    count.textContent = `${rows.length} ${rows.length === 1 ? 'team' : 'teams'}`;

    header.append(title, count);

    const wrap = document.createElement('div');
    wrap.className = 'standings-table-wrap';

    const table = document.createElement('table');
    table.className = 'standings-table';
    table.setAttribute('aria-label', `${groupLabel} points table`);

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');

    const columns = [
      { key: 'pos', label: 'Pos', shortLabel: '#', title: 'Position', className: 'col-pos' },
      { key: 'team', label: 'Team', title: 'Team', className: 'col-team' },
      { key: 'p', label: 'P', title: 'Played', className: 'col-stat' },
      { key: 'w', label: 'W', title: 'Won', className: 'col-stat' },
      { key: 'd', label: 'D', title: 'Drawn', className: 'col-stat' },
      { key: 'l', label: 'L', title: 'Lost', className: 'col-stat' },
      { key: 'gf', label: 'GF', title: 'Goals For', className: 'col-stat col-gf' },
      { key: 'ga', label: 'GA', title: 'Goals Against', className: 'col-stat col-ga' },
      { key: 'gd', label: 'GD', title: 'Goal Difference', className: 'col-stat col-gd' },
      { key: 'pts', label: 'Pts', title: 'Points', className: 'col-pts' }
    ];

    columns.forEach((col) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.className = col.className;
      th.title = col.title;

      if (col.shortLabel) {
        th.setAttribute('aria-label', col.title);
        const full = document.createElement('span');
        full.className = 'col-label-full';
        full.textContent = col.label;
        const short = document.createElement('span');
        short.className = 'col-label-short';
        short.setAttribute('aria-hidden', 'true');
        short.textContent = col.shortLabel;
        th.append(full, short);
      } else {
        th.textContent = col.label;
      }

      headRow.appendChild(th);
    });

    thead.appendChild(headRow);

    const tbody = document.createElement('tbody');
    rows.forEach((row, index) => {
      const tr = document.createElement('tr');
      if (index === 0 && row.p > 0) {
        tr.className = 'is-leader';
      }

      const posTd = document.createElement('td');
      posTd.className = 'col-pos';
      const posSpan = document.createElement('span');
      posSpan.className = 'pos-num';
      posSpan.textContent = String(index + 1);
      posTd.appendChild(posSpan);
      tr.appendChild(posTd);

      const teamTd = document.createElement('td');
      teamTd.className = 'col-team';
      const teamSpan = document.createElement('span');
      teamSpan.className = 'team-name';
      teamSpan.textContent = row.name;
      teamTd.appendChild(teamSpan);
      tr.appendChild(teamTd);

      const statValues = [
        { value: row.p, className: 'col-stat' },
        { value: row.w, className: 'col-stat' },
        { value: row.d, className: 'col-stat' },
        { value: row.l, className: 'col-stat' },
        { value: row.gf, className: 'col-stat col-gf' },
        { value: row.ga, className: 'col-stat col-ga' }
      ];

      statValues.forEach((stat) => {
        const td = document.createElement('td');
        td.className = stat.className;
        td.textContent = String(stat.value);
        tr.appendChild(td);
      });

      const gdTd = document.createElement('td');
      gdTd.className = 'col-stat col-gd';
      if (row.gd > 0) {
        gdTd.classList.add('is-pos');
        gdTd.textContent = `+${row.gd}`;
      } else if (row.gd < 0) {
        gdTd.classList.add('is-neg');
        gdTd.textContent = String(row.gd);
      } else {
        gdTd.textContent = '0';
      }
      tr.appendChild(gdTd);

      const ptsTd = document.createElement('td');
      ptsTd.className = 'col-pts';
      ptsTd.textContent = String(row.pts);
      tr.appendChild(ptsTd);

      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    wrap.appendChild(table);
    card.append(header, wrap);
    return card;
  }

  function interleaveAndNumberMatches(rawMatches) {
    const sorted = rawMatches
      .map((match, index) => ({ match, index }))
      .sort((a, b) => compareMatches(a, b))
      .map(({ match }) => match);

    const groupA = [];
    const groupB = [];
    const others = [];

    sorted.forEach((match) => {
      const group = getMatchGroup(match);
      if (group === 'group-a') {
        groupA.push(match);
      } else if (group === 'group-b') {
        groupB.push(match);
      } else {
        others.push(match);
      }
    });

    const interleaved = [];
    const maxPairs = Math.max(groupA.length, groupB.length);
    for (let i = 0; i < maxPairs; i++) {
      if (i < groupA.length) {
        interleaved.push(groupA[i]);
      }
      if (i < groupB.length) {
        interleaved.push(groupB[i]);
      }
    }
    interleaved.push(...others);

    return interleaved.map((match, index) => ({
      ...match,
      no: index + 1
    }));
  }

  function compareMatches(a, b) {
    const numA = parseSortableNumber(a.match.no);
    const numB = parseSortableNumber(b.match.no);
    if (numA !== null && numB !== null && numA !== numB) {
      return numA - numB;
    }
    if (numA !== null && numB === null) {
      return -1;
    }
    if (numA === null && numB !== null) {
      return 1;
    }
    return a.index - b.index;
  }

  function parseSortableNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    const str = cleanString(value);
    if (!str) {
      return null;
    }
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }

  function formatMatchNumber(value) {
    const str = cleanString(value);
    if (!str) {
      return '';
    }
    const num = Number(str);
    if (Number.isFinite(num)) {
      return `Match ${String(num).padStart(2, '0')}`;
    }
    return /^match\b/i.test(str) ? str : `Match ${str}`;
  }

  function getEmptyMessage() {
    if (state.filter === 'group-a') {
      return 'No Group A matches found in the sheet.';
    }
    if (state.filter === 'group-b') {
      return 'No Group B matches found in the sheet.';
    }
    return 'No matches are listed in the Fixtures & Results tab yet.';
  }

  function cleanString(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value).trim();
  }

  init();
})();
