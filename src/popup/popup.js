/*
 * CheapVibe Optimizer — popup controller.
 *
 * All persistent state lives in chrome.storage.local; the content script and
 * popup communicate through small runtime messages and storage changes.
 */
(function initCheapVibeOptimizerPopup() {
  'use strict';

  const CVO = globalThis.CVO;
  if (!CVO) return;

  const { STORAGE_KEYS } = CVO;
  const SITE_RE = /^https:\/\/(www\.)?cheapvibecode\.(ru|com)(\/|$)/i;

  let settings = { ...CVO.DEFAULTS };
  let tab = null;
  let page = null;
  let updateState = null;
  let storedSite = null;
  let busy = false;
  let updateRequestInFlight = false;
  let extensionVersion = '0.0.0';

  const $ = (id) => document.getElementById(id);

  const els = {
    version: $('version'),
    langSelect: $('lang-select'),
    optimizeToggle: $('optimize-toggle'),
    swHome: $('sw-home'),
    swSnow: $('sw-snow'),
    swAnimations: $('sw-animations'),
    swHeavy: $('sw-heavy'),
    swPause: $('sw-pause'),
    notice: $('notice'),
    noticeTitle: $('notice-title'),
    noticeText: $('notice-text'),
    noticeCheck: $('notice-check'),
    noticeReport: $('notice-report'),
    updateText: $('update-text'),
    checkUpdates: $('check-updates'),
    downloadUpdate: $('download-update'),
    reportLink: $('report-link'),
  };

  function currentLang() {
    return CVO.resolveLanguage(settings.lang);
  }

  function t(key, vars) {
    return CVO.t(key, currentLang(), vars);
  }

  /* ---------------------------------------------------------------------- *
   * Chrome API wrappers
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
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(values, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  function getActiveTab() {
    return new Promise((resolve) => {
      try {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(tabs && tabs[0] ? tabs[0] : null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function sendToTab(message) {
    return new Promise((resolve) => {
      if (!tab || typeof tab.id !== 'number') {
        resolve(null);
        return;
      }
      try {
        chrome.tabs.sendMessage(tab.id, message, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function sendToBackground(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isSiteUrl(url) {
    return typeof url === 'string' && SITE_RE.test(url);
  }

  /**
   * Call an extension API that may be promise-based (Chrome) or callback-based
   * (Firefox's chrome.* namespace), with a safety timeout so the popup never
   * hangs if a browser ignores the unused callback argument.
   */
  function callApi(method, ...args) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish(resolve, undefined), 1500);
      function finish(fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      }
      const callback = (result) => {
        const error = chrome.runtime.lastError;
        if (error) finish(reject, new Error(error.message || 'runtime error'));
        else finish(resolve, result);
      };
      try {
        const maybePromise = method(...args, callback);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then((value) => finish(resolve, value), (error) => finish(reject, error));
        } else if (maybePromise !== undefined) {
          finish(resolve, maybePromise);
        }
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function openUrl(url) {
    if (!url) return;
    callApi(chrome.tabs.create.bind(chrome.tabs), { url }).catch(() => {
      try {
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch {
        // Nothing else to do.
      }
    });
  }

  /* ---------------------------------------------------------------------- *
   * Content script handshake (also handles tabs opened before install)
   * ---------------------------------------------------------------------- */

  async function ensureContent() {
    if (!tab || typeof tab.id !== 'number' || !isSiteUrl(tab.url)) return null;

    let response = await sendToTab({ type: 'CVO_GET_STATUS' });
    if (response && response.ok) return response;

    try {
      await callApi(chrome.scripting.insertCSS.bind(chrome.scripting), {
        target: { tabId: tab.id },
        files: ['src/content/content.css'],
      });
      await callApi(chrome.scripting.executeScript.bind(chrome.scripting), {
        target: { tabId: tab.id },
        files: ['src/shared/config.js', 'src/content/content.js'],
      });
    } catch {
      return null;
    }

    await sleep(160);
    response = await sendToTab({ type: 'CVO_GET_STATUS' });
    return response && response.ok ? response : null;
  }

  async function refreshPage() {
    if (!tab || !isSiteUrl(tab.url)) {
      page = null;
      render();
      return;
    }
    const response = await ensureContent();
    page = response && response.ok ? response : null;
    if (page && page.updateState) updateState = page.updateState;
    render();
  }

  /* ---------------------------------------------------------------------- *
   * Actions
   * ---------------------------------------------------------------------- */

  async function persistSettings(patch) {
    settings = CVO.normalizeSettings({ ...settings, ...patch });
    await storageSet({ [STORAGE_KEYS.settings]: settings });
  }

  async function pushSettingsToPage() {
    if (!page) return;
    const response = await sendToTab({ type: 'CVO_APPLY_SETTINGS', settings });
    if (response && response.ok) page = response;
  }

  async function toggleOptimization() {
    if (busy) return;
    busy = true;
    await persistSettings({ enabled: !settings.enabled });
    render();

    try {
      if (isSiteUrl(tab && tab.url)) {
        if (!page) page = await ensureContent();
        await pushSettingsToPage();
      }
    } finally {
      busy = false;
      render();
    }
  }

  async function toggleSetting(key) {
    if (busy) return;
    await persistSettings({ [key]: !settings[key] });
    if (page) await pushSettingsToPage();
    render();
  }

  async function changeLanguage() {
    await persistSettings({ lang: els.langSelect.value });
    if (page) await pushSettingsToPage();
    render();
  }

  async function requestUpdateCheck(force) {
    if (updateRequestInFlight) return;
    updateRequestInFlight = true;
    renderUpdate();

    try {
      const response = await sendToBackground({ type: 'CVO_CHECK_UPDATES', force: Boolean(force) });
      if (response && response.ok && response.state) {
        updateState = response.state;
      } else {
        updateState = {
          status: 'error',
          currentVersion: extensionVersion,
          errorCode: 'background',
          checkedAt: Date.now(),
        };
      }
    } finally {
      updateRequestInFlight = false;
      renderUpdate();
    }
  }

  /* ---------------------------------------------------------------------- *
   * Rendering
   * ---------------------------------------------------------------------- */

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function applyStaticTranslations() {
    document.documentElement.lang = currentLang();
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      setText(el, t(el.dataset.i18n));
    });
  }

  function renderToggle() {
    els.optimizeToggle.setAttribute('aria-checked', settings.enabled ? 'true' : 'false');
    els.optimizeToggle.setAttribute('aria-label', t('optimization'));
    els.optimizeToggle.disabled = busy;
  }

  function renderSwitches() {
    els.swHome.setAttribute('aria-checked', settings.addHomeLink ? 'true' : 'false');
    els.swSnow.setAttribute('aria-checked', settings.snow ? 'true' : 'false');
    els.swAnimations.setAttribute('aria-checked', settings.disableAnimations ? 'true' : 'false');
    els.swHeavy.setAttribute('aria-checked', settings.disableHeavyEffects ? 'true' : 'false');
    els.swPause.setAttribute('aria-checked', settings.pauseInBackground ? 'true' : 'false');

    els.swHome.setAttribute('aria-label', t('homeLinkTitle'));
    els.swSnow.setAttribute('aria-label', t('snowTitle'));
    els.swAnimations.setAttribute('aria-label', t('animationsTitle'));
    els.swHeavy.setAttribute('aria-label', t('heavyTitle'));
    els.swPause.setAttribute('aria-label', t('pauseTitle'));
  }

  function buildReportUrl() {
    const status = (page && page.siteStatus) || storedSite || {};
    return CVO.buildIssueUrl({
      version: extensionVersion,
      status: status.status || 'unknown',
      url: status.url || (tab && tab.url) || '',
      buildId: status.buildId || '',
      failedRequired: status.failedRequired || [],
      failedOptional: status.failedOptional || [],
      lang: currentLang(),
    });
  }

  function renderNotice() {
    const siteStatus = page && page.siteStatus ? page.siteStatus : null;
    if (!siteStatus || (!siteStatus.changed && !siteStatus.incompatible)) {
      els.notice.classList.add('hidden');
      return;
    }

    els.notice.classList.remove('hidden');
    els.notice.dataset.kind = siteStatus.incompatible ? 'danger' : 'warn';
    setText(els.noticeTitle, t(siteStatus.incompatible ? 'outdatedTitle' : 'siteChangedTitle'));
    setText(els.noticeText, t(siteStatus.incompatible ? 'outdatedText' : 'siteChangedText'));
  }

  function updateErrorText(state) {
    switch (state && state.errorCode) {
      case 'rate-limit':
        return t('updatesErrorRateLimit');
      case 'timeout':
        return t('updatesErrorTimeout');
      case 'network':
        return t('updatesErrorNetwork');
      case 'http':
        return t('updatesErrorHttp', { status: (state && state.httpStatus) || '?' });
      case 'invalid-tag':
        return t('updatesErrorInvalidTag');
      case 'background':
        return t('updatesErrorBackground');
      default:
        return t('updatesError');
    }
  }

  function renderUpdate() {
    els.checkUpdates.disabled = updateRequestInFlight;
    setText(els.checkUpdates, updateRequestInFlight ? t('checking') : t('check'));
    els.downloadUpdate.classList.add('hidden');
    els.downloadUpdate.href = CVO.RELEASES_URL;

    if (!updateState) {
      setText(els.updateText, t('updatesChecking'));
      return;
    }

    switch (updateState.status) {
      case 'update-available': {
        setText(els.updateText, t('updatesAvailable', { version: updateState.latestVersion }));
        els.downloadUpdate.href = updateState.releaseUrl || CVO.RELEASES_URL;
        els.downloadUpdate.classList.remove('hidden');
        break;
      }
      case 'up-to-date':
        setText(els.updateText, t('updatesUpToDate'));
        break;
      case 'no-releases':
        setText(els.updateText, t('updatesNoReleases'));
        break;
      case 'error':
        setText(els.updateText, updateErrorText(updateState));
        break;
      default:
        setText(els.updateText, t('updatesChecking'));
    }
  }

  function render() {
    applyStaticTranslations();
    renderToggle();
    renderSwitches();
    renderNotice();
    renderUpdate();
    els.langSelect.value = settings.lang;
    els.reportLink.href = buildReportUrl();
  }

  /* ---------------------------------------------------------------------- *
   * Wiring and boot
   * ---------------------------------------------------------------------- */

  function wireEvents() {
    els.optimizeToggle.addEventListener('click', toggleOptimization);
    els.langSelect.addEventListener('change', changeLanguage);

    els.swHome.addEventListener('click', () => toggleSetting('addHomeLink'));
    els.swSnow.addEventListener('click', () => toggleSetting('snow'));
    els.swAnimations.addEventListener('click', () => toggleSetting('disableAnimations'));
    els.swHeavy.addEventListener('click', () => toggleSetting('disableHeavyEffects'));
    els.swPause.addEventListener('click', () => toggleSetting('pauseInBackground'));

    els.noticeCheck.addEventListener('click', () => requestUpdateCheck(true));
    els.noticeReport.addEventListener('click', () => openUrl(buildReportUrl()));
    els.checkUpdates.addEventListener('click', () => requestUpdateCheck(true));

    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let changed = false;
        if (changes[STORAGE_KEYS.settings]) {
          settings = CVO.normalizeSettings(changes[STORAGE_KEYS.settings].newValue);
          changed = true;
        }
        if (changes[STORAGE_KEYS.updateState]) {
          updateState = changes[STORAGE_KEYS.updateState].newValue || null;
          changed = true;
        }
        if (changes[STORAGE_KEYS.siteStatus]) {
          storedSite = changes[STORAGE_KEYS.siteStatus].newValue || null;
          if (tab && isSiteUrl(tab.url)) refreshPage();
          else render();
        }
        if (changed) render();
      });
    } catch {
      // Ignore.
    }
  }

  async function boot() {
    try {
      extensionVersion = chrome.runtime.getManifest().version;
    } catch {
      extensionVersion = '0.0.0';
    }
    els.version.textContent = `v${extensionVersion}`;
    wireEvents();

    const items = await storageGet([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.updateState,
      STORAGE_KEYS.siteStatus,
    ]);

    settings = CVO.normalizeSettings(items[STORAGE_KEYS.settings]);
    updateState = items[STORAGE_KEYS.updateState] || null;
    storedSite = items[STORAGE_KEYS.siteStatus] || null;
    tab = await getActiveTab();

    render();
    await refreshPage();

    const stale =
      !updateState ||
      updateState.currentVersion !== extensionVersion ||
      typeof updateState.checkedAt !== 'number' ||
      Date.now() - updateState.checkedAt > 60 * 60 * 1000;
    if (stale) requestUpdateCheck(false);
  }

  boot();
})();
