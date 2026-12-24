#!/usr/bin/env node
/*
 * Static checks for the extension source tree.
 * No dependencies: runs with plain Node.js 20+.
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function fail(message) {
  failures.push(message);
}

function readJson(relativePath) {
  const absolutePath = resolve(root, relativePath);
  try {
    return JSON.parse(readFileSync(absolutePath, 'utf8'));
  } catch (error) {
    fail(`${relativePath}: cannot parse JSON (${error.message})`);
    return null;
  }
}

function assertFile(relativePath) {
  if (!existsSync(resolve(root, relativePath))) fail(`Missing file: ${relativePath}`);
}

const manifest = readJson('manifest.json');
const pkg = readJson('package.json');

if (manifest && pkg && manifest.version !== pkg.version) {
  fail(`Version mismatch: manifest.json=${manifest.version}, package.json=${pkg.version}`);
}

if (manifest) {
  if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
  const referenced = [
    manifest.background?.service_worker,
    ...(manifest.background?.scripts || []),
    manifest.action?.default_popup,
    ...Object.values(manifest.action?.default_icon || {}),
    ...Object.values(manifest.icons || {}),
    ...(manifest.content_scripts || []).flatMap((entry) => [...(entry.js || []), ...(entry.css || [])]),
  ].filter(Boolean);

  for (const file of referenced) assertFile(file);

  const matches = (manifest.content_scripts || []).flatMap((entry) => entry.matches || []);
  const hostPermissions = manifest.host_permissions || [];
  for (const domain of ['cheapvibecode.ru', 'cheapvibecode.com']) {
    if (!matches.some((pattern) => pattern.includes(domain))) {
      fail(`content_scripts.matches does not cover ${domain}`);
    }
    if (!hostPermissions.some((pattern) => pattern.includes(domain))) {
      fail(`host_permissions does not cover ${domain}`);
    }
  }

  const defaultLocale = manifest.default_locale || 'en';
  assertFile(`_locales/${defaultLocale}/messages.json`);
  for (const locale of ['en', 'ru']) {
    const localePath = `_locales/${locale}/messages.json`;
    const messages = readJson(localePath);
    if (!messages) continue;
    for (const key of ['extensionName', 'extensionShortName', 'extensionDescription', 'actionTitle']) {
      if (!messages[key] || typeof messages[key].message !== 'string' || !messages[key].message) {
        fail(`${localePath}: missing message "${key}"`);
      }
    }
  }
}

const jsFiles = [
  'src/shared/config.js',
  'src/content/content.js',
  'src/popup/popup.js',
  'src/background/background.js',
  'scripts/check.mjs',
];

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', resolve(root, file)], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    fail(`${file}: syntax check failed\n${result.stderr || result.stdout}`);
  }
}

if (failures.length) {
  console.error('Checks failed:\n- ' + failures.join('\n- '));
  process.exit(1);
}

console.log(`Checks passed: manifest v${manifest.version}, ${jsFiles.length} JS files, all referenced files exist.`);
