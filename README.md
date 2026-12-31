# Lightspeed

Lightspeed is a desktop browser with a built-in AI assistant. The current tree ships an Electron shell with tabs, an address bar, back/forward/reload, and real page rendering. The assistant rail is still a placeholder. Later changes add the assistant and a website bridge to a coding IDE.

## Stack

- Electron for the desktop browser shell
- `WebContentsView` for isolated page rendering
- TypeScript across the main process, preload bridge, and renderer chrome
- electron-vite for development and production builds
- ESLint, Vitest, and GitHub Actions for lint, typecheck, and tests

The chrome stays locked down: context isolation, sandboxing, and a narrow preload API. Each tab is a separate page view, so site scripts never share the chrome renderer.

## Requirements

- Node.js 22 or newer
- npm 10 or newer

## Quick start

```powershell
npm install
npm run dev
```

Use the tab strip to open, switch, and close tabs. Type a hostname, URL, or search query in the address bar. Back, forward, and reload follow the active tab.

Other useful commands:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

## Project layout

```
src/main/         Electron main process, tab host, and window creation
src/preload/      Isolated bridge from the chrome to the main process
src/renderer/     Browser chrome UI
src/shared/       App identity, URL handling, IPC channels, and security defaults
tests/            Unit and integration tests for tabs and navigation
docs/             Architecture notes
```

## Roadmap

The architecture note in [docs/architecture.md](docs/architecture.md) describes the later pieces: an assistant that can use a local open-source model or hosted providers, page and UI context for the assistant, and a website connection to a coding IDE.
