# Architecture

Lightspeed is a desktop browser shell that hosts page content, an assistant panel, and a website bridge to a coding IDE. The current tree implements the shell, tabs, navigation, isolated page rendering, a working assistant chat, explicit page or chrome context, history, bookmarks, downloads, and the local IDE bridge.

## Current shell

The main process creates a single `BrowserWindow` with a locked-down chrome renderer: context isolation, sandboxing, no Node integration, and a CommonJS preload script. Sandboxed Electron preloads cannot use ESM, so the preload build stays on CommonJS even though the rest of the app is TypeScript modules.

The chrome draws the tab strip, navigation toolbar, address bar, page surface, assistant rail, and status bar. The page surface is an empty region. The main process overlays a `WebContentsView` on that region so pages render outside the chrome document.

## Tabs and navigation

Each tab owns a `WebContentsView` with the same security defaults as the chrome. Only the active view is attached to the window. Tab lifecycle, history, and load state live in `TabManager`, which talks to a host interface so the same rules can be tested without launching Electron.

The address bar accepts a full URL, a bare hostname, localhost, or a search query. Dangerous schemes such as `javascript:`, `file:`, and `data:` are rejected. An empty tab loads `lightspeed://newtab`. Back, forward, and reload operate on the active tab. Closing the last tab opens a fresh home tab.

## Assistant

The assistant rail is a chat panel. `ChatSession` owns the conversation, streaming state, and cancellation. Providers implement a small interface: list models and stream chat tokens.

The default provider is a local OpenAI-compatible endpoint, which is enough to use the app with an open-source model such as Ollama. A hosted provider can be selected after an API key is saved in the user profile or supplied through the environment. Public assistant state never includes the key. `AssistantConfigStore` writes the key only as ciphertext from Electron `safeStorage`, migrates older plain-text keys, and keeps the key in memory when secure storage is missing. The exact key is scrubbed from context, provider errors, and streamed replies. Unit tests use a fake provider and a fake `fetch`, so they do not touch the network.

## Session memory

`SessionTracker` watches tab changes and records them in `SessionMemory`, an in-memory store capped at 60 pages, 150 events, and 12,000 characters per page. Pages are read in an isolated world that skips form controls and editable regions. For each question without explicit context, the current page is read again and about 3,600 characters of context are built: the current page, other tabs, recent activity, and page chunks ranked with BM25. The data is fenced as untrusted, sent with a system prompt on the current turn only, and earlier turns are trimmed to fit a small context window. Explicitly attached context replaces it.

Only one Lightspeed instance runs per profile. A second launch focuses the open window.

## Page and chrome context

Explicit context is collected after an action: Ask about page, or Ask the assistant about this on a chrome control. The main process reads the active tab through the tab host, redacts password fields and secret-looking values, applies size limits, and returns a preview. The chrome shows that preview before the next message is sent. On send, the main process collects the same context again so the renderer cannot inject an unredacted payload.

A failed or cross-origin page read becomes an error in the preview. An empty page is reported as having no visible text.

## History and bookmarks

Finished http and https visits are stored in the local user profile with title, URL, and time. The History view can search, reopen, and clear those visits. Bookmarks can be saved from the current page, listed, reopened, and removed. The new tab page is not recorded. Secret-looking query values are redacted in the history and bookmark lists and when those chrome controls are sent to the assistant.

## Downloads

Page downloads on the default session are saved without a prompt. The chrome shows progress and status, and the Downloads view can open a finished file, show it in its folder, or cancel a download that is still running. The list is stored in the local user profile. Clearing finished downloads removes list entries only. Secret-looking query values are redacted in that view and in assistant screen context.

The main process decides whether opening a download needs confirmation. It checks the listed name and the saved path against a list of Windows, Unix, and macOS executable, script, installer, shortcut, disk image, and macro-enabled types, after normalizing case and trailing dots or spaces. The final extension decides, and names with hidden characters or NTFS stream syntax also count as risky. Executable headers and the Unix execute bit count too. A native dialog defaults to Cancel, and the file is checked again after confirmation. Only regular files inside the download folder can be opened. Show in folder skips this check.

## Coding IDE connection

Connect starts a loopback HTTP bridge and opens the companion page at `/ide`. The IDE or companion page completes a documented handshake with a runtime pairing token, then uses a session token. The browser can send redacted page context and the last assistant reply. The IDE can post workspace context back. The bridge redacts that context before clipping or storing it. When the user includes it in a question, the main process builds a size-limited block marked as untrusted data, prefixes every line so the content cannot close the block, and holds the previewed snapshot under a one-time review id. Sending releases that exact snapshot only while the same IDE session still has the same context. Bad tokens, disconnects, pairing timeouts, session timeouts, and request timeouts are rejected. The handshake is documented in [ide-bridge.md](ide-bridge.md). Unit tests cover the shell, assistant, context capture, and bridge without launching Electron or calling a live model. A separate CI job runs the built app against a small open-source model served by Ollama.

## Boundaries

- Page content runs in isolated web contents, never with Node privileges.
- The preload bridge stays small and allowlisted.
- Model calls, local inference, and IDE connections stay in the main process or a dedicated helper, behind IPC.
- Secrets for hosted providers stay encrypted in the user profile, or in memory only, and never in the renderer or the repository.
