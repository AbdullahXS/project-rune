<div align="center">

# Rune

**Design websites, app screens and graphics in one editor.**

An app for Windows, Mac, Android, iPhone and iPad, and in the browser. No account needed. Works offline. Needs no AI service.

[Download](#download) · [Platforms](#platforms) · [Run from source](#run-from-source) · [Documentation](#documentation) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/AbdullahXS/project-rune/actions/workflows/ci.yml/badge.svg)](https://github.com/AbdullahXS/project-rune/actions/workflows/ci.yml)

<img src="docs/images/app-screens.png" alt="The Rune editor with five screens of a food ordering app on one canvas" width="900">

</div>

> **Rune is in beta.** Expect faults and changes, and keep copies of work that matters.

## Download

Version 0.5.0-beta.2:

| Your device | Download | Then |
|---|---|---|
| **Windows** 10 or 11, 64-bit | [Installer, 89 MB](https://github.com/AbdullahXS/project-rune/releases/download/v0.5.0-beta.2/Rune_0.5.0-beta.2_x64-setup.exe) | [Open it](#install-on-windows) |
| **Windows** without internet | [Offline installer, 382 MB](https://github.com/AbdullahXS/project-rune/releases/download/v0.5.0-beta.2/Rune_0.5.0-beta.2_x64-offline-setup.exe) | [Open it](#install-on-windows) |
| **Android** 8 or later | [APK, 71 MB](https://github.com/AbdullahXS/project-rune/releases/download/v0.5.0-beta.2/Rune_0.5.0-beta.2_android.apk) | [Open it on the device](docs/guides/other-devices.md#android) |
| **Mac**, macOS 13.3 or later | [Disk image, 55 MB](https://github.com/AbdullahXS/project-rune/releases/download/v0.5.0-beta.2/Rune_0.5.0-beta.2_macos.dmg) | [Drag Rune into Applications and allow it once](docs/guides/other-devices.md#mac) |
| **iPhone and iPad**, iOS 16.4 or later | [IPA, 31 MB](https://github.com/AbdullahXS/project-rune/releases/download/v0.5.0-beta.2/Rune_0.5.0-beta.2_ios_unsigned.ipa) | [Sign it with your own Apple ID first](docs/guides/other-devices.md#iphone-and-ipad). It does not install directly |

The apps for Android, Mac, iPhone and iPad are new and have been tried by automatic tests only. Checksums and older versions are on the [Releases](https://github.com/AbdullahXS/project-rune/releases) page.

## What it does

**Design**
- Websites, app screens, posters, slides, social posts and print pieces, with templates for each
- Vector drawing, text, pictures, gradients, components and shared design styles
- Many pages and frames on one canvas, with layouts that adapt to tablet and phone
- Two ways to work: Guided, with fewer choices, and Advanced, with every value
- Checks for contrast, readability and other design problems

**Export**
- Websites as HTML or as a React project
- PDF, PNG, JPEG, WebP and SVG
- A whole project as one portable `.rune` file

**The work around it, on Windows**
- Clients, jobs, deadlines and deliveries in a workspace on your own computer
- A library for pictures, vectors, fonts and documents

**Yours to keep**
- Projects are saved on your computer as you work, with earlier versions to go back to

<table>
<tr>
<td width="50%"><img src="docs/images/poster.png" alt="A jazz concert poster open in the Rune editor"></td>
<td width="50%"><img src="docs/images/slides.png" alt="A six-slide pitch deck open in the Rune editor"></td>
</tr>
</table>

## Platforms

| Where | How you get it | State |
|---|---|---|
| **Windows 10 and 11** (64-bit) | [Installer](#download), updates itself | Beta |
| **Browser** on Windows, macOS or Linux | [From source](#run-from-source) | Beta. Chrome and Edge can do the most; what Firefox and Safari lack is in [Browsers](docs/guides/browsers.md) |
| **App for Android** 8 or later | [`.apk`](#download) | Early: opens, saves and exports on an emulator |
| **App for macOS** 13.3 or later | [`.dmg`](#download) | Early: opens, draws, saves and restarts in the automatic tests |
| **App for iPhone and iPad**, iOS 16.4 or later | [`.ipa`](#download), to be signed with your own Apple ID | Early: starts and opens a project in the simulator, never tried on a real iPhone |

There is no public Rune website to open in a browser yet. The tests run in Chromium, Firefox and WebKit, the engine of Safari, but not in Safari itself or on real phones.

## Install on Windows

You need Windows 10 or 11 (64-bit) and 8 GB of memory.

1. [Download the installer](#download).
2. Open it. It installs for your account only and needs no administrator.

The installer is not signed yet, so Windows shows "Windows protected your PC". If the file came from the links above or the Releases page, choose **More info**, then **Run anyway**.

More in the [Windows guide](docs/guides/windows-app.md).

## Run from source

You need [Node.js 24](https://nodejs.org) and pnpm.

```bash
git clone https://github.com/AbdullahXS/project-rune.git
cd project-rune
corepack enable
pnpm install
pnpm dev          # the editor, at http://localhost:5173
```

Tests, the Windows build and everything else are in the [development guide](docs/guides/development.md).

## On a server of your own

Nobody runs a server for Rune, and the app needs none, so it does not mention one. The source also holds what people can only do together through a server: accounts and teams, projects kept in step between devices, reviews and deliveries by link, comments, and publishing websites. It appears when you build Rune for a server that you run yourself:

- [Run your own server](docs/guides/deployment.md) with Docker. Its files build Rune this way, and people can then also open it in the browser of a tablet or phone.
- [Work on these parts](docs/guides/development.md#work-on-what-needs-a-server) on your own computer.
- [API, webhooks and extensions](docs/developers/getting-started.md)

## How it is built

| Folder | What it holds |
|---|---|
| `apps/studio` | The app (React, Vite) |
| `apps/desktop` | The Windows app, and the ones for macOS, Android and iOS in development (Tauri) |
| `packages/document` | The project format, changes, undo and validation |
| `packages/compiler` | Turns a design into HTML, CSS, React and SVG |
| `packages/graphics` | Vector drawing, icons, SVG import and export |
| `packages/patterns`, `packages/presets` | Templates, sections, palettes and type pairings |
| `packages/quality`, `packages/engine` | Design checks and suggestions, all on your computer |
| `packages/extension-sdk` | For writing extensions |
| `backend` | The service behind the workspace on Windows, and behind [a server of your own](#on-a-server-of-your-own) (Python, FastAPI, PostgreSQL) |
| `infrastructure` | Files for a server of your own |

## Documentation

- [Windows guide](docs/guides/windows-app.md)
- [Rune on Android, Mac and iPhone](docs/guides/other-devices.md)
- [Browsers](docs/guides/browsers.md)
- [Keep your work safe: backup, project files, offline](docs/guides/keeping-work.md)
- [Record a voice-over](docs/guides/voice-over.md)
- [Development guide](docs/guides/development.md)
- [Security policy](SECURITY.md)

Found a problem? [Open an issue](https://github.com/AbdullahXS/project-rune/issues). For a security problem, follow the [security policy](SECURITY.md) instead.

## Licence

Copyright © 2026 AbdullahXS. All rights reserved. The source is public to read; no licence to reuse it has been granted. Parts made by others keep their own licences, listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
