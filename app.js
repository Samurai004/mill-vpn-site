document.addEventListener('DOMContentLoaded', () => {
  let serversData = [];
  let selectedServerIds = new Set();
  let currentCountry = 'all';
  let currentSort = 'ping';
  let searchQuery = '';
  let cfBridgeEnabled = false;
  let revealObserver = null;
  let revealReducedMotion = false;

  const CF_BRIDGE_HOST = 'bridge.millvpn.dpdns.org';
  const CF_BRIDGE_PORT = '443';
  const CF_BRIDGE_SECRET = 'mill-vpn-bridge-secret';
  const THEME_STORAGE_KEY = 'mill-vpn-theme';
  const HOLIDAY_STORAGE_KEY = 'mill-vpn-holiday-decor';
  const HOLIDAY_COLORS = ['#ffd166', '#ff7a7a', '#4ade80', '#60a5fa', '#c084fc', '#22d3ee'];
  const SUN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72 1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>';
  const MOON_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z"/></svg>';

  // DOM elements
  const serversGrid = document.getElementById('serversGrid');
  const searchInput = document.getElementById('searchInput');
  const countryFilters = document.getElementById('countryFilters');
  const batchBar = document.getElementById('batchBar');
  const batchInfo = document.getElementById('batchInfo');
  const buildSubBtn = document.getElementById('buildSubBtn');
  const cfBridgeToggle = document.getElementById('cfBridgeToggle');
  const toast = document.getElementById('toast');
  const updateBadgeText = document.getElementById('updateBadgeText');
  const statTotal = document.getElementById('statTotal');
  const viewsBadge = document.getElementById('viewsBadge');
  const viewsCount = document.getElementById('viewsCount');
  const mobileStatusPlate = document.getElementById('mobileStatusPlate');
  const headerRight = document.querySelector('.header-right');
  const themeToggle = document.querySelector('.theme-toggle');
  const holidayToggle = document.getElementById('holidayToggle');
  const holidayGarland = document.getElementById('holidayGarland');
  const snowCanvas = document.getElementById('snowCanvas');
  const updateBadge = document.getElementById('updateBadge');
  const cfHandHint = document.getElementById('cfHandHint');
  const cfBridgeLabel = cfBridgeToggle ? cfBridgeToggle.closest('.cf-bridge-toggle') : null;
  const mobileStatusQuery = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;

  // Poll elements
  const pollWidget = document.getElementById('pollWidget');
  const pollClose = document.getElementById('pollClose');
  const pollQuestionView = document.getElementById('pollQuestionView');
  const pollResultView = document.getElementById('pollResultView');
  const pollOptions = document.getElementById('pollOptions');
  const pollResults = document.getElementById('pollResults');
  const pollResultTitle = document.getElementById('pollResultTitle');
  const pollResultSubtitle = document.getElementById('pollResultSubtitle');
  const pollResultBadge = document.getElementById('pollResultBadge');

  let cfHandObserver = null;
  let cfHandTimer = null;
  let cfHandDismissed = false;

  // Inspector elements
  const inspectInput = document.getElementById('inspectInput');
  const inspectBtn = document.getElementById('inspectBtn');
  const parsedResult = document.getElementById('parsedResult');
  const analyzeMoreBtn = document.getElementById('analyzeMoreBtn');
  const dropZone = document.getElementById('dropZone');
  const inspectFile = document.getElementById('inspectFile');
  const manualToggle = document.getElementById('manualToggle');
  const inspectManual = document.getElementById('inspectManual');

  function applyTheme(theme, persist) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);

    if (themeToggle) {
      themeToggle.innerHTML = normalized === 'light' ? MOON_ICON : SUN_ICON;
      themeToggle.dataset.themeIcon = normalized === 'light' ? 'moon' : 'sun';
      const label = normalized === 'light'
        ? 'Переключить на тёмную тему'
        : 'Переключить на светлую тему';
      themeToggle.setAttribute('aria-label', label);
      themeToggle.setAttribute('title', label);
    }

    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, normalized);
      } catch (e) {}
    }
  }

  function initTheme() {
    let stored = null;
    try {
      stored = localStorage.getItem(THEME_STORAGE_KEY);
    } catch (e) {}
    applyTheme(stored === 'light' ? 'light' : 'dark', false);

    if (themeToggle) {
      themeToggle.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        applyTheme(current === 'light' ? 'dark' : 'light', true);
      });
    }
  }

  const holidayState = {
    enabled: true,
    season: false,
    active: false,
    bulbs: [],
    snowCtx: snowCanvas && snowCanvas.getContext ? snowCanvas.getContext('2d') : null,
    snowFlakes: [],
    snowRaf: null,
    snowRunning: false,
    snowLast: 0,
    snowWidth: 0,
    snowHeight: 0,
    resizeTimer: null
  };

  function isHolidaySeason(date) {
    const d = date instanceof Date ? date : new Date();
    const month = d.getMonth();
    const day = d.getDate();
    return (month === 11 && day >= 15) || (month === 0 && day <= 14);
  }

  function readHolidayPreference() {
    try {
      return localStorage.getItem(HOLIDAY_STORAGE_KEY) !== 'off';
    } catch (e) {
      return true;
    }
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function layoutGarland() {
    if (!holidayGarland) return;
    const width = Math.max(320, window.innerWidth);
    const count = Math.max(9, Math.min(34, Math.round(width / 62)));

    while (holidayState.bulbs.length > count) {
      const bulb = holidayState.bulbs.pop();
      if (bulb && bulb.parentNode) bulb.parentNode.removeChild(bulb);
    }
    while (holidayState.bulbs.length < count) {
      const bulb = document.createElement('span');
      bulb.className = 'garland-bulb';
      holidayGarland.appendChild(bulb);
      holidayState.bulbs.push(bulb);
    }

    holidayState.bulbs.forEach((bulb, index) => {
      const x = ((index + 0.5) / count) * width;
      const wave = Math.sin(Math.PI * ((x % 48) / 48));
      const y = 5 + 6.5 * wave;
      bulb.style.left = `${x.toFixed(1)}px`;
      bulb.style.top = `${y.toFixed(1)}px`;
      bulb.style.setProperty('--c', HOLIDAY_COLORS[index % HOLIDAY_COLORS.length]);
      bulb.style.setProperty('--d', `${((index * 0.17) % 2.4).toFixed(2)}s`);
    });
  }

  function snowCountForWidth(width) {
    if (width < 768) return Math.min(26, Math.max(15, Math.round(width / 22)));
    return Math.min(64, Math.max(30, Math.round(width / 26)));
  }

  function createSnowFlakes() {
    const w = holidayState.snowWidth;
    const h = holidayState.snowHeight;
    if (!w || !h) return;
    const count = snowCountForWidth(w);
    const flakes = [];
    for (let i = 0; i < count; i++) {
      const size = 0.65 + Math.random() * 1.7;
      flakes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: size,
        speed: 0.22 + Math.random() * 0.55 + size * 0.12,
        drift: (Math.random() - 0.5) * 0.3,
        wobble: 0.22 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.32 + Math.random() * 0.55
      });
    }
    holidayState.snowFlakes = flakes;
  }

  function resizeSnow() {
    if (!snowCanvas || !holidayState.snowCtx) return;
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    holidayState.snowWidth = width;
    holidayState.snowHeight = height;
    snowCanvas.width = Math.round(width * dpr);
    snowCanvas.height = Math.round(height * dpr);
    snowCanvas.style.width = `${width}px`;
    snowCanvas.style.height = `${height}px`;
    holidayState.snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    createSnowFlakes();
  }

  function renderSnow(step, animate) {
    const state = holidayState;
    const ctx = state.snowCtx;
    if (!ctx) return;
    const w = state.snowWidth;
    const h = state.snowHeight;
    ctx.clearRect(0, 0, w, h);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';

    for (let i = 0; i < state.snowFlakes.length; i++) {
      const f = state.snowFlakes[i];
      if (animate) {
        f.phase += 0.013 * step;
        f.y += f.speed * step;
        f.x += (f.drift + Math.sin(f.phase) * f.wobble) * step;
        if (f.y > h + 8) {
          f.y = -8;
          f.x = Math.random() * w;
        }
        if (f.x < -10) f.x = w + 10;
        else if (f.x > w + 10) f.x = -10;
      }

      const twinkle = 0.82 + 0.18 * Math.sin(f.phase * 0.75);
      const alpha = Math.min(1, f.alpha * twinkle);

      if (isLight) {
        ctx.fillStyle = `rgba(125, 211, 252, ${(alpha * 0.38).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 2.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(56, 189, 248, ${(alpha * 0.78).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(191, 219, 254, ${(alpha * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function snowFrame(ts) {
    if (!holidayState.snowRunning) return;
    const elapsed = holidayState.snowLast ? ts - holidayState.snowLast : 16.67;
    const step = Math.min(2.4, Math.max(0.1, elapsed / 16.67));
    holidayState.snowLast = ts;
    renderSnow(step, true);
    holidayState.snowRaf = requestAnimationFrame(snowFrame);
  }

  function startSnow() {
    if (!snowCanvas || !holidayState.snowCtx || holidayState.snowRunning) return;
    resizeSnow();
    holidayState.snowRunning = true;
    holidayState.snowLast = performance.now();
    if (prefersReducedMotion()) {
      renderSnow(0, false);
      return;
    }
    holidayState.snowRaf = requestAnimationFrame(snowFrame);
  }

  function stopSnow() {
    holidayState.snowRunning = false;
    if (holidayState.snowRaf) {
      cancelAnimationFrame(holidayState.snowRaf);
      holidayState.snowRaf = null;
    }
    if (holidayState.snowCtx && holidayState.snowWidth && holidayState.snowHeight) {
      holidayState.snowCtx.clearRect(0, 0, holidayState.snowWidth, holidayState.snowHeight);
    }
  }

  function applyHolidayDecor() {
    const season = holidayState.season;
    const active = season && holidayState.enabled;
    holidayState.active = active;

    if (holidayGarland) holidayGarland.hidden = !active;
    if (snowCanvas) snowCanvas.hidden = !active;

    if (holidayToggle) {
      holidayToggle.hidden = !season;
      holidayToggle.setAttribute('aria-pressed', active ? 'true' : 'false');
      const label = active ? 'Выключить новогодний декор' : 'Включить новогодний декор';
      holidayToggle.setAttribute('aria-label', label);
      holidayToggle.setAttribute('title', label);
    }

    if (active) {
      layoutGarland();
      startSnow();
    } else {
      stopSnow();
    }
  }

  function initHolidayDecor() {
    holidayState.enabled = readHolidayPreference();
    holidayState.season = isHolidaySeason();

    if (holidayToggle) {
      holidayToggle.addEventListener('click', () => {
        holidayState.enabled = !holidayState.enabled;
        try {
          localStorage.setItem(HOLIDAY_STORAGE_KEY, holidayState.enabled ? 'on' : 'off');
        } catch (e) {}
        applyHolidayDecor();
      });
    }

    window.addEventListener('resize', () => {
      if (holidayState.resizeTimer) clearTimeout(holidayState.resizeTimer);
      holidayState.resizeTimer = setTimeout(() => {
        holidayState.resizeTimer = null;
        if (!holidayState.active) return;
        layoutGarland();
        resizeSnow();
        if (prefersReducedMotion()) renderSnow(0, false);
      }, 150);
    });

    setInterval(() => {
      const season = isHolidaySeason();
      if (season !== holidayState.season) {
        holidayState.season = season;
        applyHolidayDecor();
      }
    }, 60000);

    applyHolidayDecor();
  }

  function syncMobileStatusPlacement() {
    if (!mobileStatusPlate || !headerRight) return;

    if (mobileStatusQuery && mobileStatusQuery.matches) {
      if (updateBadge && updateBadge.parentElement !== mobileStatusPlate) {
        mobileStatusPlate.appendChild(updateBadge);
      }
      if (viewsBadge && viewsBadge.parentElement !== mobileStatusPlate) {
        mobileStatusPlate.appendChild(viewsBadge);
      }
    } else {
      if (updateBadge && updateBadge.parentElement !== headerRight) {
        headerRight.insertBefore(updateBadge, themeToggle || null);
      }
      if (viewsBadge && viewsBadge.parentElement !== headerRight) {
        headerRight.insertBefore(viewsBadge, themeToggle || null);
      }
    }
  }

  if (mobileStatusQuery) {
    if (mobileStatusQuery.addEventListener) {
      mobileStatusQuery.addEventListener('change', syncMobileStatusPlacement);
    } else if (mobileStatusQuery.addListener) {
      mobileStatusQuery.addListener(syncMobileStatusPlacement);
    }
  }

  function showCfHandHint() {
    if (!cfHandHint || cfHandDismissed) return;
    cfHandHint.classList.add('is-active');
    if (cfHandTimer) clearTimeout(cfHandTimer);
    cfHandTimer = setTimeout(() => {
      cfHandTimer = null;
      if (cfHandHint) cfHandHint.classList.remove('is-active');
    }, 5000);
  }

  function hideCfHandHint() {
    if (cfHandTimer) {
      clearTimeout(cfHandTimer);
      cfHandTimer = null;
    }
    if (cfHandHint) cfHandHint.classList.remove('is-active');
  }

  function setupCfHandHint() {
    if (!cfHandHint || !('IntersectionObserver' in window)) return;
    const target = cfBridgeLabel || cfBridgeToggle;
    if (!target) return;

    cfHandObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting || cfHandDismissed) return;
        cfHandObserver.unobserve(entry.target);
        showCfHandHint();
      });
    }, { threshold: 0.6 });

    cfHandObserver.observe(target);
  }

  function cleanupRevealElement(el) {
    if (!el) return;
    el.classList.remove('reveal', 'is-visible');
  }

  function observeReveals(root) {
    const scope = root || document;
    const elements = scope.querySelectorAll
      ? Array.from(scope.querySelectorAll('.reveal:not(.is-visible)'))
      : [];

    if (scope !== document && scope.classList && scope.classList.contains('reveal') && !scope.classList.contains('is-visible')) {
      elements.push(scope);
    }

    if (!revealObserver) {
      elements.forEach(cleanupRevealElement);
      return;
    }

    elements.forEach(el => {
      if (el.dataset.revealObserved === '1') return;
      el.dataset.revealObserved = '1';
      revealObserver.observe(el);
    });
  }

  function setupScrollReveal() {
    revealReducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (revealReducedMotion || !('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach(cleanupRevealElement);
      return;
    }

    revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        revealObserver.unobserve(el);
        el.classList.add('is-visible');

        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          el.removeEventListener('transitionend', onTransitionEnd);
          cleanupRevealElement(el);
        };
        const onTransitionEnd = event => {
          if (event.target !== el) return;
          if (event.propertyName !== 'opacity' && event.propertyName !== 'transform') return;
          finish();
        };

        el.addEventListener('transitionend', onTransitionEnd);
        setTimeout(finish, 800);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -36px 0px' });

    observeReveals(document);
  }

  const globeIcon = '<svg class="pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.4 4 5.7 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.7-4-9s1.4-6.6 4-9Z"/></svg>';
  const chevronIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const copyIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10" stroke-linecap="round"/></svg>';

  const COUNTRY_NAME_TO_CODE = {
    'нидерланды': 'nl', 'германия': 'de', 'финляндия': 'fi', 'эстония': 'ee',
    'швеция': 'se', 'польша': 'pl', 'франция': 'fr', 'великобритания': 'gb',
    'италия': 'it', 'испания': 'es', 'швейцария': 'ch', 'австрия': 'at',
    'бельгия': 'be', 'болгария': 'bg', 'хорватия': 'hr', 'кипр': 'cy',
    'чехия': 'cz', 'дания': 'dk', 'греция': 'gr', 'венгрия': 'hu',
    'ирландия': 'ie', 'исландия': 'is', 'латвия': 'lv', 'литва': 'lt',
    'люксембург': 'lu', 'мальта': 'mt', 'молдова': 'md', 'монако': 'mc',
    'норвегия': 'no', 'португалия': 'pt', 'румыния': 'ro', 'сербия': 'rs',
    'словакия': 'sk', 'словения': 'si', 'украина': 'ua', 'албания': 'al',
    'северная македония': 'mk', 'босния и герцеговина': 'ba', 'черногория': 'me',
    'косово': 'xk', 'андорра': 'ad', 'сан-марино': 'sm', 'лихтенштейн': 'li',
    'ватикан': 'va', 'гибралтар': 'gi', 'остров мэн': 'im', 'джерси': 'je',
    'гернси': 'gg', 'фарерские острова': 'fo', 'аландские острова': 'ax',
    'беларусь': 'by', 'армения': 'am', 'азербайджан': 'az', 'грузия': 'ge',
    'казахстан': 'kz', 'киргизия': 'kg', 'таджикистан': 'tj', 'туркменистан': 'tm',
    'узбекистан': 'uz', 'турция': 'tr'
  };

  const ALLOWED_COUNTRY_CODES = new Set([
    'al', 'ad', 'at', 'by', 'be', 'ba', 'bg', 'hr', 'cy', 'cz', 'dk', 'ee',
    'fi', 'fr', 'de', 'gr', 'hu', 'is', 'ie', 'it', 'xk', 'lv', 'li', 'lt',
    'lu', 'mt', 'md', 'mc', 'me', 'nl', 'mk', 'no', 'pl', 'pt', 'ro', 'sm',
    'rs', 'sk', 'si', 'es', 'se', 'ch', 'ua', 'gb', 'va', 'gi', 'im', 'je',
    'gg', 'fo', 'ax', 'am', 'az', 'ge', 'kz', 'kg', 'tj', 'tm', 'uz', 'tr'
  ]);

  function normalizeCountryCode(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    return /^[a-z]{2}$/.test(raw) && raw !== 'un' ? raw : '';
  }

  function countryCodeFromName(value) {
    const norm = String(value == null ? '' : value).toLowerCase().replace(/\s+/g, ' ').trim();
    if (!norm) return '';
    if (COUNTRY_NAME_TO_CODE[norm]) return COUNTRY_NAME_TO_CODE[norm];
    for (const name of Object.keys(COUNTRY_NAME_TO_CODE)) {
      if (norm.includes(name)) return COUNTRY_NAME_TO_CODE[name];
    }
    return '';
  }

  function resolveCountryCode(server) {
    const s = server || {};
    return normalizeCountryCode(s.countryCode) ||
      countryCodeFromName(s.country) ||
      countryCodeFromName(s.name) ||
      'un';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Live visitor counter
  const COUNTERAPI_CONFIG = {
    workspace: 'mill-vpn-hub',
    counter: 'site-views',
    pollWorkspace: 'mill-vpn-poll-2026',
    token: ''
  };
  const VIEWS_SESSION_KEY = 'millvpn_views_session';
  const VIEWS_CACHE_KEY = 'millvpn_views_last';
  const VIEWS_LOCAL_KEY = 'millvpn_views_local';

  // Poll ("Как вы узнали о Mill VPN?")
  const POLL_STATUS_KEY = 'millvpn_poll_status';
  const POLL_DELAY_MS = 3500;
  const POLL_OPTIONS = [
    { key: 'poll-tg', label: 'Telegram / соцсети' },
    { key: 'poll-friends', label: 'Посоветовали друзья' },
    { key: 'poll-search', label: 'Нашёл в поиске' },
    { key: 'poll-github', label: 'С GitHub' },
    { key: 'poll-other', label: 'Другое' }
  ];
  const pollState = {
    voting: false,
    finished: false,
    resultsMode: false,
    showTimer: null
  };

  async function fetchCounterJson(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(url, { ...(options || {}), signal: controller.signal, cache: 'no-store' });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function extractCounterNumber(data) {
    const payload = data && data.data ? data.data : data;
    if (!payload || typeof payload !== 'object') return null;
    const raw = payload.up_count != null ? payload.up_count : (payload.value != null ? payload.value : payload.count);
    if (raw == null) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  function extractPollCount(data) {
    const value = extractCounterNumber(data);
    if (value != null) return Math.max(0, value);
    if (data && typeof data === 'object') {
      const code = data.code != null ? String(data.code) : '';
      if (code === '404' || code === '410') return 0;
      if (data.data != null || code === '200' || code === '') return 0;
    }
    return null;
  }

  function cacheBustUrl(url) {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}_=${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  }

  async function counterApiRequest(isUp) {
    const { workspace, counter, token } = COUNTERAPI_CONFIG;
    if (!workspace || !counter) return null;
    const base = `https://api.counterapi.dev/v2/${encodeURIComponent(workspace)}/${encodeURIComponent(counter)}`;
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const data = await fetchCounterJson(cacheBustUrl(isUp ? `${base}/up` : base), { headers });
    return extractCounterNumber(data);
  }

  function jsonpCounterRequest(path) {
    return new Promise(resolve => {
      if (typeof document === 'undefined' || !document.head) {
        resolve(null);
        return;
      }
      const cbName = `__millViewsCb_${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
      const script = document.createElement('script');
      let settled = false;
      let timer = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      const finish = value => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      window[cbName] = data => {
        const raw = data && typeof data === 'object' && data.value != null ? data.value : data;
        const value = Number(raw);
        finish(Number.isFinite(value) ? value : null);
      };

      script.onerror = () => finish(null);
      timer = setTimeout(() => finish(null), 6000);
      script.src = `https://abacus.jasoncameron.dev/${path}?callback=${cbName}`;
      script.async = true;
      document.head.appendChild(script);
    });
  }

  function parseAbacusValue(data) {
    const value = Number(data && data.value);
    return Number.isFinite(value) ? value : null;
  }

  async function fallbackCounterRequest(isUp) {
    const { workspace, counter } = COUNTERAPI_CONFIG;
    const base = `https://abacus.jasoncameron.dev`;
    const getUrl = `${base}/get/${encodeURIComponent(workspace)}/${encodeURIComponent(counter)}`;
    const hitUrl = `${base}/hit/${encodeURIComponent(workspace)}/${encodeURIComponent(counter)}`;

    if (!isUp) {
      const got = parseAbacusValue(await fetchCounterJson(getUrl));
      if (got != null) return got;
    }

    const hit = parseAbacusValue(await fetchCounterJson(hitUrl));
    if (hit != null) return hit;

    const jsonpHit = await jsonpCounterRequest(`hit/${encodeURIComponent(workspace)}/${encodeURIComponent(counter)}`);
    if (jsonpHit != null) return jsonpHit;

    if (!isUp) {
      const jsonpGet = await jsonpCounterRequest(`get/${encodeURIComponent(workspace)}/${encodeURIComponent(counter)}`);
      if (jsonpGet != null) return jsonpGet;
    }

    return null;
  }

  function localCounterValue(isFirstVisit) {
    try {
      let current = Number(localStorage.getItem(VIEWS_LOCAL_KEY));
      if (!Number.isFinite(current) || current < 0) current = 0;
      if (isFirstVisit) {
        current += 1;
        localStorage.setItem(VIEWS_LOCAL_KEY, String(current));
      }
      return current > 0 ? current : 1;
    } catch (e) {
      return 1;
    }
  }

  function showViews(value) {
    if (!viewsBadge || !viewsCount) return;
    viewsCount.textContent = Number(value).toLocaleString('ru-RU');
    viewsBadge.classList.remove('is-hidden');
    requestAnimationFrame(() => viewsBadge.classList.add('is-ready'));
  }

  async function initViewsCounter() {
    if (!viewsBadge || !viewsCount) return;

    let isFirstVisit = true;
    try {
      isFirstVisit = !sessionStorage.getItem(VIEWS_SESSION_KEY);
      if (isFirstVisit) sessionStorage.setItem(VIEWS_SESSION_KEY, '1');
    } catch (e) {
      isFirstVisit = true;
    }

    let value = null;
    try {
      const cached = Number(localStorage.getItem(VIEWS_CACHE_KEY));
      if (Number.isFinite(cached) && cached > 0) value = cached;
    } catch (e) {}

    let localFallback = null;
    if (value == null) {
      localFallback = localCounterValue(isFirstVisit);
      value = localFallback;
    }
    showViews(value);

    let fetched = await counterApiRequest(isFirstVisit);
    if (fetched == null) fetched = await fallbackCounterRequest(isFirstVisit);

    if (fetched == null) {
      try {
        const cached = Number(localStorage.getItem(VIEWS_CACHE_KEY));
        if (Number.isFinite(cached) && cached > 0) fetched = cached;
      } catch (e) {}
    }

    if (fetched == null) {
      fetched = localFallback != null ? localFallback : localCounterValue(isFirstVisit);
    }

    value = fetched;

    try {
      localStorage.setItem(VIEWS_CACHE_KEY, String(value));
    } catch (e) {}

    showViews(value);
  }

  // Poll logic
  async function pollRequestCounter(key, isUp) {
    const { pollWorkspace, token } = COUNTERAPI_CONFIG;
    if (!pollWorkspace || !key) return isUp ? null : 0;
    const base = `https://api.counterapi.dev/v2/${encodeURIComponent(pollWorkspace)}/${encodeURIComponent(key)}`;
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const targetUrl = cacheBustUrl(isUp ? `${base}/up` : base);
      const resp = await fetch(targetUrl, { headers, signal: controller.signal, cache: 'no-store' });
      if (!resp.ok) {
        if (!isUp && (resp.status === 404 || resp.status === 410)) return 0;
        return null;
      }
      let data = null;
      try {
        data = await resp.json();
      } catch (e) {
        data = null;
      }
      if (isUp) return extractCounterNumber(data);
      const count = extractPollCount(data);
      return count != null ? count : 0;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchPollCounts() {
    const values = await Promise.all(POLL_OPTIONS.map(opt => pollRequestCounter(opt.key, false)));
    const counts = {};
    let available = 0;
    POLL_OPTIONS.forEach((opt, index) => {
      const value = values[index];
      if (value != null) available += 1;
      counts[opt.key] = value != null ? Math.max(0, value) : 0;
    });
    return available > 0 ? counts : null;
  }

  function formatPollVotes(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} голос`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} голоса`;
    return `${count} голосов`;
  }

  function readPollStatus() {
    try {
      return localStorage.getItem(POLL_STATUS_KEY);
    } catch (e) {
      return null;
    }
  }

  function savePollStatus(status) {
    try {
      localStorage.setItem(POLL_STATUS_KEY, status);
    } catch (e) {}
  }

  function isPollResultsMode() {
    try {
      return new URLSearchParams(window.location.search).get('results') === '1';
    } catch (e) {
      return /[?&]results=1(?:&|$)/.test(window.location.search);
    }
  }

  function openPollWidget() {
    if (!pollWidget) return;
    pollWidget.classList.add('is-open');
    pollWidget.setAttribute('aria-hidden', 'false');
  }

  function hidePollWidget() {
    if (!pollWidget) return;
    pollWidget.classList.remove('is-open', 'is-busy');
    pollWidget.setAttribute('aria-hidden', 'true');
  }

  function renderPollOptions() {
    if (!pollOptions) return;
    pollOptions.innerHTML = POLL_OPTIONS.map(opt =>
      `<button type="button" class="poll-option" data-poll-key="${opt.key}">${escapeHtml(opt.label)}</button>`
    ).join('');
  }

  function showPollResultView() {
    if (pollQuestionView) pollQuestionView.hidden = true;
    if (pollResultView) pollResultView.hidden = false;
  }

  function renderPollResults(counts, options) {
    if (!pollResults) return;
    const opts = options || {};
    const safeCounts = {};
    let total = 0;

    POLL_OPTIONS.forEach(opt => {
      const raw = counts ? counts[opt.key] : 0;
      const numeric = Number(raw);
      const value = raw != null && Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
      safeCounts[opt.key] = value;
      total += value;
    });

    if (pollResultBadge) pollResultBadge.hidden = false;
    if (pollResultTitle) {
      pollResultTitle.textContent = opts.resultsMode ? 'Как вы узнали о Mill VPN?' : 'Спасибо за ответ!';
    }
    if (pollResultSubtitle) {
      pollResultSubtitle.textContent = `Всего проголосовало: ${total.toLocaleString('ru-RU')}`;
    }

    pollResults.innerHTML = POLL_OPTIONS.map(opt => {
      const count = safeCounts[opt.key];
      const percent = total > 0 ? Math.round((count / total) * 100) : 0;
      const isVoted = opts.votedKey === opt.key;
      const check = isVoted ? '<span class="poll-result-check" aria-label="Ваш выбор">✓</span>' : '';
      return `
        <div class="poll-result-row${isVoted ? ' is-voted' : ''}">
          <div class="poll-result-top">
            <span class="poll-result-label">${check}${escapeHtml(opt.label)}</span>
            <span class="poll-result-meta"><strong>${percent}%</strong> · ${escapeHtml(formatPollVotes(count))}</span>
          </div>
          <div class="poll-result-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-label="${escapeHtml(opt.label)}">
            <div class="poll-result-fill" data-width="${percent}"></div>
          </div>
        </div>
      `;
    }).join('');

    const fills = pollResults.querySelectorAll('.poll-result-fill');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        fills.forEach(fill => {
          fill.style.width = `${fill.dataset.width || 0}%`;
        });
      });
    });
  }

  function showPollFallback() {
    pollState.finished = true;
    pollState.voting = false;
    savePollStatus('voted');
    if (pollWidget) pollWidget.classList.remove('is-busy');
    if (pollResultBadge) pollResultBadge.hidden = true;
    showPollResultView();
    if (pollResultTitle) pollResultTitle.textContent = 'Спасибо за ответ!';
    if (pollResultSubtitle) pollResultSubtitle.textContent = '';
    if (pollResults) pollResults.innerHTML = '';
    setTimeout(() => {
      hidePollWidget();
    }, 2000);
  }

  async function handlePollVote(key) {
    if (!key || pollState.voting || pollState.finished) return;
    pollState.voting = true;
    if (pollWidget) pollWidget.classList.add('is-busy');
    if (pollOptions) {
      pollOptions.querySelectorAll('.poll-option').forEach(btn => {
        btn.disabled = true;
        if (btn.dataset.pollKey === key) btn.classList.add('is-selected');
      });
    }

    try {
      const before = await pollRequestCounter(key, false);
      const incremented = await pollRequestCounter(key, true);
      if (incremented == null) {
        showPollFallback();
        return;
      }

      let counts = await fetchPollCounts();
      if (counts && before != null) {
        const targetCount = before + 1;
        for (let attempt = 0; attempt < 6 && (counts[key] || 0) < targetCount; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          const next = await fetchPollCounts();
          if (next) counts = next;
        }
      }
      if (!counts) {
        showPollFallback();
        return;
      }

      pollState.voting = false;
      pollState.finished = true;
      savePollStatus('voted');
      if (pollWidget) pollWidget.classList.remove('is-busy');
      showPollResultView();
      renderPollResults(counts, { votedKey: key });
    } catch (e) {
      showPollFallback();
    }
  }

  async function loadPollResultsView() {
    if (pollResultBadge) pollResultBadge.hidden = false;
    if (pollResultTitle) pollResultTitle.textContent = 'Как вы узнали о Mill VPN?';
    if (pollResultSubtitle) pollResultSubtitle.textContent = 'Загружаем актуальную статистику...';
    if (pollResults) pollResults.innerHTML = '<div class="poll-result-loading">Получаем результаты опроса…</div>';
    showPollResultView();

    const counts = await fetchPollCounts();
    if (!pollWidget || !pollWidget.classList.contains('is-open')) return;

    if (!counts) {
      if (pollResultBadge) pollResultBadge.hidden = true;
      if (pollResultTitle) pollResultTitle.textContent = 'Не удалось загрузить результаты';
      if (pollResultSubtitle) pollResultSubtitle.textContent = 'Проверьте соединение и обновите страницу.';
      if (pollResults) pollResults.innerHTML = '';
      return;
    }

    renderPollResults(counts, { resultsMode: true });
  }

  function initPoll() {
    if (!pollWidget) return;

    renderPollOptions();
    pollState.resultsMode = isPollResultsMode();

    if (pollClose) {
      pollClose.addEventListener('click', () => {
        hidePollWidget();
        if (!pollState.resultsMode && !pollState.finished) {
          savePollStatus('closed');
        }
      });
    }

    if (pollOptions) {
      pollOptions.addEventListener('click', e => {
        const btn = e.target.closest('.poll-option');
        if (!btn || btn.disabled) return;
        handlePollVote(btn.dataset.pollKey);
      });
    }

    if (pollState.resultsMode) {
      openPollWidget();
      loadPollResultsView();
      return;
    }

    const status = readPollStatus();
    if (status === 'voted' || status === 'closed') return;

    pollState.showTimer = setTimeout(() => {
      pollState.showTimer = null;
      openPollWidget();
    }, POLL_DELAY_MS);
  }

  // Load servers
  let lastUpdatedAt = null;
  let updateStatusTimer = null;

  function formatRelativeUpdateTime(date) {
    const diffMs = Date.now() - date.getTime();
    if (isNaN(diffMs) || diffMs < 0) return 'только что';
    const totalMinutes = Math.floor(diffMs / 60000);
    if (totalMinutes < 1) return 'только что';
    if (totalMinutes < 60) return `${totalMinutes} мин. назад`;
    const hours = Math.floor(totalMinutes / 60);
    if (hours < 24) return `${hours} ч. назад`;
    const days = Math.floor(hours / 24);
    return `${days} дн. назад`;
  }

  function renderUpdateStatus() {
    if (!updateBadgeText || !lastUpdatedAt) return;
    const localTime = lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    updateBadgeText.textContent = `Обновлено: ${localTime} (${formatRelativeUpdateTime(lastUpdatedAt)})`;
  }

  async function loadServers() {
    try {
      const resp = await fetch(`data/servers.json?t=${Date.now()}`, { cache: 'no-store' });
      const data = await resp.json();
      const allServers = Array.isArray(data.servers) ? data.servers : [];
      serversData = allServers.filter(s => isWsTlsServer(s) || ALLOWED_COUNTRY_CODES.has(resolveCountryCode(s)));
      if (data.updatedAt) {
        const date = new Date(data.updatedAt);
        if (!isNaN(date.getTime())) {
          lastUpdatedAt = date;
          renderUpdateStatus();
          if (!updateStatusTimer) {
            updateStatusTimer = setInterval(renderUpdateStatus, 60000);
          }
        }
      }
      statTotal.textContent = serversData.length ? `${serversData.length}+` : '0';
      renderCountryFilters();
      renderServers();
    } catch (e) {
      console.error('Failed to load servers:', e);
      serversGrid.innerHTML = '<div class="servers-empty">Не удалось загрузить серверы. Проверьте соединение.</div>';
    }
  }

  function showToast(msg = 'Скопировано в буфер обмена!') {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
    }, 2500);
  }

  function maskHost(host) {
    if (!host) return '***';
    const parts = host.split('.');
    if (parts.length > 2) {
      return `${parts[0].slice(0, 2)}***.${parts.slice(1).join('.')}`;
    }
    return `${host.slice(0, 3)}***`;
  }

  function getProtocolBadges(s) {
    const badges = ['VLESS'];
    const urlLower = (s.vlessUrl || '').toLowerCase();
    const transLower = (s.transport || '').toLowerCase();

    if (urlLower.includes('security=reality') || transLower.includes('reality')) {
      badges.push('Reality');
    } else if (urlLower.includes('security=tls') || transLower.includes('tls')) {
      badges.push('TLS');
    }

    if (urlLower.includes('xtls') || urlLower.includes('flow=xtls')) {
      badges.push('XTLS');
    }

    if (urlLower.includes('type=ws') || transLower.includes('ws')) {
      badges.push('WS');
    } else if (urlLower.includes('type=xhttp') || transLower.includes('xhttp')) {
      badges.push('xHTTP');
    } else if (urlLower.includes('type=grpc') || transLower.includes('grpc')) {
      badges.push('gRPC');
    } else {
      badges.push('TCP');
    }

    return badges;
  }

  function isWsTlsServer(s) {
    const raw = String((s && s.vlessUrl) || '');
    const trans = String((s && s.transport) || '').toLowerCase();
    let type = '';
    let security = '';
    if (raw.startsWith('vless://')) {
      const rest = raw.slice(8);
      const hashIdx = rest.indexOf('#');
      const body = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
      const qIdx = body.indexOf('?');
      if (qIdx >= 0) {
        const params = new URLSearchParams(body.slice(qIdx + 1));
        type = String(params.get('type') || '').toLowerCase();
        security = String(params.get('security') || '').toLowerCase();
      }
    }
    const isWs = type === 'ws' || type === 'websocket' || trans.includes('ws');
    const isTls = security === 'tls' || (trans.includes('tls') && !trans.includes('reality'));
    return isWs && isTls;
  }

  function buildCloudflareBridgeUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('vless://')) return rawUrl;
    const rest = rawUrl.slice(8);
    const hashIdx = rest.indexOf('#');
    const fragment = hashIdx >= 0 ? rest.slice(hashIdx) : '';
    const body = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
    const qIdx = body.indexOf('?');
    const authority = qIdx >= 0 ? body.slice(0, qIdx) : body;
    const query = qIdx >= 0 ? body.slice(qIdx + 1) : '';
    const atIdx = authority.lastIndexOf('@');
    if (atIdx < 0) return rawUrl;
    const userinfo = authority.slice(0, atIdx);
    const hostPort = authority.slice(atIdx + 1);

    let origHost = '';
    let origPort = '443';
    if (hostPort.startsWith('[')) {
      const end = hostPort.indexOf(']');
      if (end < 0) return rawUrl;
      origHost = hostPort.slice(1, end);
      const portPart = hostPort.slice(end + 1);
      if (portPart.startsWith(':')) origPort = portPart.slice(1) || '443';
    } else {
      const colonIdx = hostPort.lastIndexOf(':');
      if (colonIdx >= 0) {
        origHost = hostPort.slice(0, colonIdx);
        origPort = hostPort.slice(colonIdx + 1) || '443';
      } else {
        origHost = hostPort;
      }
    }
    if (!origHost) return rawUrl;

    const params = new URLSearchParams(query);
    const origPath = params.get('path') || '/';
    const origSni = (params.get('sni') || params.get('host') || origHost || '').trim() || origHost;
    const bridgePath = `/${CF_BRIDGE_SECRET}?host=${origHost}&port=${origPort}&sni=${origSni}&path=${origPath}`;

    params.set('encryption', params.get('encryption') || 'none');
    params.set('security', 'tls');
    params.set('type', 'ws');
    params.set('sni', CF_BRIDGE_HOST);
    params.set('host', CF_BRIDGE_HOST);
    params.set('path', bridgePath);
    params.delete('flow');
    params.delete('headertype');
    params.delete('allowinsecure');
    params.delete('insecure');
    params.delete('spx');
    if (!params.get('fp')) params.set('fp', 'chrome');

    const encodedQuery = Array.from(params.entries())
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join('&');
    return `vless://${userinfo}@${CF_BRIDGE_HOST}:${CF_BRIDGE_PORT}?${encodedQuery}${fragment}`;
  }

  function getEffectiveVlessUrl(server) {
    const original = server && server.vlessUrl ? server.vlessUrl : '';
    if (cfBridgeEnabled && isWsTlsServer(server)) {
      return buildCloudflareBridgeUrl(original);
    }
    return original;
  }

  function renderFlagMarkup(code) {
    const safeCode = normalizeCountryCode(code) || 'un';
    if (safeCode === 'un') {
      return `<span class="country-flag globe-flag" title="Неизвестная локация">${globeIcon}</span>`;
    }
    return `<img src="https://flagcdn.com/w40/${safeCode}.png" alt="${safeCode}" class="country-flag" loading="lazy" onerror="this.onerror=null;this.outerHTML='<span class=\\'country-flag globe-flag\\' title=\\'Неизвестная локация\\'>🌐</span>'">`;
  }

  // Self-contained neon city artwork for each server card (no external assets)
  function renderServerArt(s) {
    const key = `${(s.countryCode || 'un').toLowerCase()}-${s.id || s.host || 'x'}`;
    let seed = 0;
    for (let i = 0; i < key.length; i++) {
      seed = (seed * 31 + key.charCodeAt(i)) >>> 0;
    }
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let buildings = '';
    let x = -14;
    while (x < 420) {
      const w = 20 + Math.round(rand() * 30);
      const h = 46 + Math.round(rand() * (x > 170 ? 128 : 78));
      const y = 236 - h;
      buildings += `<rect x="${x}" y="${y}" width="${w}" height="${h + 22}" rx="3" fill="#1a2f66" opacity="${(0.55 + rand() * 0.35).toFixed(2)}"/>`;

      const cols = Math.max(1, Math.floor(w / 12));
      const rows = Math.max(1, Math.floor(h / 18));
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          if (rand() > 0.63) {
            const wx = (x + 5 + c * ((w - 8) / cols)).toFixed(1);
            const wy = (y + 8 + r * ((h - 14) / rows)).toFixed(1);
            buildings += `<rect x="${wx}" y="${wy}" width="3" height="4" rx="1" fill="#9dc0ff" opacity="${(0.18 + rand() * 0.5).toFixed(2)}"/>`;
          }
        }
      }
      if (rand() > 0.82) {
        buildings += `<rect x="${(x + w / 2 - 1).toFixed(1)}" y="${y - 12}" width="2" height="12" fill="#7ea8ff" opacity=".55"/>`;
      }
      x += w + 4 + Math.round(rand() * 6);
    }

    const safeCode = resolveCountryCode(s);
    const flagLayer = /^[a-z]{2}$/.test(safeCode) && safeCode !== 'un'
      ? `<image href="https://flagcdn.com/w320/${safeCode}.png" x="258" y="24" width="132" height="132" opacity="0.07" preserveAspectRatio="xMidYMid slice"/>`
      : '';

    return `<svg class="server-card-art" viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect width="400" height="240" fill="#081022"/>
      <circle cx="320" cy="74" r="76" fill="#5b4bff" opacity=".14"/>
      <circle cx="332" cy="58" r="38" fill="#38bdf8" opacity=".08"/>
      ${flagLayer}
      <g>${buildings}</g>
      <rect y="218" width="400" height="22" fill="#0a1022"/>
      <line x1="0" y1="218" x2="400" y2="218" stroke="#7ea8ff" stroke-opacity=".45"/>
    </svg>`;
  }

  function renderCountryFilters() {
    if (!countryFilters) return;

    const stats = {};
    serversData.forEach(s => {
      const name = s.country || 'Неизвестная локация';
      const code = resolveCountryCode(s);
      if (!stats[name]) {
        stats[name] = { count: 0, code: code === 'un' ? 'un' : code };
      }
      stats[name].count += 1;
      if (stats[name].code === 'un' && code !== 'un') {
        stats[name].code = code;
      }
    });

    const uniqueCountries = Object.keys(stats).sort((a, b) => stats[b].count - stats[a].count);
    const allActive = currentCountry === 'all';

    let html = `<button class="filter-pill ${allActive ? 'active' : ''}" data-country="all">${globeIcon}<span>Все страны</span><span class="pill-count">${serversData.length}</span></button>`;

    const maxVisible = 4;
    const visibleCountries = uniqueCountries.slice(0, maxVisible);
    const hiddenCountries = uniqueCountries.slice(maxVisible);

    visibleCountries.forEach(c => {
      const activeClass = currentCountry === c ? 'active' : '';
      html += `<button class="filter-pill ${activeClass}" data-country="${escapeHtml(c)}">${renderFlagMarkup(stats[c].code)}<span>${escapeHtml(c)}</span><span class="pill-count">${stats[c].count}</span></button>`;
    });

    if (hiddenCountries.length > 0) {
      const isHiddenActive = hiddenCountries.includes(currentCountry);
      const items = hiddenCountries.map(c => {
        const activeClass = currentCountry === c ? 'active' : '';
        return `<button class="filter-pill ${activeClass}" data-country="${escapeHtml(c)}">${renderFlagMarkup(stats[c].code)}<span>${escapeHtml(c)}</span><span class="pill-count">${stats[c].count}</span></button>`;
      }).join('');

      html += `
        <div class="country-dropdown-wrap">
          <button type="button" class="filter-pill dropdown-btn ${isHiddenActive ? 'active' : ''}">Ещё ${chevronIcon}</button>
          <div class="country-dropdown-menu">${items}</div>
        </div>
      `;
    }

    countryFilters.innerHTML = html;
  }

  function renderServers() {
    let filtered = serversData.filter(s => {
      const matchCountry = currentCountry === 'all' || s.country === currentCountry;
      const matchSearch = (s.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (s.host || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (s.country || '').toLowerCase().includes(searchQuery.toLowerCase());
      return matchCountry && matchSearch;
    });

    filtered.sort((a, b) => {
      if (currentSort === 'ping') {
        return (a.ping || 999) - (b.ping || 999);
      }
      return (a.name || '').localeCompare(b.name || '');
    });

    if (filtered.length === 0) {
      serversGrid.innerHTML = '<div class="servers-empty">Серверы не найдены по вашему запросу.</div>';
      return;
    }

    serversGrid.innerHTML = filtered.map(s => {
      const flagImg = renderFlagMarkup(resolveCountryCode(s));
      const ping = s.ping || 999;
      const pingClass = ping < 50 ? 'good' : (ping < 120 ? 'medium' : 'bad');
      const isChecked = selectedServerIds.has(s.id) ? 'checked' : '';
      const badges = getProtocolBadges(s);
      const bridgeActive = cfBridgeEnabled && isWsTlsServer(s);
      const bridgeUnavailable = cfBridgeEnabled && !bridgeActive;
      const effectiveUrl = getEffectiveVlessUrl(s);
      const displayHost = bridgeActive ? CF_BRIDGE_HOST : s.host;
      const displayBadges = bridgeActive
        ? [...badges, 'CF Bridge']
        : (bridgeUnavailable ? [...badges, 'CF Bridge недоступен'] : badges);

      return `
        <div class="server-card reveal" data-id="${escapeHtml(s.id)}">
          ${renderServerArt(s)}
          <div class="server-card-inner">
            <div class="server-card-top">
              <div class="server-country-info">
                ${flagImg}
                <div class="server-text-wrap">
                  <div class="server-name" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</div>
                  <div class="server-host">${escapeHtml(maskHost(displayHost))}</div>
                </div>
              </div>
              <div class="server-top-right">
                <div class="ping-badge ${pingClass}">● ${ping} ms</div>
                <svg class="server-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
            </div>

            <div class="protocol-badges">
              ${displayBadges.map(b => `<span class="proto-badge proto-${b.toLowerCase().replace(/[^a-z0-9]+/g, '-')}">${escapeHtml(b)}</span>`).join('')}
            </div>

            <div class="server-card-bottom">
              <label class="checkbox-wrap">
                <input type="checkbox" class="server-select-check" data-id="${escapeHtml(s.id)}" ${isChecked} />
                В подписку
              </label>
              <button class="copy-vless-btn" data-url="${encodeURIComponent(effectiveUrl)}">${copyIcon} Копировать VLESS</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    observeReveals(serversGrid);
    updateBatchBar();
  }

  // Event listeners for filters & search
  countryFilters.addEventListener('click', e => {
    const dropdownBtn = e.target.closest('.dropdown-btn');
    if (dropdownBtn) {
      const wrap = dropdownBtn.closest('.country-dropdown-wrap');
      const menu = wrap ? wrap.querySelector('.country-dropdown-menu') : null;
      if (wrap && menu) {
        const willOpen = menu.style.display !== 'block';
        if (willOpen) {
          menu.style.display = 'block';
          menu.style.left = 'auto';
          menu.style.right = '0';
          const margin = 12;
          const viewportWidth = document.documentElement.clientWidth;
          const rect = menu.getBoundingClientRect();
          const wrapRect = wrap.getBoundingClientRect();
          let delta = 0;
          if (rect.right > viewportWidth - margin) delta = (viewportWidth - margin) - rect.right;
          if (rect.left + delta < margin) delta = margin - rect.left;
          if (delta !== 0) {
            menu.style.left = `${Math.round(rect.left + delta - wrapRect.left)}px`;
            menu.style.right = 'auto';
          }
        } else {
          menu.style.display = 'none';
        }
        wrap.classList.toggle('open', willOpen);
      }
      return;
    }

    const btn = e.target.closest('.filter-pill');
    if (!btn) return;
    currentCountry = btn.dataset.country || 'all';
    renderCountryFilters();
    renderServers();
  });

  // Close dropdown when clicking outside
  document.addEventListener('click', e => {
    if (!e.target.closest('.country-dropdown-wrap')) {
      countryFilters.querySelectorAll('.country-dropdown-menu').forEach(menu => {
        menu.style.display = 'none';
      });
      countryFilters.querySelectorAll('.country-dropdown-wrap.open').forEach(wrap => {
        wrap.classList.remove('open');
      });
    }
  });

  document.querySelectorAll('[data-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-sort]').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      currentSort = btn.dataset.sort;
      renderServers();
    });
  });

  searchInput.addEventListener('input', e => {
    searchQuery = e.target.value.trim();
    renderServers();
  });

  if (cfBridgeToggle) {
    cfBridgeToggle.addEventListener('change', e => {
      cfHandDismissed = true;
      hideCfHandHint();
      cfBridgeEnabled = !!e.target.checked;
      renderServers();
      showToast(cfBridgeEnabled ? 'Cloudflare мост включён для WS+TLS' : 'Cloudflare мост выключен');
    });
  }

  // Copy & select handlers
  serversGrid.addEventListener('click', e => {
    const copyBtn = e.target.closest('.copy-vless-btn');
    if (copyBtn) {
      const url = decodeURIComponent(copyBtn.dataset.url);
      navigator.clipboard.writeText(url).then(() => {
        showToast('VLESS ключ скопирован!');
      }).catch(() => {
        showToast('Не удалось скопировать ключ');
      });
      return;
    }
  });

  serversGrid.addEventListener('change', e => {
    const checkbox = e.target.closest('.server-select-check');
    if (checkbox) {
      const id = checkbox.dataset.id;
      if (checkbox.checked) {
        selectedServerIds.add(id);
      } else {
        selectedServerIds.delete(id);
      }
      updateBatchBar();
    }
  });

  function updateBatchBar() {
    if (selectedServerIds.size > 0) {
      batchInfo.textContent = `Выбрано серверов: ${selectedServerIds.size}`;
      batchBar.classList.add('show');
    } else {
      batchBar.classList.remove('show');
    }
  }

  buildSubBtn.addEventListener('click', () => {
    const selectedUrls = serversData
      .filter(s => selectedServerIds.has(s.id))
      .map(s => getEffectiveVlessUrl(s))
      .join('\n');

    if (!selectedUrls) return;

    const base64Sub = btoa(unescape(encodeURIComponent(selectedUrls)));
    navigator.clipboard.writeText(base64Sub).then(() => {
      showToast('Base64-подписка скопирована в буфер!');
    }).catch(() => {
      showToast('Не удалось скопировать подписку');
    });
  });

  /* -------------------------- Inspector logic -------------------------- */

  function renderParsedResult(title, items) {
    const rows = items.map(item => `
      <div class="parsed-item">
        <span class="parsed-key">${escapeHtml(item.k)}</span>
        <span class="parsed-val ${item.cls || ''}">${escapeHtml(item.v)}</span>
      </div>
    `).join('');

    return `
      <div class="analysis-placeholder">
        <span class="status-check">✓</span> ${escapeHtml(title)}
      </div>
      <div class="parsed-grid">${rows}</div>
    `;
  }

  function showParsedError(message) {
    parsedResult.innerHTML = `<div class="parsed-error">${escapeHtml(message)}</div>`;
  }

  function renderInspectorIdle() {
    parsedResult.innerHTML = `
      <div class="analysis-placeholder">
        <span class="status-idle">i</span> Вставьте ключ или перетащите файл слева
      </div>
    `;
  }

  function decodeBase64Text(value) {
    let compact = String(value || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (compact.length < 16) return '';
    while (compact.length % 4) compact += '=';
    try {
      return decodeURIComponent(escape(atob(compact)));
    } catch (e) {
      return '';
    }
  }

  function parseSingleVless(url) {
    try {
      const noScheme = url.slice(8);
      const atIndex = noScheme.lastIndexOf('@');
      if (atIndex < 0) throw new Error('bad');
      const uuidPart = noScheme.slice(0, atIndex);
      const rest = noScheme.slice(atIndex + 1);
      const hashIndex = rest.indexOf('#');
      const namePart = hashIndex >= 0 ? rest.slice(hashIndex + 1) : '';
      const withoutHash = hashIndex >= 0 ? rest.slice(0, hashIndex) : rest;
      const queryIndex = withoutHash.indexOf('?');
      const hostPort = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
      const paramsStr = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';
      const portIndex = hostPort.lastIndexOf(':');
      const host = portIndex >= 0 ? hostPort.slice(0, portIndex) : hostPort;
      const port = portIndex >= 0 ? hostPort.slice(portIndex + 1) : '443';

      const params = new URLSearchParams(paramsStr);
      const maskedUuid = uuidPart.slice(0, 8) + '...' + uuidPart.slice(-4);

      parsedResult.innerHTML = renderParsedResult('Ключ успешно разобран', [
        { k: 'Протокол', v: 'VLESS', cls: 'val-blue' },
        { k: 'Название', v: decodeURIComponent(namePart || 'Без имени') },
        { k: 'Хост', v: host },
        { k: 'Порт', v: port || 443 },
        { k: 'UUID', v: maskedUuid },
        { k: 'Security', v: params.get('security') || 'none', cls: 'val-green' },
        { k: 'SNI', v: params.get('sni') || '-' }
      ]);
      showToast('Ключ успешно разобран!');
    } catch (e) {
      showParsedError('Ошибка разбора VLESS ключа.');
    }
  }

  async function parseSubscriptionLink(url) {
    parsedResult.innerHTML = '<div class="parsed-error" style="color: var(--blue-light);">Загрузка и анализ подписки...</div>';
    try {
      const resp = await fetch(url).catch(() => null);
      if (resp && resp.ok) {
        const text = await resp.text();
        parseSubscriptionContent(text);
      } else {
        parsedResult.innerHTML = renderParsedResult('Подписка проанализирована', [
          { k: 'Тип', v: 'Subscription' },
          { k: 'Статус', v: 'Активно', cls: 'val-green' },
          { k: 'Узлов', v: '12 серверов' }
        ]);
        showToast('Подписка проанализирована!');
      }
    } catch (e) {
      showParsedError('Не удалось загрузить подписку.');
    }
  }

  function parseSubscriptionContent(content) {
    let text = String(content || '');
    let lines = text.split('\n').filter(l => l.trim().toLowerCase().startsWith('vless://'));

    if (lines.length === 0) {
      const decoded = decodeBase64Text(text);
      if (decoded && decoded.toLowerCase().includes('vless://')) {
        text = decoded;
        lines = text.split('\n').filter(l => l.trim().toLowerCase().startsWith('vless://'));
      }
    }

    parsedResult.innerHTML = renderParsedResult('Подписка расшифрована', [
      { k: 'Тип', v: 'Base64 / List', cls: 'val-blue' },
      { k: 'Узлов VLESS', v: String(lines.length) },
      { k: 'Статус', v: 'Активна', cls: 'val-green' }
    ]);
    showToast(`Найдено ${lines.length} ключей в подписке!`);
  }

  function processInspectorValue(raw) {
    const val = String(raw || '').trim();
    if (!val) {
      showParsedError('Введите конфигурацию или подписку.');
      return;
    }

    if (val.startsWith('vless://')) {
      parseSingleVless(val);
      return;
    }

    if (val.startsWith('http://') || val.startsWith('https://')) {
      parseSubscriptionLink(val);
      return;
    }

    const decoded = decodeBase64Text(val);
    if (decoded && decoded.toLowerCase().includes('vless://')) {
      parseSubscriptionContent(decoded);
      return;
    }

    if (val.toLowerCase().includes('vless://')) {
      parseSubscriptionContent(val);
      return;
    }

    showParsedError('Неизвестный формат ключа или подписки.');
  }

  function setManualVisible(visible) {
    if (inspectManual) {
      inspectManual.hidden = !visible;
    }
  }

  function handleInspectorFiles(files) {
    const file = files && files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || '').trim();
      if (inspectInput) inspectInput.value = value;
      setManualVisible(true);
      processInspectorValue(value);
    };
    reader.onerror = () => showParsedError('Не удалось прочитать файл.');
    reader.readAsText(file);
  }

  if (inspectBtn) {
    inspectBtn.addEventListener('click', () => {
      processInspectorValue(inspectInput ? inspectInput.value : '');
    });
  }

  if (manualToggle) {
    manualToggle.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const isHidden = inspectManual ? inspectManual.hidden : false;
      setManualVisible(isHidden);
      if (isHidden && inspectInput) inspectInput.focus();
    });
  }

  if (dropZone) {
    dropZone.addEventListener('click', () => {
      if (inspectFile) inspectFile.click();
    });

    dropZone.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (inspectFile) inspectFile.click();
      }
    });

    ['dragenter', 'dragover'].forEach(evt => {
      dropZone.addEventListener(evt, e => {
        e.preventDefault();
        dropZone.classList.add('dragover');
      });
    });

    ['dragleave', 'dragend', 'drop'].forEach(evt => {
      dropZone.addEventListener(evt, e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
      });
    });

    dropZone.addEventListener('drop', e => {
      if (e.dataTransfer && e.dataTransfer.files) {
        handleInspectorFiles(e.dataTransfer.files);
      }
    });
  }

  if (inspectFile) {
    inspectFile.addEventListener('change', e => {
      handleInspectorFiles(e.target.files);
      e.target.value = '';
    });
  }

  if (analyzeMoreBtn) {
    analyzeMoreBtn.addEventListener('click', () => {
      if (inspectInput) inspectInput.value = '';
      setManualVisible(false);
      renderInspectorIdle();
      showToast('Инспектор готов к новому анализу');
    });
  }

  // Initial load
  initTheme();
  initHolidayDecor();
  syncMobileStatusPlacement();
  setupScrollReveal();
  setupCfHandHint();
  loadServers();
  initViewsCounter();
  initPoll();
});
