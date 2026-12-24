/*
 * CheapVibe Optimizer — shared configuration, localization and pure helpers.
 *
 * Loaded as a classic script in the content script, popup and service worker.
 * The file intentionally has no build step and no external dependencies.
 */
(function initCheapVibeOptimizerConfig(root) {
  'use strict';

  const GITHUB_REPO = 'KroJIak/cheapvibe-optimizer';
  const GITHUB_AUTHOR = 'https://github.com/KroJIak';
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
   *
   * `lang` is "auto" (browser UI language), "ru" or "en".
   */
  const DEFAULTS = Object.freeze({
    enabled: true,
    snow: false,
    disableAnimations: true,
    disableHeavyEffects: true,
    pauseInBackground: true,
    addHomeLink: true,
    lang: 'auto',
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

  /* ---------------------------------------------------------------------- *
   * Localization (ru / en)
   * ---------------------------------------------------------------------- */

  const I18N = Object.freeze({
    ru: Object.freeze({
      appTagline: 'Лёгкий и быстрый cheapvibecode.ru',
      language: 'Язык',
      langAuto: 'Авто',
      optimization: 'Оптимизация',
      extraSettings: 'Дополнительные настройки',
      snowTitle: 'Снег и гирлянды',
      snowDesc: 'Показывать зимние эффекты на сайте',
      animationsTitle: 'Декоративные анимации',
      animationsDesc: 'Отключить постоянные движения и переходы',
      heavyTitle: 'Тяжёлые эффекты',
      heavyDesc: 'Убрать blur, backdrop-filter и свечение',
      pauseTitle: 'Пауза в фоне',
      pauseDesc: 'Останавливать анимации в неактивной вкладке',
      homeLinkTitle: 'Кнопка «Главная»',
      homeLinkDesc: 'Добавить пункт «Главная» в шапку сайта',
      updatesTitle: 'Обновления',
      updatesChecking: 'Проверяем обновления…',
      updatesUpToDate: 'Установлена последняя версия.',
      updatesAvailable: 'Доступна версия v{version}.',
      updatesNoReleases: 'Релизов пока нет.',
      updatesError: 'Не удалось проверить обновления.',
      updatesErrorRateLimit: 'Превышен лимит GitHub API. Попробуйте позже.',
      updatesErrorTimeout: 'Превышено время ожидания.',
      updatesErrorNetwork: 'Нет связи с GitHub.',
      updatesErrorHttp: 'Ошибка GitHub (HTTP {status}).',
      updatesErrorInvalidTag: 'Некорректный релиз на GitHub.',
      updatesErrorBackground: 'Фоновый процесс недоступен.',
      check: 'Проверить',
      checking: 'Проверяем…',
      download: 'Скачать',
      reportIssue: 'Сообщить о проблеме',
      noTelemetry: 'Без телеметрии',
      siteChangedTitle: 'Сайт обновился',
      siteChangedText: 'Расширение пока совместимо, но лучше проверить обновление.',
      outdatedTitle: 'Расширение может быть неактуальным',
      outdatedText: 'Сайт обновился — часть оптимизаций может работать некорректно.',
      checkUpdate: 'Проверить обновление',
      reportAuthor: 'Сообщить автору',
      bannerOutdatedText:
        'Сайт cheapvibecode.ru изменился, и часть оптимизаций может работать некорректно. ' +
        'Проверьте обновление расширения или сообщите автору.',
      bannerChangedText:
        'Расширение пока совместимо с новой версией сайта, но лучше проверить, нет ли обновления.',
      bannerUpdateText: 'Скачайте релиз на GitHub и обновите расширение.',
      bannerUpdateTitle: 'Доступна новая версия {version}',
      closeNotice: 'Закрыть уведомление',
      snowOnTitle: 'Снег включён — нажмите, чтобы выключить',
      snowOffTitle: 'Снег выключен — нажмите, чтобы включить',
      snowOnLabel: 'Снег включён',
      snowOffLabel: 'Снег выключен',
      issueTitle: 'CheapVibe Optimizer: сайт cheapvibecode.ru обновился',
      issueWhatHappened: '### Что случилось',
      issueWhatHappenedText: 'Сайт cheapvibecode.ru изменился, и расширению может понадобиться обновление.',
      issueDiagnostics: '### Диагностика',
      issueVersion: 'Версия расширения',
      issueStatus: 'Статус проверки',
      issueBuildId: 'Build ID сайта',
      issuePage: 'Страница',
      issueFailedRequired: 'Не прошли обязательные проверки',
      issueFailedOptional: 'Не прошли необязательные проверки',
      issueCheckedAt: 'Дата проверки',
      issueDetails: '### Дополнительно',
      issueNotDefined: 'не определён',
      issueNotSpecified: 'не указана',
      issueNone: 'нет',
    }),
    en: Object.freeze({
      appTagline: 'Light and fast cheapvibecode.ru',
      language: 'Language',
      langAuto: 'Auto',
      optimization: 'Optimization',
      extraSettings: 'Additional settings',
      snowTitle: 'Snow and garlands',
      snowDesc: 'Show winter effects on the site',
      animationsTitle: 'Decorative animations',
      animationsDesc: 'Stop constant motion and transitions',
      heavyTitle: 'Heavy effects',
      heavyDesc: 'Remove blur, backdrop-filter and glows',
      pauseTitle: 'Pause in background',
      pauseDesc: 'Pause animations in inactive tabs',
      homeLinkTitle: 'Home button',
      homeLinkDesc: 'Add a Home link to the site header',
      updatesTitle: 'Updates',
      updatesChecking: 'Checking for updates…',
      updatesUpToDate: 'You have the latest version.',
      updatesAvailable: 'Version v{version} is available.',
      updatesNoReleases: 'No releases yet.',
      updatesError: 'Could not check for updates.',
      updatesErrorRateLimit: 'GitHub API rate limit reached. Try again later.',
      updatesErrorTimeout: 'Request timed out.',
      updatesErrorNetwork: 'Could not reach GitHub.',
      updatesErrorHttp: 'GitHub error (HTTP {status}).',
      updatesErrorInvalidTag: 'Invalid release tag on GitHub.',
      updatesErrorBackground: 'Background process is unavailable.',
      check: 'Check',
      checking: 'Checking…',
      download: 'Download',
      reportIssue: 'Report an issue',
      noTelemetry: 'No telemetry',
      siteChangedTitle: 'The site has changed',
      siteChangedText: 'The extension still works, but check for an update.',
      outdatedTitle: 'The extension may be outdated',
      outdatedText: 'The site has changed — some optimizations may not work correctly.',
      checkUpdate: 'Check for updates',
      reportAuthor: 'Report to the author',
      bannerOutdatedText:
        'cheapvibecode.ru has changed and some optimizations may not work correctly. ' +
        'Check for an update or report it to the author.',
      bannerChangedText:
        'The extension still works with the new site version, but it is worth checking for an update.',
      bannerUpdateText: 'Download the release on GitHub and update the extension.',
      bannerUpdateTitle: 'Version {version} is available',
      closeNotice: 'Close notification',
      snowOnTitle: 'Snow is on — click to turn off',
      snowOffTitle: 'Snow is off — click to turn on',
      snowOnLabel: 'Snow on',
      snowOffLabel: 'Snow off',
      issueTitle: 'CheapVibe Optimizer: cheapvibecode.ru has changed',
      issueWhatHappened: '### What happened',
      issueWhatHappenedText: 'cheapvibecode.ru has changed and the extension may need an update.',
      issueDiagnostics: '### Diagnostics',
      issueVersion: 'Extension version',
      issueStatus: 'Check status',
      issueBuildId: 'Site build ID',
      issuePage: 'Page',
      issueFailedRequired: 'Failed required checks',
      issueFailedOptional: 'Failed optional checks',
      issueCheckedAt: 'Checked at',
      issueDetails: '### Additional details',
      issueNotDefined: 'not detected',
      issueNotSpecified: 'not specified',
      issueNone: 'none',
    }),
  });

  /**
   * Resolve the UI language from a user preference ("auto", "ru", "en") and
   * the browser UI language. Auto follows the browser; Russian browsers get
   * Russian, everything else gets English.
   * @param {unknown} pref
   * @param {string} [browserLanguage]
   * @returns {'ru'|'en'}
   */
  function resolveLanguage(pref, browserLanguage) {
    if (pref === 'ru' || pref === 'en') return pref;

    let raw = typeof browserLanguage === 'string' ? browserLanguage : '';
    if (!raw) {
      try {
        if (
          typeof chrome !== 'undefined' &&
          chrome.i18n &&
          typeof chrome.i18n.getUILanguage === 'function'
        ) {
          raw = chrome.i18n.getUILanguage() || '';
        }
      } catch {
        // Ignore unavailable i18n API.
      }
    }
    if (!raw && typeof navigator !== 'undefined') {
      raw = navigator.language || (Array.isArray(navigator.languages) ? navigator.languages[0] : '') || '';
    }
    return String(raw).toLowerCase().startsWith('ru') ? 'ru' : 'en';
  }

  /**
   * Translate a message key. Missing keys fall back to English, then the key.
   * @param {string} key
   * @param {'ru'|'en'} [lang]
   * @param {Record<string, string|number>} [vars]
   * @returns {string}
   */
  function t(key, lang, vars) {
    const dictionary = lang === 'ru' ? I18N.ru : I18N.en;
    let value = Object.prototype.hasOwnProperty.call(dictionary, key)
      ? dictionary[key]
      : Object.prototype.hasOwnProperty.call(I18N.en, key)
        ? I18N.en[key]
        : key;

    if (vars && typeof vars === 'object') {
      for (const [name, replacement] of Object.entries(vars)) {
        value = value.replace(new RegExp(`\\{${name}\\}`, 'g'), String(replacement));
      }
    }
    return value;
  }

  /* ---------------------------------------------------------------------- *
   * Settings and versions
   * ---------------------------------------------------------------------- */

  /**
   * Merge stored settings with defaults, ignoring unknown keys and bad types.
   * @param {unknown} raw
   * @returns {{enabled:boolean,snow:boolean,disableAnimations:boolean,disableHeavyEffects:boolean,pauseInBackground:boolean,lang:'auto'|'ru'|'en'}}
   */
  function normalizeSettings(raw) {
    const result = { ...DEFAULTS };
    if (!raw || typeof raw !== 'object') return result;
    for (const key of Object.keys(DEFAULTS)) {
      if (key === 'lang') {
        if (raw.lang === 'auto' || raw.lang === 'ru' || raw.lang === 'en') result.lang = raw.lang;
      } else if (typeof raw[key] === 'boolean') {
        result[key] = raw[key];
      }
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

  /* ---------------------------------------------------------------------- *
   * Site compatibility
   * ---------------------------------------------------------------------- */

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
      lang = 'ru',
    } = input;
    const l = lang === 'en' ? 'en' : 'ru';

    const title = t('issueTitle', l);
    const failedRequiredText = failedRequired.length
      ? failedRequired.map((id) => `\`${id}\``).join(', ')
      : t('issueNone', l);
    const failedOptionalText = failedOptional.length
      ? failedOptional.map((id) => `\`${id}\``).join(', ')
      : t('issueNone', l);

    const lines = [
      t('issueWhatHappened', l),
      t('issueWhatHappenedText', l),
      '',
      t('issueDiagnostics', l),
      `- ${t('issueVersion', l)}: \`${version}\``,
      `- ${t('issueStatus', l)}: \`${status}\``,
      `- ${t('issueBuildId', l)}: \`${buildId || t('issueNotDefined', l)}\``,
      `- ${t('issuePage', l)}: \`${url || t('issueNotSpecified', l)}\``,
      `- ${t('issueFailedRequired', l)}: ${failedRequiredText}`,
      `- ${t('issueFailedOptional', l)}: ${failedOptionalText}`,
      `- ${t('issueCheckedAt', l)}: \`${new Date().toISOString()}\``,
    ];

    if (details) {
      lines.push('', t('issueDetails', l), String(details).slice(0, 2000));
    }

    const body = lines.join('\n');
    return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  const api = {
    GITHUB_REPO,
    GITHUB_AUTHOR,
    RELEASES_URL,
    ISSUES_URL,
    STORAGE_KEYS,
    DEFAULTS,
    UPDATE_ALARM,
    UPDATE_INTERVAL_MINUTES,
    UPDATE_REQUEST_TIMEOUT_MS,
    SITE_PROFILE,
    I18N,
    resolveLanguage,
    t,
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
