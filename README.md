# Lightspeed

Lightspeed is a desktop browser with a built-in AI assistant. This repository currently ships the Electron shell, TypeScript tooling, tests, and CI. Later changes add browsing, the assistant, and a website bridge to a coding IDE.

## Stack

- Electron for the desktop browser shell
- TypeScript across the main process, preload bridge, and renderer chrome
- electron-vite for development and production builds
- ESLint, Vitest, and GitHub Actions for lint, typecheck, and tests

The shell already isolates the renderer: context isolation, sandboxing, and a narrow preload API. The chrome reserves a page surface and an assistant rail so later work can host tabs and the assistant without rewriting the window.

## Requirements

- Node.js 22 or newer
- npm 10 or newer

## Quick start

```powershell
npm install
npm run dev
```

Other useful commands:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

## Project layout

```
src/main/         Electron main process and window creation
src/preload/      Isolated bridge from the chrome to the main process
src/renderer/     Browser chrome UI
src/shared/       App identity, IPC channels, and security defaults
tests/            Unit tests for the shipped shell
docs/             Architecture notes
```

## Roadmap

The architecture note in [docs/architecture.md](docs/architecture.md) describes the later pieces: tabs and navigation, an assistant that can use a local open-source model or hosted providers, page and UI context for the assistant, and a website connection to a coding IDE.
