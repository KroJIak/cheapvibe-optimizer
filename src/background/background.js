/*
 * CheapVibe Optimizer — MV3 background (Chrome service worker / Firefox event page).
 *
 * The only network request this extension makes is a read-only GET to the
 * public GitHub Releases API for KroJIak/cheapvibe-optimizer. No analytics,
 * no remote code, no user data.
 *
 * Chrome loads only `service_worker` and imports config.js here. Firefox loads
 * `background.scripts` (config.js first), so importScripts is not needed there.
 */
if (typeof globalThis.CVO === 'undefined' && typeof importScripts === 'function') {
  importScripts('../shared/config.js');
}

(function initCheapVibeOptimizerBackground() {
  'use strict';

  const CVO = globalThis.CVO;
  if (!CVO) return;

  const { STORAGE_KEYS, UPDATE_ALARM, UPDATE_INTERVAL_MINUTES, UPDATE_REQUEST_TIMEOUT_MS } = CVO;

  let checkInFlight = null;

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

  function getExtensionVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return '0.0.0';
    }
  }

  function safeActionCall(method, ...args) {
    if (typeof method !== 'function') return;
    try {
      // Callback style works in Chrome and Firefox's chrome.* namespace.
      // If an implementation is promise-only, attach a catch to that promise.
      const result = method(...args, () => {
        void chrome.runtime.lastError;
      });
      if (result && typeof result.then === 'function') result.catch(() => {});
    } catch {
      // Badge API can be unavailable during browser shutdown; harmless.
    }
  }

  function getBaseTitle() {
    try {
      if (chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
        const localized = chrome.i18n.getMessage('actionTitle');
        if (localized) return localized;
      }
    } catch {
      // Ignore unavailable i18n API.
    }
    return 'CheapVibe Optimizer';
  }

  function updateActionState(state) {
    const hasUpdate = Boolean(state && state.status === 'update-available');
    if (hasUpdate) {
      safeActionCall(chrome.action.setBadgeBackgroundColor.bind(chrome.action), { color: '#40FFBC' });
      safeActionCall(chrome.action.setBadgeTextColor && chrome.action.setBadgeTextColor.bind(chrome.action), {
        color: '#0E0E12',
      });
      safeActionCall(chrome.action.setBadgeText.bind(chrome.action), { text: 'NEW' });
    } else {
      safeActionCall(chrome.action.setBadgeText.bind(chrome.action), { text: '' });
    }
    safeActionCall(chrome.action.setTitle.bind(chrome.action), { title: getBaseTitle() });
  }

  async function fetchLatestRelease() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPDATE_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`https://api.github.com/repos/${CVO.GITHUB_REPO}/releases/latest`, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (response.status === 404) return { kind: 'no-releases' };
      if (!response.ok) {
        if (response.status === 403 || response.status === 429) {
          return { kind: 'error', errorCode: 'rate-limit', httpStatus: response.status };
        }
        return { kind: 'error', errorCode: 'http', httpStatus: response.status };
      }

      const release = await response.json();
      return { kind: 'release', release };
    } catch (error) {
      const errorCode = error && error.name === 'AbortError' ? 'timeout' : 'network';
      return { kind: 'error', errorCode };
    } finally {
      clearTimeout(timer);
    }
  }

  function normalizeReleaseState(result, currentVersion, checkedAt) {
    if (result.kind === 'no-releases') {
      return { status: 'no-releases', currentVersion, checkedAt };
    }
    if (result.kind === 'error') {
      return {
        status: 'error',
        currentVersion,
        checkedAt,
        errorCode: result.errorCode || 'network',
        httpStatus: result.httpStatus || null,
      };
    }

    const release = result.release || {};
    const rawTag = String(release.tag_name || release.name || '').trim();
    const latestVersion = rawTag.replace(/^v/i, '');
    const releaseUrl = release.html_url || CVO.RELEASES_URL;

    if (!CVO.parseVersion(latestVersion)) {
      return {
        status: 'error',
        currentVersion,
        checkedAt,
        errorCode: 'invalid-tag',
      };
    }

    if (CVO.isNewerVersion(latestVersion, currentVersion)) {
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const zipAsset = assets.find(
        (asset) => asset && typeof asset.browser_download_url === 'string' && /\.zip($|\?)/i.test(asset.name || asset.browser_download_url),
      );
      return {
        status: 'update-available',
        currentVersion,
        latestVersion,
        releaseUrl,
        zipUrl: zipAsset ? zipAsset.browser_download_url : null,
        releaseName: typeof release.name === 'string' ? release.name : rawTag,
        publishedAt: release.published_at || null,
        notes: typeof release.body === 'string' ? release.body.slice(0, 4000) : '',
        checkedAt,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion,
      releaseUrl,
      checkedAt,
    };
  }

  async function checkForUpdates({ force = false } = {}) {
    if (checkInFlight) return checkInFlight;

    checkInFlight = (async () => {
      const currentVersion = getExtensionVersion();
      const now = Date.now();
      const items = await storageGet([STORAGE_KEYS.updateState]);
      const cached = items[STORAGE_KEYS.updateState] || null;

      if (
        !force &&
        cached &&
        cached.currentVersion === currentVersion &&
        typeof cached.checkedAt === 'number' &&
        now - cached.checkedAt < 60_000
      ) {
        return cached;
      }

      const result = await fetchLatestRelease();
      const state = normalizeReleaseState(result, currentVersion, Date.now());
      await storageSet({ [STORAGE_KEYS.updateState]: state });
      updateActionState(state);
      return state;
    })();

    try {
      return await checkInFlight;
    } finally {
      checkInFlight = null;
    }
  }

  function ensureAlarm() {
    try {
      chrome.alarms.get(UPDATE_ALARM, (alarm) => {
        if (chrome.runtime.lastError) return;
        if (!alarm) {
          chrome.alarms.create(UPDATE_ALARM, {
            delayInMinutes: 1,
            periodInMinutes: UPDATE_INTERVAL_MINUTES,
          });
        }
      });
    } catch {
      // Ignore.
    }
  }

  chrome.runtime.onInstalled.addListener(() => {
    ensureAlarm();
    storageGet([STORAGE_KEYS.settings]).then((items) => {
      if (!items[STORAGE_KEYS.settings]) {
        storageSet({ [STORAGE_KEYS.settings]: { ...CVO.DEFAULTS } });
      }
    });
    checkForUpdates({ force: true });
  });

  chrome.runtime.onStartup.addListener(() => {
    ensureAlarm();
    checkForUpdates({ force: true });
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === UPDATE_ALARM) checkForUpdates({ force: true });
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'CVO_CHECK_UPDATES') {
      checkForUpdates({ force: Boolean(message.force) })
        .then((state) => sendResponse({ ok: true, state }))
        .catch((error) => sendResponse({ ok: false, error: String(error && error.message ? error.message : error) }));
      return true;
    }

    if (message.type === 'CVO_GET_UPDATE_STATE') {
      storageGet([STORAGE_KEYS.updateState])
        .then((items) => sendResponse({ ok: true, state: items[STORAGE_KEYS.updateState] || null }))
        .catch(() => sendResponse({ ok: true, state: null }));
      return true;
    }

    if (message.type === 'CVO_OPEN_URL') {
      const url = typeof message.url === 'string' ? message.url : '';
      if (/^https:\/\/(github\.com|cheapvibecode\.(ru|com))\//i.test(url)) {
        try {
          chrome.tabs.create({ url }, () => {
            void chrome.runtime.lastError;
          });
        } catch {
          // Ignore.
        }
      }
      return false;
    }

    return false;
  });

  // Restore badge state when the service worker wakes up.
  storageGet([STORAGE_KEYS.updateState]).then((items) => {
    updateActionState(items[STORAGE_KEYS.updateState] || null);
  });
})();
