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
  const SITE_RE = /^https:\/\/(www\.)?cheapvibecode\.ru(\/|$)/i;

  let settings = { ...CVO.DEFAULTS };
  let tab = null;
  let page = null;
  let updateState = null;
  let storedSite = null;
  let busy = false;
  let updateRequestInFlight = false;
  let actionHint = '';
  let extensionVersion = '0.0.0';

  const $ = (id) => document.getElementById(id);

  const els = {
    version: $('version'),
    statusCard: $('status-card'),
    statusTitle: $('status-title'),
    statusSubtitle: $('status-subtitle'),
    siteMeta: $('site-meta'),
    disableBtn: $('disable-btn'),
    optimizeBtn: $('optimize-btn'),
    optimizeLabel: $('optimize-label'),
    optimizeArrow: document.querySelector('.optimize-btn__arrow'),
    optimizeHint: $('optimize-hint'),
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

  async function applySettingsToPage(patch) {
    actionHint = '';
    await persistSettings(patch);
    if (page) {
      const response = await sendToTab({ type: 'CVO_APPLY_SETTINGS', settings });
      if (response && response.ok) page = response;
    }
    render();
  }

  async function toggleSetting(key) {
    if (busy) return;
    await applySettingsToPage({ [key]: !settings[key] });
  }

  async function runOptimize() {
    if (busy) return;
    busy = true;
    actionHint = '';
    render();

    try {
      if (!page) page = await ensureContent();
      if (!page) {
        actionHint = 'Не удалось подключиться к странице. Обновите вкладку cheapvibecode.ru и попробуйте снова.';
        return;
      }

      settings = CVO.normalizeSettings({ ...settings, enabled: true });
      await storageSet({ [STORAGE_KEYS.settings]: settings });

      let response = await sendToTab({ type: 'CVO_RUN_OPTIMIZE', settings });
      if (!response || !response.ok) {
        page = await ensureContent();
        response = page ? await sendToTab({ type: 'CVO_RUN_OPTIMIZE', settings }) : null;
      }

      if (response && response.ok) {
        page = response;
        actionHint = 'Готово: оптимизация применена.';
      } else {
        actionHint = 'Не удалось применить настройки. Обновите вкладку и попробуйте снова.';
      }
    } finally {
      busy = false;
      render();
    }
  }

  async function disableOptimization() {
    if (busy) return;
    await applySettingsToPage({ enabled: false });
    actionHint = 'Оптимизация выключена — анимации и эффекты как на сайте.';
    render();
  }

  async function requestUpdateCheck(force) {
    if (updateRequestInFlight) return;
    updateRequestInFlight = true;
    if (force) actionHint = '';
    renderUpdate();

    try {
      const response = await sendToBackground({ type: 'CVO_CHECK_UPDATES', force: Boolean(force) });
      if (response && response.ok && response.state) {
        updateState = response.state;
      } else if (force) {
        updateState = {
          status: 'error',
          currentVersion: extensionVersion,
          error: response && response.error ? response.error : 'фоновый процесс недоступен',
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

  function renderSwitches() {
    els.swSnow.setAttribute('aria-checked', settings.snow ? 'true' : 'false');
    els.swAnimations.setAttribute('aria-checked', settings.disableAnimations ? 'true' : 'false');
    els.swHeavy.setAttribute('aria-checked', settings.disableHeavyEffects ? 'true' : 'false');
    els.swPause.setAttribute('aria-checked', settings.pauseInBackground ? 'true' : 'false');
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
    });
  }

  function renderStatus() {
    const onSite = Boolean(tab && isSiteUrl(tab.url));
    const active = Boolean(page && settings.enabled);
    const siteStatus = page && page.siteStatus ? page.siteStatus : null;
    const changed = Boolean(siteStatus && siteStatus.changed);
    const incompatible = Boolean(siteStatus && siteStatus.incompatible);

    els.statusCard.dataset.state = 'loading';
    els.disableBtn.classList.add('hidden');
    els.optimizeBtn.disabled = true;
    els.optimizeBtn.dataset.active = 'false';
    els.optimizeLabel.textContent = 'Оптимизировать';
    if (els.optimizeArrow) els.optimizeArrow.textContent = '→';

    if (!onSite) {
      els.statusCard.dataset.state = 'idle';
      setText(els.statusTitle, 'Откройте cheapvibecode.ru');
      setText(els.statusSubtitle, 'Расширение работает только на этом сайте');
      setText(els.siteMeta, 'Настройки сохранятся и применятся при открытии сайта');
      setText(els.optimizeHint, 'Откройте cheapvibecode.ru, чтобы запустить оптимизацию.');
      return;
    }

    if (!page) {
      els.statusCard.dataset.state = 'warn';
      setText(els.statusTitle, 'Не удалось подключиться к странице');
      setText(els.statusSubtitle, 'Обновите вкладку cheapvibecode.ru и попробуйте снова');
      setText(els.siteMeta, tab.url || 'cheapvibecode.ru');
      els.optimizeBtn.disabled = false;
      setText(els.optimizeHint, 'Нажмите «Оптимизировать», чтобы попробовать снова.');
      return;
    }

    els.optimizeBtn.disabled = busy;
    els.optimizeBtn.dataset.active = active ? 'true' : 'false';
    els.optimizeLabel.textContent = active ? 'Оптимизация активна' : 'Оптимизировать';
    if (els.optimizeArrow) els.optimizeArrow.textContent = active ? '✓' : '→';

    if (incompatible) {
      els.statusCard.dataset.state = 'danger';
      setText(els.statusTitle, 'Расширение может быть неактуальным');
      setText(els.statusSubtitle, 'Сайт изменился — проверьте обновление');
    } else if (active) {
      els.statusCard.dataset.state = changed ? 'warn' : 'active';
      setText(els.statusTitle, 'Оптимизация активна');
      setText(
        els.statusSubtitle,
        changed ? 'Сайт обновился — расширение пока совместимо' : 'Анимации и тяжёлые эффекты отключены',
      );
    } else {
      els.statusCard.dataset.state = 'idle';
      setText(els.statusTitle, 'Оптимизация выключена');
      setText(els.statusSubtitle, 'Анимации и эффекты работают как на сайте');
    }

    const buildShort = siteStatus && siteStatus.buildId ? `сборка ${siteStatus.buildId.slice(0, 10)}…` : 'сборка не определена';
    const snowLabel = settings.snow ? 'снег включён' : 'снег выключен';
    const failed = siteStatus && siteStatus.failedRequired && siteStatus.failedRequired.length
      ? ` · не прошли: ${siteStatus.failedRequired.join(', ')}`
      : '';
    setText(els.siteMeta, `cheapvibecode.ru · ${buildShort} · ${snowLabel}${failed}`);

    if (settings.enabled) {
      els.disableBtn.classList.remove('hidden');
      els.disableBtn.disabled = busy;
    }

    if (actionHint) {
      setText(els.optimizeHint, actionHint);
    } else if (busy) {
      setText(els.optimizeHint, 'Применяем настройки…');
    } else if (active) {
      setText(
        els.optimizeHint,
        `Оптимизация работает: анимации ${settings.disableAnimations ? 'выключены' : 'включены'}, ` +
          `blur ${settings.disableHeavyEffects ? 'убран' : 'оставлен'}.`,
      );
    } else {
      setText(els.optimizeHint, 'Включит лёгкий режим без лишних анимаций, blur и фоновой нагрузки.');
    }
  }

  function renderNotice() {
    const siteStatus = page && page.siteStatus ? page.siteStatus : null;
    if (!siteStatus || (!siteStatus.changed && !siteStatus.incompatible)) {
      els.notice.classList.add('hidden');
      return;
    }

    els.notice.classList.remove('hidden');
    els.notice.dataset.kind = siteStatus.incompatible ? 'danger' : 'warn';

    if (siteStatus.incompatible) {
      setText(els.noticeTitle, 'Расширение может быть неактуальным');
      setText(
        els.noticeText,
        'Сборка сайта изменилась, и часть оптимизаций может работать некорректно. Проверьте обновление расширения или сообщите автору.',
      );
    } else {
      setText(els.noticeTitle, 'Сайт обновился');
      setText(
        els.noticeText,
        'Расширение пока совместимо с новой сборкой сайта, но лучше проверить, нет ли новой версии расширения.',
      );
    }
  }

  function renderUpdate() {
    els.checkUpdates.disabled = updateRequestInFlight;
    els.checkUpdates.textContent = updateRequestInFlight ? 'Проверяем…' : 'Проверить';
    els.downloadUpdate.classList.add('hidden');
    els.downloadUpdate.href = CVO.RELEASES_URL;

    if (!updateState) {
      setText(els.updateText, updateRequestInFlight ? 'Проверяем GitHub Releases…' : 'Проверка обновлений ещё не выполнялась.');
      return;
    }

    switch (updateState.status) {
      case 'update-available': {
        setText(
          els.updateText,
          `Доступна версия v${updateState.latestVersion} (у вас v${updateState.currentVersion || extensionVersion}).`,
        );
        els.downloadUpdate.href = updateState.releaseUrl || CVO.RELEASES_URL;
        els.downloadUpdate.classList.remove('hidden');
        break;
      }
      case 'up-to-date':
        setText(els.updateText, `Установлена последняя версия (v${updateState.currentVersion || extensionVersion}).`);
        break;
      case 'no-releases':
        setText(els.updateText, 'Релизов пока нет — установлена версия из репозитория.');
        break;
      case 'error':
        setText(els.updateText, `Не удалось проверить обновления: ${updateState.error || 'неизвестная ошибка'}.`);
        break;
      default:
        setText(els.updateText, 'Проверяем GitHub Releases…');
    }
  }

  function render() {
    renderSwitches();
    renderStatus();
    renderNotice();
    renderUpdate();
    els.reportLink.href = buildReportUrl();
  }

  /* ---------------------------------------------------------------------- *
   * Wiring and boot
   * ---------------------------------------------------------------------- */

  function wireEvents() {
    els.optimizeBtn.addEventListener('click', runOptimize);
    els.disableBtn.addEventListener('click', disableOptimization);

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
