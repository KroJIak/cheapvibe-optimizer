/*
 * CheapVibe Optimizer — content script.
 *
 * Responsibilities:
 *  - apply CSS-gated optimization switches to <html> and .lp[data-motion];
 *  - mount the snow switch in the site header and keep it alive across SPA
 *    re-renders;
 *  - detect site updates via Next.js build id + CSS chunk hashes + DOM probes;
 *  - show a dismissible compatibility/update notice and open prefilled GitHub
 *    issues/releases on user action.
 *
 * The script never rewrites site DOM content and never fetches remote code.
 */
(function initCheapVibeOptimizerContent() {
  'use strict';

  const CVO = globalThis.CVO;
  if (!CVO) return;
  if (globalThis.__CVO_CONTENT_LOADED__) return;
  globalThis.__CVO_CONTENT_LOADED__ = true;

  const { STORAGE_KEYS, SITE_PROFILE } = CVO;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const SNOWFLAKE_PATHS = [
    'm10 20-1.25-2.5L6 18',
    'M10 4 8.75 6.5 6 6',
    'm14 20 1.25-2.5L18 18',
    'm14 4 1.25 2.5L18 6',
    'm17 21-3-6h-4',
    'm17 3-3 6 1.5 3',
    'M2 12h6.5L10 9',
    'm20 10-1.5 2 1.5 2',
    'M22 12h-6.5L14 15',
    'm4 10 1.5 2L4 14',
    'm7 21 3-6-1.5-3',
    'm7 3 3 6h4',
  ];

  const NOTICE_PATHS = [
    'M12 9v4',
    'M12 17h.01',
    'M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  ];

  function createSvgIcon(paths, className) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);

    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

  let settings = { ...CVO.DEFAULTS };
  let dismissed = {};
  let updateState = null;
  let pageStatus = null;

  let settingsTouched = false;
  let observerStarted = false;
  let headerMountAllowed = false;
  let headerMountTimer = 0;
  let pageCheckReady = false;
  let pageCheckTimer = 0;
  let incompatibleRetries = 0;
  let incompatibleSettled = false;
  let incompatibleRetryTimer = 0;
  let syncTimer = 0;
  let lastHref = '';
  let lastReportKey = '';

  let switchEl = null;
  let homeLinkEl = null;
  let bannerEl = null;
  let bannerKey = '';
  let bannerAction = null;

  const motionOriginals = new WeakMap();

  /* ---------------------------------------------------------------------- *
   * Storage helpers
   * ---------------------------------------------------------------------- */

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (items) => {
          if (chrome.runtime.lastError) {
            resolve({});
            return;
          }
          resolve(items || {});
        });
      } catch {
        resolve({});
      }
    });
  }

  function storageSet(values) {
    try {
      chrome.storage.local.set(values, () => {
        // Reading lastError prevents "Unchecked runtime.lastError" noise when
        // the extension is reloaded while a tab is still open.
        void chrome.runtime.lastError;
      });
    } catch {
      // Extension context was invalidated (reload/update); nothing to do.
    }
  }

  function getExtensionVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return 'unknown';
    }
  }

  function currentLang() {
    return CVO.resolveLanguage(settings.lang);
  }

  function t(key, vars) {
    return CVO.t(key, currentLang(), vars);
  }

  /* ---------------------------------------------------------------------- *
   * Applying optimization switches
   * ---------------------------------------------------------------------- */

  function applyAll() {
    const root = document.documentElement;
    if (!root) return;

    if (settings.snow) root.removeAttribute('data-cvo-snow');
    else root.setAttribute('data-cvo-snow', 'off');

    const motionOff = Boolean(settings.enabled && settings.disableAnimations);
    const heavyOff = Boolean(settings.enabled && settings.disableHeavyEffects);

    if (motionOff) root.setAttribute('data-cvo-motion', 'off');
    else root.removeAttribute('data-cvo-motion');

    if (heavyOff) root.setAttribute('data-cvo-heavy', 'off');
    else root.removeAttribute('data-cvo-heavy');

    applyMotionAttribute(motionOff);
    applyPaused();
  }

  function applyMotionAttribute(off) {
    const roots = document.querySelectorAll(SITE_PROFILE.selectors.root);
    roots.forEach((el) => {
      if (off) {
        if (!motionOriginals.has(el)) {
          motionOriginals.set(el, el.getAttribute('data-motion') || 'full');
        }
        if (el.getAttribute('data-motion') !== 'system') {
          el.setAttribute('data-motion', 'system');
        }
      } else {
        const original = motionOriginals.get(el);
        if (original !== undefined && el.getAttribute('data-motion') === 'system') {
          el.setAttribute('data-motion', original);
        }
      }
    });
  }

  function applyPaused() {
    const root = document.documentElement;
    if (!root) return;
    const pause = Boolean(settings.enabled && settings.pauseInBackground && document.hidden);
    if (pause) root.setAttribute('data-cvo-paused', 'on');
    else root.removeAttribute('data-cvo-paused');
  }

  function saveSettings(patch) {
    settingsTouched = true;
    settings = CVO.normalizeSettings({ ...settings, ...patch });
    applyAll();
    updateSwitch();
    runSyncNow();
    storageSet({ [STORAGE_KEYS.settings]: settings });
    return settings;
  }

  /* ---------------------------------------------------------------------- *
   * Header snow switch
   * ---------------------------------------------------------------------- */

  function ensureHeaderSwitch() {
    if (!document.body) return;

    const hasWinter = Boolean(
      document.querySelector(SITE_PROFILE.selectors.winter) ||
        document.querySelector('[class*="year-review-winter_decor"]'),
    );
    const headerRight = document.querySelector(SITE_PROFILE.selectors.headerRight);

    if (!hasWinter || !headerRight) {
      if (switchEl && switchEl.isConnected) switchEl.remove();
      return;
    }

    if (!switchEl) {
      switchEl = document.createElement('button');
      switchEl.type = 'button';
      switchEl.className = 'cvo-snow-toggle';
      switchEl.setAttribute('role', 'switch');
      switchEl.setAttribute('aria-label', 'Снег на странице');
      switchEl.appendChild(createSvgIcon(SNOWFLAKE_PATHS, 'cvo-snow-toggle__icon'));
      const dot = document.createElement('span');
      dot.className = 'cvo-snow-toggle__dot';
      dot.setAttribute('aria-hidden', 'true');
      switchEl.appendChild(dot);
      switchEl.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        saveSettings({ snow: !settings.snow });
      });
    }

    updateSwitch();

    if (!switchEl.isConnected) {
      const anchor = headerRight.querySelector('.nt-bell, .lp-header__burger');
      if (anchor && anchor.parentElement === headerRight) headerRight.insertBefore(switchEl, anchor);
      else headerRight.insertBefore(switchEl, headerRight.firstChild);
    }
  }

  function updateSwitch() {
    if (!switchEl) return;
    const on = Boolean(settings.snow);
    switchEl.setAttribute('aria-checked', on ? 'true' : 'false');
    switchEl.setAttribute('title', t(on ? 'snowOnTitle' : 'snowOffTitle'));
    switchEl.setAttribute('aria-label', t(on ? 'snowOnLabel' : 'snowOffLabel'));
  }

  /* ---------------------------------------------------------------------- *
   * "Главная" link in the site header
   * ---------------------------------------------------------------------- */

  function ensureHomeLink() {
    if (!document.body) return;

    const nav = document.querySelector('.hd .hd-nav');
    const enabled = Boolean(settings.addHomeLink);
    const siteOwnLink = nav
      ? nav.querySelector('a[href="/portal/dashboard"]:not([data-cvo-home-link])')
      : null;

    if (!enabled || !nav || siteOwnLink) {
      if (homeLinkEl && homeLinkEl.isConnected) homeLinkEl.remove();
      return;
    }

    if (!homeLinkEl) {
      homeLinkEl = document.createElement('a');
      homeLinkEl.href = '/portal/dashboard';
      homeLinkEl.className = 'hd-link hd-type';
      homeLinkEl.dataset.cvoHomeLink = 'true';
      homeLinkEl.setAttribute('aria-label', 'Главная');

      const ghost = document.createElement('span');
      ghost.className = 'hd-type__ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.textContent = 'Главная';

      const live = document.createElement('span');
      live.className = 'hd-type__live';
      live.setAttribute('aria-hidden', 'true');
      live.textContent = 'Главная';

      homeLinkEl.append(ghost, live);
    }

    if (!homeLinkEl.isConnected) nav.insertBefore(homeLinkEl, nav.firstElementChild);
    updateHomeLink();
  }

  function updateHomeLink() {
    if (!homeLinkEl) return;
    const path = location.pathname.replace(/\/+$/, '') || '/';
    const active = path === '/portal' || path === '/portal/dashboard';
    if (active) homeLinkEl.setAttribute('aria-current', 'page');
    else homeLinkEl.removeAttribute('aria-current');
  }

  /* ---------------------------------------------------------------------- *
   * Site compatibility detection
   * ---------------------------------------------------------------------- */

  function extractBuildId() {
    const scripts = document.querySelectorAll('script:not([src])');
    for (const script of scripts) {
      const text = script.textContent || '';
      if (!text.includes('__next_f')) continue;
      const escaped = text.match(/\\"b\\":\\"([^"\\]+)\\"/);
      if (escaped) return escaped[1];
      const plain = text.match(/"b":"([^"]+)"/);
      if (plain) return plain[1];
    }
    return null;
  }

  function extractCssHashes() {
    const hashes = new Set();
    const links = document.querySelectorAll('link[rel="stylesheet"][href]');
    links.forEach((link) => {
      const href = link.getAttribute('href') || '';
      const match = href.match(/\/_next\/static\/css\/([a-f0-9]{8,})\.css/);
      if (match) hashes.add(match[1]);
    });
    return Array.from(hashes);
  }

  function collectChecks() {
    const hasRoot = Boolean(document.querySelector(SITE_PROFILE.selectors.root));
    const hasHeader = Boolean(document.querySelector(SITE_PROFILE.selectors.header));
    const hasHeaderRight = Boolean(document.querySelector(SITE_PROFILE.selectors.headerRight));
    return [
      {
        id: 'root',
        required: true,
        ok: hasRoot,
      },
      {
        id: 'header',
        required: true,
        ok: hasHeader && hasHeaderRight,
      },
      {
        id: 'motion',
        required: true,
        ok: Boolean(document.querySelector(SITE_PROFILE.selectors.motion)),
      },
      {
        id: 'winter',
        required: false,
        ok: Boolean(document.querySelector(SITE_PROFILE.selectors.winter)),
      },
    ];
  }

  function evaluatePageStatus() {
    if (document.readyState === 'loading' || !document.body) return null;

    const buildId = extractBuildId();
    const cssHashes = extractCssHashes();
    const checks = collectChecks();
    const result = CVO.classifySite({ buildId, cssHashes, checks });

    return {
      ...result,
      checks,
      url: `${location.origin}${location.pathname}`,
      title: document.title,
      checkedAt: Date.now(),
    };
  }

  function reportPageStatus(status) {
    const key = [
      status.status,
      status.buildId || '',
      status.failedRequired.join(','),
      status.failedOptional.join(','),
      status.unknownCss.join(','),
      location.pathname,
    ].join('|');
    if (key === lastReportKey) return;
    lastReportKey = key;

    storageSet({
      [STORAGE_KEYS.siteStatus]: {
        status: status.status,
        changed: status.changed,
        incompatible: status.incompatible,
        buildId: status.buildId,
        buildChanged: status.buildChanged,
        unknownCss: status.unknownCss,
        failedRequired: status.failedRequired,
        failedOptional: status.failedOptional,
        checks: status.checks,
        url: status.url,
        title: status.title,
        checkedAt: status.checkedAt,
        version: getExtensionVersion(),
      },
    });
  }

  /* ---------------------------------------------------------------------- *
   * Notice banner
   * ---------------------------------------------------------------------- */

  function buildReportUrl() {
    const status = pageStatus || {};
    return CVO.buildIssueUrl({
      version: getExtensionVersion(),
      status: status.status || 'unknown',
      url: `${location.origin}${location.pathname}`,
      buildId: status.buildId || '',
      failedRequired: status.failedRequired || [],
      failedOptional: status.failedOptional || [],
      lang: currentLang(),
    });
  }

  function getBannerElement() {
    if (!document.body) return null;

    if (!bannerEl) {
      bannerEl = document.createElement('div');
      bannerEl.className = 'cvo-banner';
      bannerEl.setAttribute('role', 'status');
      bannerEl.setAttribute('aria-live', 'polite');

      const mark = document.createElement('span');
      mark.className = 'cvo-banner__mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.appendChild(createSvgIcon(NOTICE_PATHS));

      const body = document.createElement('div');
      body.className = 'cvo-banner__body';

      const title = document.createElement('b');
      title.className = 'cvo-banner__title';

      const text = document.createElement('p');
      text.className = 'cvo-banner__text';

      const actions = document.createElement('div');
      actions.className = 'cvo-banner__actions';

      const primary = document.createElement('button');
      primary.type = 'button';
      primary.className = 'cvo-banner__btn cvo-banner__btn--primary';
      primary.dataset.action = 'primary';

      const secondary = document.createElement('button');
      secondary.type = 'button';
      secondary.className = 'cvo-banner__btn';
      secondary.dataset.action = 'secondary';

      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'cvo-banner__close';
      close.dataset.action = 'close';
      close.setAttribute('aria-label', 'Закрыть уведомление');
      close.textContent = '×';

      actions.append(primary, secondary);
      body.append(title, text, actions);
      bannerEl.append(mark, body, close);
      bannerEl.addEventListener('click', onBannerClick);
    }

    if (!bannerEl.isConnected) document.body.appendChild(bannerEl);
    return bannerEl;
  }

  function openExternal(url) {
    if (!url) return;
    const allowed = /^https:\/\/(github\.com|cheapvibecode\.(ru|com))\//i.test(url);
    if (!allowed) return;
    try {
      // Let the background open the tab: it works in both Chrome and Firefox
      // and is not subject to the page's popup blocker.
      chrome.runtime.sendMessage({ type: 'CVO_OPEN_URL', url }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Extension context was invalidated; fall back to window.open.
      try {
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch {
        // Popup blocker or restricted context; nothing else to do.
      }
    }
  }

  function onBannerClick(event) {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target || !bannerEl || !bannerEl.contains(target)) return;

    const action = target.getAttribute('data-action');
    if (action === 'close') {
      event.preventDefault();
      dismissCurrentBanner();
      return;
    }
    if (action === 'primary') {
      event.preventDefault();
      openExternal(bannerAction && bannerAction.primary);
      return;
    }
    if (action === 'secondary') {
      event.preventDefault();
      openExternal(bannerAction && bannerAction.secondary);
    }
  }

  function dismissCurrentBanner() {
    const next = { ...dismissed };
    if (bannerAction && bannerAction.dismiss) {
      if (bannerAction.dismiss.type === 'build') next.buildId = bannerAction.dismiss.value;
      if (bannerAction.dismiss.type === 'update') next.updateVersion = bannerAction.dismiss.value;
    }
    // Do not immediately show another banner of the other kind after closing.
    if (pageStatus && pageStatus.buildId) next.buildId = pageStatus.buildId;
    if (updateState && updateState.status === 'update-available' && updateState.latestVersion) {
      next.updateVersion = updateState.latestVersion;
    }
    dismissed = next;
    storageSet({ [STORAGE_KEYS.dismissed]: dismissed });
    renderBanner();
  }

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function renderBanner() {
    if (!document.body) return;
    if (!pageCheckReady) {
      if (bannerEl && bannerEl.isConnected) bannerEl.remove();
      bannerKey = '';
      bannerAction = null;
      return;
    }

    const buildId = (pageStatus && pageStatus.buildId) || extractBuildId() || 'unknown';
    const updateAvailable = Boolean(
      updateState && updateState.status === 'update-available' && updateState.latestVersion,
    );

    let model = null;

    if (pageStatus && pageStatus.incompatible && dismissed.buildId !== buildId) {
      model = {
        kind: 'danger',
        title: t('outdatedTitle'),
        text: t('bannerOutdatedText'),
        primary: { label: t('checkUpdate'), url: CVO.RELEASES_URL },
        secondary: { label: t('reportAuthor'), url: buildReportUrl() },
        dismiss: { type: 'build', value: buildId },
      };
    } else if (updateAvailable && dismissed.updateVersion !== updateState.latestVersion) {
      model = {
        kind: 'info',
        title: t('bannerUpdateTitle', { version: updateState.latestVersion }),
        text: t('bannerUpdateText'),
        primary: { label: t('download'), url: updateState.releaseUrl || CVO.RELEASES_URL },
        secondary: null,
        dismiss: { type: 'update', value: updateState.latestVersion },
      };
    } else if (
      pageStatus &&
      pageStatus.changed &&
      !pageStatus.incompatible &&
      dismissed.buildId !== buildId
    ) {
      model = {
        kind: 'warn',
        title: t('siteChangedTitle'),
        text: t('bannerChangedText'),
        primary: { label: t('checkUpdate'), url: CVO.RELEASES_URL },
        secondary: { label: t('reportAuthor'), url: buildReportUrl() },
        dismiss: { type: 'build', value: buildId },
      };
    }

    if (!model) {
      if (bannerEl && bannerEl.isConnected) bannerEl.remove();
      bannerKey = '';
      bannerAction = null;
      return;
    }

    const key = JSON.stringify([
      model.kind,
      model.title,
      model.text,
      model.primary && model.primary.label,
      model.primary && model.primary.url,
      model.secondary && model.secondary.label,
      model.secondary && model.secondary.url,
    ]);

    if (key === bannerKey && bannerEl && bannerEl.isConnected) return;

    const el = getBannerElement();
    if (!el) return;

    bannerKey = key;
    bannerAction = {
      primary: model.primary ? model.primary.url : '',
      secondary: model.secondary ? model.secondary.url : '',
      dismiss: model.dismiss,
    };

    if (el.dataset.kind !== model.kind) el.dataset.kind = model.kind;
    setText(el.querySelector('.cvo-banner__title'), model.title);
    setText(el.querySelector('.cvo-banner__text'), model.text);
    const close = el.querySelector('.cvo-banner__close');
    if (close) close.setAttribute('aria-label', t('closeNotice'));

    const primary = el.querySelector('[data-action="primary"]');
    const secondary = el.querySelector('[data-action="secondary"]');

    if (model.primary) {
      setText(primary, model.primary.label);
      primary.hidden = false;
    } else {
      primary.hidden = true;
    }

    if (model.secondary) {
      setText(secondary, model.secondary.label);
      secondary.hidden = false;
    } else {
      secondary.hidden = true;
    }
  }

  /* ---------------------------------------------------------------------- *
   * Sync loop
   * ---------------------------------------------------------------------- */

  function runSyncNow() {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = 0;
    }
    syncNow();
  }

  function scheduleSync(delay = 80) {
    if (syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      syncNow();
    }, delay);
  }

  function schedulePageCheck(delay) {
    if (pageCheckTimer) clearTimeout(pageCheckTimer);
    pageCheckTimer = setTimeout(() => {
      pageCheckTimer = 0;
      pageCheckReady = true;
      runSyncNow();
    }, delay);
  }

  function resetPageCheck() {
    pageCheckReady = false;
    incompatibleRetries = 0;
    incompatibleSettled = false;
    pageStatus = null;
    if (incompatibleRetryTimer) {
      clearTimeout(incompatibleRetryTimer);
      incompatibleRetryTimer = 0;
    }
  }

  function syncNow() {
    lastHref = location.href;
    applyAll();
    if (headerMountAllowed) {
      ensureHeaderSwitch();
      ensureHomeLink();
    }
    updateHomeLink();

    if (pageCheckReady && document.readyState !== 'loading' && document.body) {
      const nextStatus = evaluatePageStatus();
      if (nextStatus) {
        if (nextStatus.incompatible && !incompatibleSettled && incompatibleRetries < 2) {
          // The app shell may still be hydrating; give it another moment before
          // telling the user that the extension is outdated.
          incompatibleRetries += 1;
          pageStatus = null;
          if (incompatibleRetryTimer) clearTimeout(incompatibleRetryTimer);
          incompatibleRetryTimer = setTimeout(() => {
            incompatibleRetryTimer = 0;
            if (pageCheckReady) runSyncNow();
          }, 800);
        } else {
          incompatibleRetries = 0;
          incompatibleSettled = Boolean(nextStatus.incompatible);
          pageStatus = nextStatus;
          reportPageStatus(nextStatus);
        }
      }
      renderBanner();
    }
  }

  function buildResponse() {
    return {
      ok: true,
      url: `${location.origin}${location.pathname}`,
      title: document.title,
      version: getExtensionVersion(),
      settings,
      updateState,
      siteStatus: pageStatus,
      applied: {
        enabled: Boolean(settings.enabled),
        snowHidden: !settings.snow,
        animationsDisabled: Boolean(settings.enabled && settings.disableAnimations),
        heavyEffectsDisabled: Boolean(settings.enabled && settings.disableHeavyEffects),
        backgroundPaused: Boolean(settings.enabled && settings.pauseInBackground),
      },
    };
  }

  /* ---------------------------------------------------------------------- *
   * Lifecycle and messaging
   * ---------------------------------------------------------------------- */

  function onStorageChanged(changes, area) {
    if (area !== 'local') return;
    let touched = false;

    if (changes[STORAGE_KEYS.settings]) {
      settingsTouched = true;
      settings = CVO.normalizeSettings(changes[STORAGE_KEYS.settings].newValue);
      touched = true;
    }
    if (changes[STORAGE_KEYS.dismissed]) {
      dismissed = changes[STORAGE_KEYS.dismissed].newValue || {};
      touched = true;
    }
    if (changes[STORAGE_KEYS.updateState]) {
      updateState = changes[STORAGE_KEYS.updateState].newValue || null;
      touched = true;
    }

    if (!touched) return;
    applyAll();
    updateSwitch();
    renderBanner();
    scheduleSync(40);
  }

  function startObserver() {
    if (observerStarted || !document.documentElement) return;
    observerStarted = true;
    lastHref = location.href;

    const observer = new MutationObserver((mutations) => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        resetPageCheck();
        renderBanner();
        scheduleSync(60);
        schedulePageCheck(600);
        return;
      }

      // If React re-renders the app shell and resets data-motion, restore the
      // extension's reduced-motion mode. Our own writes to "system" are ignored.
      for (const mutation of mutations) {
        if (
          mutation.type === 'attributes' &&
          mutation.target instanceof Element &&
          mutation.target.matches(SITE_PROFILE.selectors.root) &&
          settings.enabled &&
          settings.disableAnimations &&
          mutation.target.getAttribute('data-motion') !== 'system'
        ) {
          scheduleSync(30);
          return;
        }
      }

      if (!headerMountAllowed) return;

      if (settings.addHomeLink) {
        if (homeLinkEl && !homeLinkEl.isConnected) {
          scheduleSync(60);
          return;
        }
        if (!homeLinkEl && document.querySelector('.hd .hd-nav')) {
          scheduleSync(60);
          return;
        }
      }

      // Header is re-rendered by the portal layout on navigation. Re-mount the
      // switch only when it actually disappeared; avoid running sync on every
      // streaming chat token.
      if (switchEl && !switchEl.isConnected) {
        scheduleSync(60);
        return;
      }

      if (!switchEl && document.body) {
        const headerRight = document.querySelector(SITE_PROFILE.selectors.headerRight);
        const winter = document.querySelector(SITE_PROFILE.selectors.winter);
        if (headerRight && winter) scheduleSync(60);
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-motion'],
    });
  }

  function allowHeaderMountSoon() {
    if (headerMountAllowed || headerMountTimer) return;
    // Mount after hydration: inserting our switch into the React-managed
    // header before hydration can trigger a hydration mismatch.
    headerMountTimer = setTimeout(() => {
      headerMountTimer = 0;
      headerMountAllowed = true;
      runSyncNow();
    }, 200);
  }

  function onReady() {
    startObserver();
    runSyncNow();

    if (document.readyState === 'complete') {
      allowHeaderMountSoon();
      schedulePageCheck(200);
    } else {
      window.addEventListener('load', allowHeaderMountSoon, { once: true });
      window.addEventListener('load', () => schedulePageCheck(250), { once: true });
      // Fallbacks for pages whose load event is delayed by a slow resource.
      setTimeout(allowHeaderMountSoon, 2500);
      setTimeout(() => {
        if (!pageCheckReady) schedulePageCheck(0);
      }, 3000);
    }
  }

  function init() {
    const root = document.documentElement;
    if (root) {
      // Apply default attributes immediately so the first paint is already
      // quiet, then refine with persisted settings as soon as storage responds.
      applyAll();
    }

    storageGet([STORAGE_KEYS.settings, STORAGE_KEYS.dismissed, STORAGE_KEYS.updateState]).then(
      (items) => {
        if (!settingsTouched) {
          settings = CVO.normalizeSettings(items[STORAGE_KEYS.settings]);
        }
        dismissed = items[STORAGE_KEYS.dismissed] || dismissed;
        updateState = items[STORAGE_KEYS.updateState] || updateState;
        applyAll();

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', onReady, { once: true });
        } else {
          onReady();
        }
      },
    );

    try {
      chrome.storage.onChanged.addListener(onStorageChanged);
    } catch {
      // Ignore invalidated contexts.
    }

    document.addEventListener('visibilitychange', applyPaused);
    window.addEventListener('popstate', () => scheduleSync(40));

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      if (message.type === 'CVO_GET_STATUS') {
        runSyncNow();
        sendResponse(buildResponse());
        return false;
      }

      if (message.type === 'CVO_APPLY_SETTINGS') {
        settingsTouched = true;
        settings = CVO.normalizeSettings({ ...settings, ...(message.settings || {}) });
        storageSet({ [STORAGE_KEYS.settings]: settings });
        applyAll();
        updateSwitch();
        runSyncNow();
        sendResponse(buildResponse());
        return false;
      }

      if (message.type === 'CVO_RUN_OPTIMIZE') {
        settingsTouched = true;
        settings = CVO.normalizeSettings({
          ...settings,
          ...(message.settings || {}),
          enabled: true,
        });
        storageSet({ [STORAGE_KEYS.settings]: settings });
        applyAll();
        updateSwitch();
        runSyncNow();
        sendResponse(buildResponse());
        return false;
      }

      if (message.type === 'CVO_SET_SNOW') {
        saveSettings({ snow: Boolean(message.snow) });
        sendResponse(buildResponse());
        return false;
      }

      return false;
    });
  }

  init();
})();
