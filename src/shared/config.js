/*
 * CheapVibe Optimizer — shared configuration and pure helpers.
 *
 * Loaded as a classic script in the content script, popup and service worker.
 * The file intentionally has no build step and no external dependencies.
 */
(function initCheapVibeOptimizerConfig(root) {
  'use strict';

  const GITHUB_REPO = 'KroJIak/cheapvibe-optimizer';
  const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
  const ISSUES_URL = `https://github.com/${GITHUB_REPO}/issues`;

  const STORAGE_KEYS = Object.freeze({
    settings: 'cvo_settings',
    updateState: 'cvo_update_state',
    siteStatus: 'cvo_site_status',
    dismissed: 'cvo_dismissed',
  });

  /**
   * Defaults are intentionally the "optimized" state: the extension starts
   * working as soon as it is installed. Snow is off by default because the
   * animated snow scene is one of the heaviest parts of the site; the header
   * switch and popup let the user turn it back on and remember the choice.
   */
  const DEFAULTS = Object.freeze({
    enabled: true,
    snow: false,
    disableAnimations: true,
    disableHeavyEffects: true,
    pauseInBackground: true,
  });

  const UPDATE_ALARM = 'cvo-update-check';
  const UPDATE_INTERVAL_MINUTES = 360;
  const UPDATE_REQUEST_TIMEOUT_MS = 10000;

  /**
   * Known-good site profile collected from cheapvibecode.ru pages on 2026-12-24.
   *
   * buildId is the Next.js build id embedded into `self.__next_f` payloads.
   * cssHashes are the hashed CSS chunk names loaded by the pages we inspected.
   *
   * When either changes, the content script re-runs DOM contract checks and
   * warns the user that the extension may be outdated. This is deliberately
   * fail-safe: an unknown site shape never triggers DOM removal or risky DOM
   * rewrites, only a dismissible notice and a report link.
   */
  const SITE_PROFILE = Object.freeze({
    knownBuildId: '9lXnelGN2TCGbgysVqNpa',
    knownCssHashes: Object.freeze([
      'c8d0e6dd01944bee',
      '54ff02210068b2e4',
      '8c1e8a6e775b5f78',
      '6b4b625ee1c0606b',
      'd3aa0bd594d5ab2e',
      'fac9ec0020d5f629',
      'f795941f81a5b0e9',
      '9b94f1473ea75ef4',
      '97cd8b4b04752a1e',
      '3ee4485373c25429',
      'd15bc7fef32ef4b6',
      '34d558d68c965974',
      '5280a53825f58d23',
      '764f615128abcd22',
      '0ef5640df2bcdf8b',
    ]),
    selectors: Object.freeze({
      root: '.lp',
      header: '.hd, .lp-header',
      headerRight: '.hd .hd-right, .lp-header__actions',
      winter: '.winter-scene',
      snow: '.lp-snow',
      motion: '.lp[data-motion]',
      portal: '.pg',
      chat: '.cv',
      models: '.mm',
    }),
  });

  /**
   * Merge stored settings with defaults, ignoring unknown keys and bad types.
   * @param {unknown} raw
   * @returns {{enabled:boolean,snow:boolean,disableAnimations:boolean,disableHeavyEffects:boolean,pauseInBackground:boolean}}
   */
  function normalizeSettings(raw) {
    const result = { ...DEFAULTS };
    if (!raw || typeof raw !== 'object') return result;
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof raw[key] === 'boolean') result[key] = raw[key];
    }
    return result;
  }

  /**
   * Parse a semantic version (with optional leading `v` and prerelease tag).
   * @param {unknown} input
   * @returns {{parts:number[], prerelease:string|null}|null}
   */
  function parseVersion(input) {
    if (typeof input !== 'string') return null;
    const value = input.trim().replace(/^v/i, '');
    const match = value.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    if (!match) return null;
    return {
      parts: [Number(match[1]), Number(match[2]), Number(match[3])],
      prerelease: match[4] || null,
    };
  }

  /**
   * Compare two semantic versions.
   * @param {unknown} a
   * @param {unknown} b
   * @returns {-1|0|1|null} null when either value is not a valid version
   */
  function compareSemver(a, b) {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (!left || !right) return null;

    for (let i = 0; i < 3; i += 1) {
      if (left.parts[i] !== right.parts[i]) return left.parts[i] > right.parts[i] ? 1 : -1;
    }

    if (left.prerelease === right.prerelease) return 0;
    if (!left.prerelease) return 1;
    if (!right.prerelease) return -1;

    const leftIds = left.prerelease.split('.');
    const rightIds = right.prerelease.split('.');
    const length = Math.max(leftIds.length, rightIds.length);

    for (let i = 0; i < length; i += 1) {
      const leftId = leftIds[i];
      const rightId = rightIds[i];
      if (leftId === undefined) return -1;
      if (rightId === undefined) return 1;
      if (leftId === rightId) continue;

      const leftNumeric = /^\d+$/.test(leftId);
      const rightNumeric = /^\d+$/.test(rightId);
      if (leftNumeric && rightNumeric) return Number(leftId) > Number(rightId) ? 1 : -1;
      if (leftNumeric) return -1;
      if (rightNumeric) return 1;
      return leftId > rightId ? 1 : -1;
    }
    return 0;
  }

  /**
   * @param {unknown} latest
   * @param {unknown} current
   * @returns {boolean}
   */
  function isNewerVersion(latest, current) {
    return compareSemver(latest, current) === 1;
  }

  /**
   * Classify the current page against the known site profile.
   *
   * @param {object} input
   * @param {string|null} [input.buildId]
   * @param {string[]} [input.cssHashes]
   * @param {Array<{id:string, ok:boolean, required:boolean}>} [input.checks]
   * @returns {{
   *   status: 'unknown'|'compatible'|'incompatible'|'site-updated-compatible'|'site-updated-incompatible',
   *   changed: boolean,
   *   incompatible: boolean,
   *   failedRequired: string[],
   *   failedOptional: string[],
   *   buildId: string|null,
   *   buildChanged: boolean,
   *   unknownCss: string[],
   * }}
   */
  function classifySite({ buildId, cssHashes, checks } = {}) {
    const normalizedBuild = typeof buildId === 'string' && buildId.trim() ? buildId.trim() : null;
    const hashes = Array.isArray(cssHashes)
      ? cssHashes.filter((hash) => typeof hash === 'string' && hash.length > 0)
      : [];
    const list = Array.isArray(checks) ? checks : [];

    const failedRequired = list
      .filter((check) => check && check.required && !check.ok)
      .map((check) => check.id);
    const failedOptional = list
      .filter((check) => check && !check.required && !check.ok)
      .map((check) => check.id);

    const hasIdentity = Boolean(normalizedBuild) || hashes.length > 0;
    if (!hasIdentity) {
      return {
        status: 'unknown',
        changed: false,
        incompatible: false,
        failedRequired: [],
        failedOptional,
        buildId: null,
        buildChanged: false,
        unknownCss: [],
      };
    }

    const knownCss = new Set(SITE_PROFILE.knownCssHashes);
    const unknownCss = hashes.filter((hash) => !knownCss.has(hash));
    const buildChanged = Boolean(normalizedBuild && normalizedBuild !== SITE_PROFILE.knownBuildId);
    const changed = buildChanged || unknownCss.length > 0;
    const incompatible = failedRequired.length > 0;

    let status;
    if (changed) {
      status = incompatible ? 'site-updated-incompatible' : 'site-updated-compatible';
    } else {
      status = incompatible ? 'incompatible' : 'compatible';
    }

    return {
      status,
      changed,
      incompatible,
      failedRequired,
      failedOptional,
      buildId: normalizedBuild,
      buildChanged,
      unknownCss,
    };
  }

  /**
   * Human-readable status labels used by popup and banner.
   */
  const SITE_STATUS_LABELS = Object.freeze({
    unknown: 'Версия сайта не определена',
    compatible: 'Сайт совместим с расширением',
    incompatible: 'Похоже, расширение устарело',
    'site-updated-compatible': 'Сайт обновился — расширение пока совместимо',
    'site-updated-incompatible': 'Сайт обновился — расширение может быть неактуальным',
  });

  /**
   * Build a prefilled GitHub issue URL for reporting a site update or a bug.
   * @param {object} input
   * @returns {string}
   */
  function buildIssueUrl(input = {}) {
    const {
      repo = GITHUB_REPO,
      version = 'unknown',
      status = 'unknown',
      url = '',
      buildId = '',
      failedRequired = [],
      failedOptional = [],
      details = '',
    } = input;

    const title = 'CheapVibe Optimizer: сайт cheapvibecode.ru обновился';
    const lines = [
      '### Что случилось',
      'Сайт cheapvibecode.ru изменился, и расширению может понадобиться обновление.',
      '',
      '### Диагностика',
      `- Версия расширения: \`${version}\``,
      `- Статус проверки: \`${status}\``,
      `- Build ID сайта: \`${buildId || 'не определён'}\``,
      `- Страница: \`${url || 'не указана'}\``,
      `- Не прошли обязательные проверки: ${failedRequired.length ? failedRequired.map((id) => `\`${id}\``).join(', ') : 'нет'}`,
      `- Не прошли необязательные проверки: ${failedOptional.length ? failedOptional.map((id) => `\`${id}\``).join(', ') : 'нет'}`,
      `- Дата проверки: \`${new Date().toISOString()}\``,
    ];

    if (details) {
      lines.push('', '### Дополнительно', String(details).slice(0, 2000));
    }

    const body = lines.join('\n');
    return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  const api = {
    GITHUB_REPO,
    RELEASES_URL,
    ISSUES_URL,
    STORAGE_KEYS,
    DEFAULTS,
    UPDATE_ALARM,
    UPDATE_INTERVAL_MINUTES,
    UPDATE_REQUEST_TIMEOUT_MS,
    SITE_PROFILE,
    SITE_STATUS_LABELS,
    normalizeSettings,
    parseVersion,
    compareSemver,
    isNewerVersion,
    classifySite,
    buildIssueUrl,
  };

  Object.defineProperty(root, 'CVO', {
    value: Object.freeze(api),
    configurable: true,
    writable: false,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
