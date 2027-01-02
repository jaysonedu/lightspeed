# Lightspeed

Lightspeed is a desktop browser with a built-in AI assistant and a local website bridge to a coding IDE. The app ships an Electron shell with tabs, navigation, real page rendering, a chat panel, and explicit page or chrome context. The assistant can use a local OpenAI-compatible model such as Ollama, or a hosted provider configured on the machine.

## Stack

- Electron for the desktop browser shell
- `WebContentsView` for isolated page rendering
- TypeScript across the main process, preload bridge, and renderer chrome
- electron-vite for development and production builds
- ESLint, Vitest, and GitHub Actions for lint, typecheck, and tests

The chrome stays locked down: context isolation, sandboxing, and a narrow preload API. Each tab is a separate page view, so site scripts never share the chrome renderer. Model calls and the IDE bridge stay in the main process.

## Requirements

- Node.js 22 or newer. CI runs on Node.js 24.
- npm 10 or newer
- Optional: a local OpenAI-compatible server such as Ollama

## Quick start

```powershell
npm install
npm run dev
```

Use the tab strip to open, switch, and close tabs. Type a hostname, URL, or search query in the address bar.

## Local open-source model

The assistant talks to a local OpenAI-compatible endpoint. The default is Ollama at `http://127.0.0.1:11434/v1` with model `llama3.2`.

```powershell
ollama pull llama3.2
ollama serve
npm run dev
```

Leave the provider on **Local model**. Open Settings only if the endpoint or model name is different. A hosted provider is optional: add a key in Settings or through the environment. A key saved in Settings is encrypted with the operating system's secure storage before it is written to the user profile, and a plain-text key from an earlier version is migrated on startup. If secure storage is unavailable, such as on Linux without a keyring, the key is kept in memory until Lightspeed closes and is never written in plain text. A key from `LIGHTSPEED_HOSTED_API_KEY` is not saved to disk.

Copy `.env.example` if you prefer environment overrides.

## Session memory

While session memory is on, every question you ask comes with the current page and the parts of this browsing session that relate to it. You can ask "what website am i currently on" or about a page you read earlier without attaching anything. Open **Session context used** under a message to see what was sent.

Lightspeed remembers visited pages and their text, open tabs, back, forward, and reload, tab changes, web searches, selected text, downloads, and bookmarks. This stays in memory and ends when the window closes. Form fields and editable areas are never read, pages with a password or payment field contribute only their title and address, URL query strings are dropped, and secrets are redacted.

**Pause** stops recording and sharing. **Clear** forgets the session, and pages already open stay excluded until you navigate. Clearing history also clears session memory. Memory is on by default for a local model and off for a hosted provider, and that choice is remembered.

## Page and chrome context

Ask about page attaches the current title, URL, selection, and visible text. Right-click a chrome control, or focus it and press Shift+F10, to ask about that control. The assistant panel shows the redacted context before it is sent. Password fields and secret-looking values are removed from that snapshot.

## Coding IDE companion page

1. Start Lightspeed.
2. Click **Connect** in the Coding IDE panel. The app starts a loopback bridge and opens the companion page.
3. Copy the pairing token shown in the panel.
4. On the companion page, paste the token and click **Connect**.
5. Click **Send page and reply** to publish the current redacted page context and the last assistant reply.
6. On the companion page, send workspace, file, selection, and notes back to the browser.
7. Click **Ask about IDE context** to attach that context to your next question. Click **Add page context** in the preview, or **Ask about page**, to include the current page too.

IDE context is sent only when you choose to include it, and the preview shows exactly what will be sent. Lightspeed redacts secrets such as quoted assignments, env file values, credentials in URLs, known token formats, and private key blocks, limits the size, and marks the content as untrusted data. If the IDE changes its context before you send, refresh and review the preview. If it disconnects, cancel the preview. Redaction is pattern based, so check the preview for anything sensitive.

An IDE or its web UI can use the same local routes. The handshake, session token, and failure codes are documented in [docs/ide-bridge.md](docs/ide-bridge.md). Pairing tokens and session tokens are created at runtime and are not stored in the repository.

## History and bookmarks

History records each finished http or https visit with the page title, URL, and time. Open **History** to search, reopen, or clear those visits. Use the star button to bookmark the current page, then open **Bookmarks** to search, reopen, or remove a saved page. Both lists stay in the local user profile. Secret-looking query values are redacted in those lists and in assistant screen context.

## Downloads

When a page starts a download, Lightspeed saves the file and shows progress in the status bar and in **Downloads**. Open a finished file, show it in its folder, or cancel a download that is still in progress. Before opening an executable, script, installer, or other risky file, Lightspeed asks you to confirm. Showing a risky file in its folder needs no confirmation. The download list stays in the local user profile. **Clear finished** removes completed, cancelled, and interrupted items from that list and leaves the files on disk. Secret-looking query values are redacted in the downloads view and in assistant screen context. Files are saved under the system Downloads folder, in `Lightspeed`, unless `LIGHTSPEED_DOWNLOAD_DIR` is set.

## Windows package

```powershell
npm install
npm run package
```

`npm run package` builds the app and writes an unsigned Windows installer to `release/Lightspeed-Setup-0.1.0.exe`. The unpacked app is `release/win-unpacked/Lightspeed.exe`. If that unpacked folder is locked, the command writes a fresh unpacked app under `release/` and still copies the installer to the same path. This machine has no code-signing certificate configured, so the package is not signed. Windows may warn before the installer or the app opens. The package is not published as a GitHub release. CI builds the same installer on Windows and keeps it as a workflow artifact.

## Other commands

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run package
npm run test:window
npm run test:ide
npm run test:library
npm run test:downloads
npm run test:layout
npm run test:secrets
npm run test:download-safety
npm run test:ide-context
npm run test:session-memory
npm run test:live-model
```

`npm run test:window`, `npm run test:ide`, `npm run test:library`, `npm run test:downloads`, `npm run test:layout`, `npm run test:secrets`, `npm run test:download-safety`, `npm run test:ide-context`, and `npm run test:session-memory` need a build first. The window tests launch the real desktop window, drive tabs, navigation, and the assistant panel, and talk to a fake local model. The IDE page checks open the companion page in that window and cover the handshake, page context, the assistant reply, IDE context, bad tokens, and disconnect. The library window tests cover empty history and bookmarks, search, reopen, clear, and redacted screen context. The download window tests cover an empty list, progress, cancel, open, show in folder, and clearing finished items without deleting files. The layout window tests confirm the chat, input, and Send button stay on screen at the default and minimum window sizes. The secret storage window tests cover key migration, saving, restart, clearing, and leak checks. The download safety window tests cover cancelling and confirming risky files, with file opening stubbed out. The IDE context window tests cover previewing, combining, redacting, and sending IDE context, and blocking stale context. The session memory window tests cover automatic context, retrieval, redaction, pause, clear, and single-instance startup. `npm run test:live-model` checks a local open-source model when one is already running and skips cleanly when none is installed.

### Live model check in CI

The **Live model (Ollama)** job in `.github/workflows/ci.yml` runs `qwen2.5:1.5b` (Apache 2.0, about 1 GB) on CPU with Ollama 0.40.26. The Ollama archive and the model weights are pinned by SHA-256, and the model is cached between runs. To upgrade, change the version or model together with its digest.

The job sets `LIGHTSPEED_REQUIRE_LIVE_MODEL=1`, so a missing server or model fails the check. In that mode the check needs a build and drives the real app. It confirms that the model is listed, that a reply arrives in several streamed chunks, and that an answer uses a fact found only on a test page. Matching ignores case and wording, and the check tries a second question if the first answer misses. It also asks about the current page and an earlier page with no context attached. Each reply is logged. `LIGHTSPEED_LOCAL_MODEL` selects the model and `LIGHTSPEED_LIVE_MODEL_TIMEOUT_MS` limits each reply.

## Project layout

```
src/main/         Electron main process, tabs, assistant, history, bookmarks, downloads, and IDE bridge
src/preload/      Isolated bridge from the chrome to the main process
src/renderer/     Browser chrome and assistant UI
src/shared/       App identity, URL handling, IPC channels, and security defaults
tests/            Unit, integration, window, and end-to-end style tests
docs/             Architecture notes and the IDE bridge protocol
```

## Architecture

The architecture note in [docs/architecture.md](docs/architecture.md) describes the shell, assistant, page context, downloads, and IDE bridge.
