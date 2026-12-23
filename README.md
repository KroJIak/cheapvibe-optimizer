# CheapVibe Optimizer

<p align="center">
  <img src="docs/assets/banner.svg" alt="CheapVibe Optimizer — lighter and quieter cheapvibecode.ru" width="100%" />
</p>

<p align="center">
  <a href="README.md"><b>English</b></a> · <a href="docs/README.ru.md">Русский</a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.0-40ffbc?style=flat-square" />
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-40ffbc?style=flat-square" />
  <img alt="Chrome 110+" src="https://img.shields.io/badge/Chrome-110%2B-40ffbc?style=flat-square" />
  <img alt="Firefox 115+" src="https://img.shields.io/badge/Firefox-115%2B-40ffbc?style=flat-square" />
  <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-40ffbc?style=flat-square" />
  <img alt="Telemetry" src="https://img.shields.io/badge/telemetry-none-40ffbc?style=flat-square" />
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-40ffbc?style=flat-square" />
</p>

**CheapVibe Optimizer** is an unofficial, open-source browser extension for [cheapvibecode.ru](https://cheapvibecode.ru/). It keeps the site's look, pages and features intact while removing the heaviest sources of lag: the animated winter scene, constant decorative motion, large blur/glow effects and background-tab animations. It also watches the site for updates and checks GitHub Releases for new versions of the extension.

The same folder is a valid Manifest V3 extension for **Chrome / Chromium / Edge 110+** and **Firefox 115+**. No build step, no dependencies, no analytics.

---

## Why the site lags

The site is a Next.js app with a large custom CSS layer. Across the 15 CSS chunks loaded by the pages we inspected, we found:

| Source of load | What the site does | What the extension does |
| --- | --- | --- |
| Winter scene | Two fixed, masked snow layers with infinite `steps(165)` / `steps(105)` background animations, plus a snowbank and a snowplow pass every 9.9 s | Hides the winter scene by default; a header switch and popup toggle let you bring it back and remember the choice |
| Decorative motion | 190 `animation` declarations and 196 `transition` declarations: reveal-on-scroll, shimmer, tickers, staggered cards, pulsing glows | Switches the site to its own reduced-motion mode (`.lp[data-motion="system"]`) and adds the missing CSS fallback; keeps functional loading spinners alive |
| Heavy effects | 36 `backdrop-filter` usages and 65 `filter` usages, including `blur(22px)` / `blur(26px)` glows behind stats, charts and panels, plus blurred dialogs, chat UI and the support button | Removes `backdrop-filter`, large glow filters and continuous glow animations |
| Background tabs | Infinite CSS animations keep running in inactive tabs | Pauses animations while the tab is hidden (`visibilitychange`) |
| Long pages | `/models` renders 60+ rows with repeated inline SVG logos; staggered entry animations add work on every row | No DOM rewriting — the extension only removes animation and effect work, so the list stays intact |

The extension never rewrites site content, never removes site nodes and never injects remote code. It only toggles CSS-gated classes/attributes on `<html>` and the `.lp` root, plus mounts its own small UI (header switch and notice banner).

---

## Features

| Feature | How it works |
| --- | --- |
| **Popup with a big "Оптимизировать" button** | Opens on the toolbar icon click. Matches the site's dark `#0d0d10` / mint `#40ffbc` palette. Shows page status, compatibility and update state. |
| **Persistent snow toggle in the site header** | Appears in the portal header (`.hd .hd-right`) and the landing header (`.lp-header__actions`) whenever a winter scene is present. Persisted in `chrome.storage.local`; synced across tabs. |
| **Four independent switches** | Snow/garlands, decorative animations, heavy effects, pause in background. |
| **Disable / re-enable** | "Выключить" restores the site's animations and effects; "Оптимизировать" applies the light mode again. Snow stays a separate preference. |
| **Site update detection** | Compares the Next.js build ID and CSS chunk hashes against a known-good profile and runs DOM contract probes. |
| **Stale-extension warning** | Dismissible banner and popup notice when the site changes, with "Проверить обновление" and "Сообщить автору" (prefilled GitHub issue with diagnostics). |
| **Extension update checks** | Reads the latest GitHub Release, compares semver, shows a `NEW` badge, popup notice and banner. Checks every 6 hours and on popup open. |
| **Zero telemetry** | No analytics, no accounts, no remote code. The only network request is a read-only `GET` to `api.github.com` for the latest release. |

---

## Install

The extension is not on Chrome Web Store or Firefox Add-ons yet. You can load it unpacked from a release archive or from source.

### Option A — release archive (recommended)

1. Open [Releases](https://github.com/KroJIak/cheapvibe-optimizer/releases/latest) and download `cheapvibe-optimizer-v0.1.0.zip`.
2. Unzip it into a permanent folder, e.g. `~/Extensions/cheapvibe-optimizer`.
3. **Chrome / Chromium / Edge:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder that contains `manifest.json`.
4. **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and select `manifest.json` inside that folder.
5. Open or reload `https://cheapvibecode.ru/` — the snow switch should appear in the header and the toolbar icon should open the popup.

> **Firefox note:** temporary add-ons are removed when Firefox restarts. For a permanent install, Firefox requires a signed add-on: publish it to addons.mozilla.org or sign it yourself, or use Firefox Developer Edition / Nightly with `xpinstall.signatures.required` disabled. Firefox may also ask you to grant the host permission for `cheapvibecode.ru`; if the header switch is missing, check `about:addons` → CheapVibe Optimizer → **Permissions** and allow access to the site.

### Option B — from source

```bash
git clone https://github.com/KroJIak/cheapvibe-optimizer.git
cd cheapvibe-optimizer
```

Then load the repository root (`manifest.json` lives at the root) using the same **Load unpacked** / **Load Temporary Add-on** steps above.

Already-open tabs need a reload after installing or reloading the extension; the popup will also inject the content script into an open tab on demand.

---

## How it works

```mermaid
flowchart LR
    Popup["Popup UI"] -->|"CVO_APPLY_SETTINGS / CVO_RUN_OPTIMIZE"| Content["Content script on cheapvibecode.ru"]
    Popup -->|"cvo_settings"| Storage[("chrome.storage.local")]
    Storage -->|"storage.onChanged"| Content
    Content -->|"data-cvo-* attrs on html + .lp[data-motion]"| Page["Site CSS"]
    Content -->|"build ID + CSS hashes + DOM probes"| Profile["Known site profile"]
    Content -->|"cvo_site_status"| Storage
    Content -->|"banner + header switch"| User["User"]
    BG["Background: service worker / event page"] -->|"every 6 h + on install"| GitHub["GitHub Releases API"]
    GitHub -->|"latest release"| BG
    BG -->|"cvo_update_state + NEW badge"| Storage
    Popup -->|"CVO_CHECK_UPDATES"| BG
```

### Settings model

| Key | Default | Effect |
| --- | --- | --- |
| `enabled` | `true` | Master switch. When off, animations and heavy effects return to the site's defaults. |
| `snow` | `false` | When `false`, the winter scene, snowbanks and garlands are hidden. When `true`, they are shown. |
| `disableAnimations` | `true` | Sets `.lp[data-motion="system"]` and enables the injected reduced-motion CSS. |
| `disableHeavyEffects` | `true` | Disables `backdrop-filter`, large blur/glow filters and glow animations. |
| `pauseInBackground` | `true` | Pauses animations while the tab is hidden. |

Defaults start in the optimized state: installing the extension immediately makes the site lighter. Snow is off by default because it is the single heaviest effect, and the header switch / popup toggle puts it back in one click.

---

## Site compatibility and update detection

Site detection is **fail-safe**: an unexpected site shape never triggers DOM removal or risky rewrites. It only produces a dismissible notice with a report link.

The known-good profile was collected on 2026-12-24:

- **Build ID:** `9lXnelGN2TCGbgysVqNpa` (from the `self.__next_f` payload).
- **CSS chunks:** 15 hashed stylesheets loaded by the inspected pages.
- **DOM contract probes:** root `.lp`, header `.hd` / `.lp-header` with `.hd-right` / `.lp-header__actions`, `.lp[data-motion]`, optional `.winter-scene`.

| Status | Meaning | User-visible result |
| --- | --- | --- |
| `compatible` | Known build, known CSS, all required probes pass | Normal operation, no notice |
| `site-updated-compatible` | New build ID or unknown CSS chunk, but required probes still pass | Yellow notice: "Сайт обновился" + check update / report |
| `incompatible` | Known build but a required probe fails | Red notice: extension may be outdated |
| `site-updated-incompatible` | New build and a required probe fails | Red notice + report link |
| `unknown` | No build ID or CSS identity could be read | Popup shows "Версия сайта не определена", no banner |

Dismissals are stored per build ID (`cvo_dismissed`), so a new site update shows the notice again. Optional probe failures (for example, the site removing its winter scene after the holidays) do not mark the extension incompatible.

---

## Extension updates

The extension checks `https://api.github.com/repos/KroJIak/cheapvibe-optimizer/releases/latest`:

- on install and browser startup;
- every **6 hours** via `chrome.alarms`;
- when you open the popup (if the cached result is older than 1 hour);
- when you press **Проверить** / **Проверить обновление**.

When a newer semver release exists, the toolbar icon gets a `NEW` badge, the popup shows the version and a **Скачать** link, and the page shows a dismissible banner. If GitHub is unreachable or the API rate limit is hit, the popup reports the reason and keeps the last known state.

### Updating manually

1. Download the new release archive from GitHub Releases.
2. Replace the files in your extension folder (keep the folder path).
3. **Chrome:** `chrome://extensions` → **Reload** on CheapVibe Optimizer.
4. **Firefox:** reload the temporary add-on in `about:debugging`, or install the new signed build.
5. Reload the `cheapvibecode.ru` tab.

### Honest limits of auto-updates

A manually loaded/unpacked extension **cannot silently auto-update itself**. Chrome and Firefox only auto-update extensions distributed through their stores (Chrome Web Store, Firefox Add-ons / AMO) or through enterprise policies (Chrome `ExtensionInstallForcelist` / `update_url`, Firefox `ExtensionSettings`). The extension therefore uses production-like **update reminders** — background release checks, badge, popup card and in-page banner — and links users to the release.

For fully silent updates, the project can later be published to Chrome Web Store and addons.mozilla.org; the current repository is structured so the same manifest works for both.

### Publishing a release as the maintainer

1. Bump the version in **both** `manifest.json` and `package.json` (the CI check enforces they match).
2. Commit and push.
3. Tag and push:

```bash
git tag v0.1.1
git push origin v0.1.1
```

The `Release` GitHub Actions workflow verifies that the tag matches `manifest.json`, runs `npm run check`, builds `dist/cheapvibe-optimizer-v0.1.1.zip` and creates a GitHub Release with that archive. Users receive the `NEW` badge on the next check.

---

## Permissions and privacy

| Permission | Why it is needed |
| --- | --- |
| `storage` | Persist settings, dismissed notices, site status and cached update state locally. |
| `alarms` | Schedule the 6-hour release check without keeping a page open. |
| `scripting` | Inject the bundled content script/CSS into an already-open site tab when you open the popup after installing or reloading the extension. |
| `https://cheapvibecode.ru/*`, `https://www.cheapvibecode.ru/*` | Run the content script and CSS on the target site only. |
| `https://api.github.com/*` | Read the public latest-release endpoint. |

- No analytics, trackers, ads, accounts or remote code.
- No page content, messages, credentials or browsing history are collected or transmitted.
- The only outbound request is `GET /repos/KroJIak/cheapvibe-optimizer/releases/latest` with no cookies or identifiers.
- External buttons open `github.com` links in a new tab. Diagnostics included in a report URL are generated locally and are only sent if you submit the GitHub issue yourself.

---

## Project structure

```text
cheapvibe-optimizer/
├── manifest.json                 # MV3 manifest (Chrome service worker + Firefox background.scripts)
├── package.json                  # Scripts and metadata, no dependencies
├── LICENSE                       # MIT
├── README.md                     # English README
├── docs/
│   ├── README.ru.md              # Russian README
│   └── assets/
│       ├── banner.svg
│       └── banner.ru.svg
├── assets/
│   ├── icon-512.png
│   └── icons/                    # 16 / 32 / 48 / 128 px PNG icons
├── src/
│   ├── shared/config.js          # Defaults, site profile, semver, status classifier, issue URL builder
│   ├── content/content.js        # Settings application, header snow switch, site checks, banner
│   ├── content/content.css       # Gated CSS rules for snow, motion, heavy effects, background pause
│   ├── background/background.js  # GitHub release checker, badge, alarms, message handlers
│   ├── popup/popup.html
│   ├── popup/popup.css
│   └── popup/popup.js
├── scripts/
│   ├── check.mjs                 # Static checks (manifest, referenced files, JS syntax)
│   └── package.sh                # Builds dist/cheapvibe-optimizer-v<version>.zip
├── tests/
│   └── config.test.js            # node:test unit tests for shared helpers
└── .github/
    ├── workflows/ci.yml
    ├── workflows/release.yml
    └── ISSUE_TEMPLATE/site-update.yml
```

---

## Development

Requirements: Node.js 20+ (only for checks/tests/packaging) and `zip`/`unzip` for packaging. The extension itself has no build step and no runtime dependencies.

```bash
npm run check      # manifest checks + JS syntax + unit tests
npm test           # node --test tests/*.test.js
npm run package    # builds dist/cheapvibe-optimizer-v0.1.0.zip
```

The archive contains `manifest.json`, `src/`, `assets/icons/` and `LICENSE`; docs, tests and repository metadata stay on GitHub.

To test locally, load the repository root in Chrome/Firefox as described in [Install](#install). The unit tests cover settings normalization, semver ordering and prereleases, all site classification statuses, and the prefilled issue URL.

---

## Browser compatibility

| Browser | Status | Notes |
| --- | --- | --- |
| Chrome / Chromium / Edge 110+ | Supported | Uses `background.service_worker`, `chrome.scripting`, `chrome.alarms`, `chrome.storage`. |
| Firefox 115+ | Supported | Uses the same manifest via `background.scripts` (MV3 event page) and `browser_specific_settings.gecko`. Temporary install via `about:debugging`; permanent install needs a signed add-on. |
| Safari | Not supported | Manifest uses Chrome/Firefox APIs and is not converted for Safari. |

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Snow switch is not in the header | Make sure the winter scene is present on the page (the switch only mounts while `.winter-scene` exists) and that the extension is enabled. Reload the tab. Check the popup for a site-update notice. |
| Popup says "Не удалось подключиться к странице" | Reload the `cheapvibecode.ru` tab, then reopen the popup. The popup will also try to inject the content script into an already-open tab. |
| No `NEW` badge after a release | Open the popup and press **Проверить**. If GitHub API rate-limits the request, wait a few minutes or open the release page manually. |
| Firefox add-on disappears after restart | Temporary add-ons are removed on restart; install a signed build or use a development build as described above. |
| Chrome shows "Disable developer mode extensions" on startup | Normal warning for unpacked extensions; keep the folder in place and reload the extension after updates. |

---

## Disclaimer

This is an unofficial community project. It is not affiliated with, endorsed by or sponsored by cheapvibecode.ru. The site may change at any time; the extension detects changes and warns you instead of risking broken pages. Use at your own discretion.

## License

[MIT](LICENSE) © 2026 KroJIak
