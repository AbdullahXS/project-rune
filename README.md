<div align="center">

# Rune

**Design websites, app screens and graphics in one editor, and run the client work around them.**

An app for Windows, Mac, Android, iPhone and iPad, and in the browser. Works offline. Needs no AI service.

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

A design job is more than the design. Someone asks for it, someone approves it, and files go out. Rune keeps all of that beside the design itself.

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

**Client work**
- Clients, requests, briefs, jobs, deadlines and workload
- Reviews with comments and approvals, through a secure link and without an account for the client
- Deliveries with a file list, receipts, expiring links and download tracking
- A shared library for pictures, vectors, fonts and documents

**Yours to keep**
- Projects are saved on your computer as you work, with earlier versions to go back to
- Cloud sync is optional, on a server you run yourself. Changes from two places are put together. Where both changed the same thing, the later one stays and the other is in the history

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
| **Browser** on Windows, macOS or Linux | From [your own server](docs/guides/deployment.md) or [from source](#run-from-source) | Beta. Chrome and Edge can do the most; what Firefox and Safari lack is in [Browsers](docs/guides/browsers.md) |
| **Browser on a tablet or phone**, with fingers or a pen | From your own server | Beta |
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

You need [Node.js 24](https://nodejs.org) and pnpm. For the client work area you also need Python 3.12 and [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/AbdullahXS/project-rune.git
cd project-rune
corepack enable
pnpm install
pnpm dev          # the editor, at http://localhost:5173
```

The editor works on its own. For accounts, clients, reviews and deliveries, start the server in a second terminal. It brings its own database:

```bash
cd backend && uv sync && cd ..
pnpm api:dev      # http://127.0.0.1:8000
```

Tests, the Windows build and everything else are in the [development guide](docs/guides/development.md).

## How it is built

| Folder | What it holds |
|---|---|
| `apps/studio` | The app: editor and client work (React, Vite) |
| `apps/desktop` | The Windows app, and the ones for macOS, Android and iOS in development (Tauri) |
| `packages/document` | The project format, changes, undo and validation |
| `packages/compiler` | Turns a design into HTML, CSS, React and SVG |
| `packages/graphics` | Vector drawing, icons, SVG import and export |
| `packages/patterns`, `packages/presets` | Templates, sections, palettes and type pairings |
| `packages/quality`, `packages/engine` | Design checks and suggestions, all on your computer |
| `packages/extension-sdk` | For writing extensions |
| `backend` | API and background jobs (Python, FastAPI, PostgreSQL) |
| `infrastructure` | Files for running your own server |

## Documentation

- [Windows guide](docs/guides/windows-app.md)
- [Rune on Android, Mac and iPhone](docs/guides/other-devices.md)
- [Browsers](docs/guides/browsers.md)
- [Keep your work safe: backup, project files, offline](docs/guides/keeping-work.md)
- [Record a voice-over](docs/guides/voice-over.md)
- [Development guide](docs/guides/development.md)
- [Run your own server](docs/guides/deployment.md)
- [API, webhooks and extensions](docs/developers/getting-started.md)
- [Security policy](SECURITY.md)

Found a problem? [Open an issue](https://github.com/AbdullahXS/project-rune/issues). For a security problem, follow the [security policy](SECURITY.md) instead.

## Licence

Copyright © 2026 AbdullahXS. All rights reserved. The source is public to read; no licence to reuse it has been granted. Parts made by others keep their own licences, listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
