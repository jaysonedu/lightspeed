# Lightspeed

Lightspeed is a desktop browser with a built-in AI assistant. The current tree ships an Electron shell with tabs, navigation, real page rendering, a chat panel, explicit page or chrome context, and a local website bridge to a coding IDE. The assistant can use a local OpenAI-compatible model such as Ollama, or a hosted provider configured on the machine.

## Stack

- Electron for the desktop browser shell
- `WebContentsView` for isolated page rendering
- TypeScript across the main process, preload bridge, and renderer chrome
- electron-vite for development and production builds
- ESLint, Vitest, and GitHub Actions for lint, typecheck, and tests

The chrome stays locked down: context isolation, sandboxing, and a narrow preload API. Each tab is a separate page view, so site scripts never share the chrome renderer. Model calls stay in the main process.

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- Optional: a local OpenAI-compatible server such as Ollama at `http://127.0.0.1:11434/v1`

## Quick start

```powershell
npm install
npm run dev
```

Use the tab strip to open, switch, and close tabs. Type a hostname, URL, or search query in the address bar. The assistant panel chats with the local model by default. Open Settings to point at another local endpoint or to add a hosted key. Keys stay in the user profile, not in the repository.

Ask about page attaches the current title, URL, selection, and visible text. Right-click a chrome control, or focus it and press Shift+F10, to ask about that control. The assistant panel shows the redacted context before it is sent. Password fields and secret-looking values are removed from that snapshot.

Connect in the assistant panel starts a loopback IDE bridge and opens the companion page. Complete the handshake with the pairing token shown in the panel, then send the current page context and assistant reply. The IDE can post workspace context back. The protocol is documented in [docs/ide-bridge.md](docs/ide-bridge.md).

Copy `.env.example` if you prefer environment overrides.

Other useful commands:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

## Project layout

```
src/main/         Electron main process, tabs, and assistant providers
src/preload/      Isolated bridge from the chrome to the main process
src/renderer/     Browser chrome and assistant UI
src/shared/       App identity, URL handling, IPC channels, and security defaults
tests/            Unit and integration tests
docs/             Architecture notes
```

## Roadmap

The architecture note in [docs/architecture.md](docs/architecture.md) describes page and chrome context and the IDE bridge.
