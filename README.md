<p align="right">
  <img alt="English" src="https://img.shields.io/badge/English-ff8a4c?style=for-the-badge&logo=googletranslate&logoColor=white">
  <a href="./docs/README.ru.md"><img alt="Русский" src="https://img.shields.io/badge/%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9-111111?style=for-the-badge&logo=googletranslate&logoColor=white"></a>
</p>

<p align="center">
  <br>
  <img src="./docs/assets/banner.png" alt="CheapVibe Optimizer — lighter and quieter cheapvibecode" width="100%">
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-111111?style=for-the-badge">
  <img alt="Chrome 110+" src="https://img.shields.io/badge/Chrome-110%2B-4285f4?style=for-the-badge&logo=googlechrome&logoColor=white">
  <img alt="Firefox 115+" src="https://img.shields.io/badge/Firefox-115%2B-ff7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white">
  <img alt="Russian and English" src="https://img.shields.io/badge/UI-RU%20%2B%20EN-40ffbc?style=for-the-badge">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-16a34a?style=for-the-badge">
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-111111?style=for-the-badge">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-16a34a?style=for-the-badge">
  <img alt="Version 0.4.0" src="https://img.shields.io/badge/version-0.4.0-111111?style=for-the-badge">
</p>

<p align="center">
  <a href="#what-it-is">What it is</a> •
  <a href="#why-the-site-lags">Why it lags</a> •
  <a href="#features">Features</a> •
  <a href="#install">Install</a> •
  <a href="#usage">Usage</a> •
  <a href="#settings">Settings</a> •
  <a href="#site-changes">Site changes</a> •
  <a href="#privacy">Privacy</a> •
  <a href="#development">Development</a>
</p>

<div align="center">
<table align="center">
  <tr>
    <td align="center"><strong>1</strong><br>master switch</td>
    <td align="center"><strong>2</strong><br>domains</td>
    <td align="center"><strong>2</strong><br>browsers</td>
    <td align="center"><strong>2</strong><br>languages</td>
    <td align="center"><strong>0</strong><br>telemetry</td>
  </tr>
</table>
</div>

> [!NOTE]
> This is probably a temporary solution — the site may change or get its own settings. Still, it is better than nothing. I will keep adding new features beyond optimization.

## What it is

**CheapVibe Optimizer** is an unofficial open-source browser extension for [cheapvibecode.ru](https://cheapvibecode.ru/) and [cheapvibecode.com](https://cheapvibecode.com/). It keeps the site's pages, look and features intact while removing the heaviest sources of lag: the animated winter scene, constant decorative motion, large blur/glow effects and background-tab animations.

The same folder works in Chrome, Chromium, Edge and Firefox. No build step, no dependencies, no analytics.

## Why the site lags

| Source | What the site does | What the extension does |
| --- | --- | --- |
| Winter scene | Two fixed snow layers with infinite `steps(165)` / `steps(105)` animations, a snowbank and a snowplow pass every 9.9 s | Hides the scene by default; the header switch brings it back |
| Decorative motion | 190 `animation` and 196 `transition` declarations: reveal, shimmer, tickers, staggered cards, pulsing glows | Uses the site's own reduced-motion mode plus the missing CSS rules; keeps loading spinners alive |
| Heavy effects | 36 `backdrop-filter` and 65 `filter` usages, including `blur(22px)` / `blur(26px)` glows | Removes `backdrop-filter`, large glow filters and glow animations |
| Background tabs | Infinite animations keep running in inactive tabs | Pauses animations while the tab is hidden |

The extension never rewrites site content, never removes site nodes and never injects remote code.

## Features

| Feature | Details |
| --- | --- |
| **Master switch** | Single toggle with a play icon turns optimization on and off. |
| **Home button** | Adds **Главная** before **Модели** in the site header; can be toggled in **Additional settings**. |
| **Static header nav** | Removes the letter-by-letter hover typing from site header links; all links stay static like **Главная**. |
| **Snow switch** | Snowflake switch in the site header, remembered across reloads. |
| **Additional settings** | Native collapsible section: Home button, snow, animations, heavy effects, background pause. |
| **Site change notice** | A dismissible notice in the bottom-right corner with a report link when the site changes. |
| **Russian + English** | Follows the browser language automatically; can be changed in the popup. |

## Install

Download `cheapvibe-optimizer-v0.4.0.zip` from [Releases](https://github.com/KroJIak/cheapvibe-optimizer/releases/latest) and unzip it into a permanent folder.

**Chrome / Chromium / Edge:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder with `manifest.json`.

**Firefox:** open `about:addons`, click the gear icon → **Install Add-on From File…** and pick `cheapvibe-optimizer-v0.4.0.xpi`. Firefox Release/Beta requires a signed add-on; on ESR, Developer Edition or Nightly enable `xpinstall.signatures.required = false` in `about:config` for the unsigned build. Temporary install via `about:debugging#/runtime/this-firefox` works too, but does not survive a restart.

Alternatively, clone the repository and load its root — `manifest.json` lives there:

```bash
git clone https://github.com/KroJIak/cheapvibe-optimizer.git
cd cheapvibe-optimizer
```

Reload open site tabs after installing.

## Usage

- **Popup:** flip the main switch to turn optimization on or off.
- **Snow:** use the snowflake switch in the site header or the switch in **Additional settings**.
- **Home button:** **Главная** appears before **Модели** in the site header; toggle it in **Additional settings**.
- **Language:** choose **Auto**, **Русский** or **English** in the header dropdown.

## Settings

| Setting | Default | Effect |
| --- | --- | --- |
| Optimization | On | Master switch for animations and heavy effects |
| Home button | On | Adds **Главная** to the site header |
| Snow and garlands | Off | Shows the winter scene when enabled |
| Decorative animations | On (disabled) | Removes decorative motion; loading spinners stay |
| Heavy effects | On (disabled) | Removes `backdrop-filter`, blur and glow effects |
| Pause in background | On | Pauses animations in inactive tabs |
| Language | Auto | Browser language, Russian or English |

## Site changes

The extension compares the Next.js build ID, CSS chunk hashes and a few DOM selectors with a known-good profile. If the site changes, it shows a dismissible notice with **Check for updates** and **Report to the author**. Nothing on the site is removed or rewritten automatically.

## Privacy

| Permission | Why |
| --- | --- |
| `storage` | Saves settings and dismissed notices locally |
| `alarms`, `scripting` | Scheduled background task and injecting the script into an already-open tab |
| `cheapvibecode.ru`, `cheapvibecode.com`, `api.github.com` | Runs on the site; reads the public latest release |

No analytics, no remote code, no personal data. The only network request is a read-only GitHub API call for the latest release.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| No snow switch in the header | The winter scene is gone or the site layout changed; use the popup switch or check the site-change notice |
| Popup does not respond | Reload the site tab and reopen the popup |
| Firefox add-on disappears after restart | Temporary add-ons do not persist; install a signed add-on |

## Development

```bash
npm run check      # manifest, locales, JS syntax, unit tests
npm test           # unit tests only
npm run package    # builds dist/cheapvibe-optimizer-v0.4.0.zip
```

Key files: `manifest.json`, `_locales/`, `src/shared/config.js` (settings, i18n, site profile), `src/content/` (page CSS and script), `src/popup/` (UI), `src/background/` (background service worker).

## Versioning

Semantic Versioning: MAJOR for breaking changes, MINOR for new features, PATCH for fixes and documentation. Before 1.0, new features and breaking changes bump MINOR.

## Disclaimer

Unofficial community project, not affiliated with or endorsed by cheapvibecode.ru or cheapvibecode.com. The site may change at any time. Use at your own discretion.

## License

[MIT](./LICENSE) © 2026 [KroJIak](https://github.com/KroJIak)
