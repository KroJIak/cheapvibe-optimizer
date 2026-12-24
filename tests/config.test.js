'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const CVO = require('../src/shared/config.js');

test('defaults enable optimization and hide snow', () => {
  const settings = CVO.normalizeSettings(undefined);
  assert.deepEqual(settings, CVO.DEFAULTS);
  assert.equal(settings.enabled, true);
  assert.equal(settings.snow, false);
  assert.equal(settings.disableAnimations, true);
  assert.equal(settings.disableHeavyEffects, true);
  assert.equal(settings.pauseInBackground, true);
  assert.equal(settings.addHomeLink, true);
  assert.equal(settings.lang, 'auto');
});

test('normalizeSettings merges valid booleans and ignores junk', () => {
  const settings = CVO.normalizeSettings({
    enabled: false,
    snow: true,
    disableAnimations: 'yes',
    unknownKey: true,
    pauseInBackground: false,
    addHomeLink: false,
    lang: 'de',
  });
  assert.equal(settings.enabled, false);
  assert.equal(settings.snow, true);
  assert.equal(settings.disableAnimations, CVO.DEFAULTS.disableAnimations);
  assert.equal(settings.pauseInBackground, false);
  assert.equal(settings.addHomeLink, false);
  assert.equal(settings.lang, 'auto');
  assert.equal('unknownKey' in settings, false);
});

test('normalizeSettings accepts supported languages only', () => {
  assert.equal(CVO.normalizeSettings({ lang: 'ru' }).lang, 'ru');
  assert.equal(CVO.normalizeSettings({ lang: 'en' }).lang, 'en');
  assert.equal(CVO.normalizeSettings({ lang: 'auto' }).lang, 'auto');
  assert.equal(CVO.normalizeSettings({ lang: 'fr' }).lang, 'auto');
});

test('resolveLanguage follows browser language in auto mode', () => {
  assert.equal(CVO.resolveLanguage('auto', 'ru-RU'), 'ru');
  assert.equal(CVO.resolveLanguage('auto', 'ru'), 'ru');
  assert.equal(CVO.resolveLanguage('auto', 'en-US'), 'en');
  assert.equal(CVO.resolveLanguage('auto', 'de-DE'), 'en');
  assert.equal(CVO.resolveLanguage('ru', 'en-US'), 'ru');
  assert.equal(CVO.resolveLanguage('en', 'ru-RU'), 'en');
});

test('translations cover both languages with the same keys', () => {
  const ruKeys = Object.keys(CVO.I18N.ru).sort();
  const enKeys = Object.keys(CVO.I18N.en).sort();
  assert.deepEqual(ruKeys, enKeys);
  assert.equal(CVO.t('optimization', 'ru'), 'Оптимизация');
  assert.equal(CVO.t('optimization', 'en'), 'Optimization');
  assert.equal(CVO.t('extraSettings', 'ru'), 'Дополнительные настройки');
  assert.equal(CVO.t('extraSettings', 'en'), 'Additional settings');
  assert.equal(CVO.t('bannerUpdateTitle', 'ru', { version: '0.2.0' }), 'Доступна новая версия 0.2.0');
  assert.equal(CVO.t('bannerUpdateTitle', 'en', { version: '0.2.0' }), 'Version 0.2.0 is available');
});

test('parseVersion accepts v-prefixed and prerelease versions', () => {
  assert.deepEqual(CVO.parseVersion('v1.2.3'), { parts: [1, 2, 3], prerelease: null });
  assert.deepEqual(CVO.parseVersion('0.1.0-beta.2'), { parts: [0, 1, 0], prerelease: 'beta.2' });
  assert.deepEqual(CVO.parseVersion(' 2.0.0+build.5 '), { parts: [2, 0, 0], prerelease: null });
  assert.equal(CVO.parseVersion('latest'), null);
  assert.equal(CVO.parseVersion('1.2'), null);
  assert.equal(CVO.parseVersion(123), null);
});

test('compareSemver orders releases and prereleases', () => {
  assert.equal(CVO.compareSemver('1.2.3', '1.2.3'), 0);
  assert.equal(CVO.compareSemver('v1.2.3', '1.2.3'), 0);
  assert.equal(CVO.compareSemver('1.2.4', '1.2.3'), 1);
  assert.equal(CVO.compareSemver('1.2.3', '1.3.0'), -1);
  assert.equal(CVO.compareSemver('1.2.3', '1.2.3-beta.1'), 1);
  assert.equal(CVO.compareSemver('1.2.3-beta.2', '1.2.3-beta.1'), 1);
  assert.equal(CVO.compareSemver('1.2.3-beta.1', '1.2.3-alpha.9'), 1);
  assert.equal(CVO.compareSemver('1.2.3-1', '1.2.3-alpha'), -1);
  assert.equal(CVO.compareSemver('nope', '1.0.0'), null);
});

test('isNewerVersion only reports genuinely newer releases', () => {
  assert.equal(CVO.isNewerVersion('0.2.0', '0.1.0'), true);
  assert.equal(CVO.isNewerVersion('v0.1.0', '0.1.0'), false);
  assert.equal(CVO.isNewerVersion('0.0.9', '0.1.0'), false);
  assert.equal(CVO.isNewerVersion('bad-tag', '0.1.0'), false);
});

test('classifySite: known build with passing probes is compatible', () => {
  const result = CVO.classifySite({
    buildId: CVO.SITE_PROFILE.knownBuildId,
    cssHashes: ['f795941f81a5b0e9', '9b94f1473ea75ef4'],
    checks: [
      { id: 'root', ok: true, required: true },
      { id: 'header', ok: true, required: true },
      { id: 'motion', ok: true, required: true },
      { id: 'winter', ok: true, required: false },
    ],
  });
  assert.equal(result.status, 'compatible');
  assert.equal(result.changed, false);
  assert.equal(result.incompatible, false);
  assert.deepEqual(result.failedRequired, []);
  assert.deepEqual(result.failedOptional, []);
});

test('classifySite: new build id with passing probes is compatible but changed', () => {
  const result = CVO.classifySite({
    buildId: 'new-build-id-123',
    cssHashes: ['f795941f81a5b0e9'],
    checks: [
      { id: 'root', ok: true, required: true },
      { id: 'header', ok: true, required: true },
      { id: 'motion', ok: true, required: true },
      { id: 'winter', ok: true, required: false },
    ],
  });
  assert.equal(result.status, 'site-updated-compatible');
  assert.equal(result.changed, true);
  assert.equal(result.incompatible, false);
  assert.equal(result.buildChanged, true);
});

test('classifySite: failed required probe marks the extension incompatible', () => {
  const result = CVO.classifySite({
    buildId: 'new-build-id-123',
    cssHashes: ['f795941f81a5b0e9'],
    checks: [
      { id: 'root', ok: true, required: true },
      { id: 'header', ok: false, required: true },
      { id: 'motion', ok: true, required: true },
      { id: 'winter', ok: false, required: false },
    ],
  });
  assert.equal(result.status, 'site-updated-incompatible');
  assert.equal(result.incompatible, true);
  assert.deepEqual(result.failedRequired, ['header']);
  assert.deepEqual(result.failedOptional, ['winter']);
});

test('classifySite: failed required probe on known build is incompatible', () => {
  const result = CVO.classifySite({
    buildId: CVO.SITE_PROFILE.knownBuildId,
    cssHashes: ['f795941f81a5b0e9'],
    checks: [{ id: 'root', ok: false, required: true }],
  });
  assert.equal(result.status, 'incompatible');
  assert.equal(result.changed, false);
  assert.equal(result.incompatible, true);
});

test('classifySite: unknown CSS chunk hash counts as a site change', () => {
  const result = CVO.classifySite({
    buildId: CVO.SITE_PROFILE.knownBuildId,
    cssHashes: ['f795941f81a5b0e9', 'deadbeefdeadbeef'],
    checks: [{ id: 'root', ok: true, required: true }],
  });
  assert.equal(result.status, 'site-updated-compatible');
  assert.equal(result.changed, true);
  assert.deepEqual(result.unknownCss, ['deadbeefdeadbeef']);
});

test('classifySite: optional probe failure does not mark incompatible', () => {
  const result = CVO.classifySite({
    buildId: CVO.SITE_PROFILE.knownBuildId,
    cssHashes: [],
    checks: [
      { id: 'root', ok: true, required: true },
      { id: 'winter', ok: false, required: false },
    ],
  });
  assert.equal(result.status, 'compatible');
  assert.equal(result.incompatible, false);
  assert.deepEqual(result.failedOptional, ['winter']);
});

test('classifySite: page without build id or CSS hashes is unknown', () => {
  const result = CVO.classifySite({
    buildId: null,
    cssHashes: [],
    checks: [{ id: 'root', ok: false, required: true }],
  });
  assert.equal(result.status, 'unknown');
  assert.equal(result.changed, false);
  assert.equal(result.incompatible, false);
  assert.deepEqual(result.failedRequired, []);
});

test('buildIssueUrl creates a prefilled GitHub issue link', () => {
  const url = CVO.buildIssueUrl({
    version: '0.1.0',
    status: 'site-updated-incompatible',
    url: 'https://cheapvibecode.ru/portal/dashboard',
    buildId: 'abc123',
    failedRequired: ['header'],
    failedOptional: ['winter'],
  });
  assert.match(url, /^https:\/\/github\.com\/KroJIak\/cheapvibe-optimizer\/issues\/new\?title=/);
  const parsed = new URL(url);
  const body = parsed.searchParams.get('body');
  assert.match(body, /0\.1\.0/);
  assert.match(body, /abc123/);
  assert.match(body, /header/);
  assert.match(body, /winter/);
  assert.match(body, /cheapvibecode\.ru\/portal\/dashboard/);
});

test('buildIssueUrl supports English diagnostics', () => {
  const url = CVO.buildIssueUrl({
    version: '0.2.0',
    status: 'site-updated-incompatible',
    url: 'https://cheapvibecode.ru/portal/dashboard',
    buildId: 'abc123',
    failedRequired: ['header'],
    lang: 'en',
  });
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('title'), 'CheapVibe Optimizer: cheapvibecode.ru has changed');
  const body = parsed.searchParams.get('body');
  assert.match(body, /### Diagnostics/);
  assert.match(body, /Extension version/);
  assert.match(body, /0\.2\.0/);
  assert.match(body, /header/);
});

test('site profile contains the inspected build id and CSS chunks', () => {
  assert.equal(CVO.SITE_PROFILE.knownBuildId, '9lXnelGN2TCGbgysVqNpa');
  assert.ok(CVO.SITE_PROFILE.knownCssHashes.includes('f795941f81a5b0e9'));
  assert.ok(CVO.SITE_PROFILE.knownCssHashes.length >= 10);
});

test('site profile covers both portal and landing headers', () => {
  assert.match(CVO.SITE_PROFILE.selectors.header, /\.hd/);
  assert.match(CVO.SITE_PROFILE.selectors.header, /\.lp-header/);
  assert.match(CVO.SITE_PROFILE.selectors.headerRight, /\.hd-right/);
  assert.match(CVO.SITE_PROFILE.selectors.headerRight, /\.lp-header__actions/);
});
