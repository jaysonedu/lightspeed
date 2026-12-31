# Architecture

Lightspeed is a desktop browser shell that hosts page content, an assistant panel, and a later website bridge to a coding IDE. The current tree implements the shell, tabs, navigation, isolated page rendering, a working assistant chat, and explicit page or chrome context for that assistant.

## Current shell

The main process creates a single `BrowserWindow` with a locked-down chrome renderer: context isolation, sandboxing, no Node integration, and a CommonJS preload script. Sandboxed Electron preloads cannot use ESM, so the preload build stays on CommonJS even though the rest of the app is TypeScript modules.

The chrome draws the tab strip, navigation toolbar, address bar, page surface, assistant rail, and status bar. The page surface is an empty region. The main process overlays a `WebContentsView` on that region so pages render outside the chrome document.

## Tabs and navigation

Each tab owns a `WebContentsView` with the same security defaults as the chrome. Only the active view is attached to the window. Tab lifecycle, history, and load state live in `TabManager`, which talks to a host interface so the same rules can be tested without launching Electron.

The address bar accepts a full URL, a bare hostname, localhost, or a search query. Dangerous schemes such as `javascript:`, `file:`, and `data:` are rejected. An empty tab loads `lightspeed://newtab`. Back, forward, and reload operate on the active tab. Closing the last tab opens a fresh home tab.

## Assistant

The assistant rail is a chat panel. `ChatSession` owns the conversation, streaming state, and cancellation. Providers implement a small interface: list models and stream chat tokens.

The default provider is a local OpenAI-compatible endpoint, which is enough to use the app with an open-source model such as Ollama. A hosted provider can be selected after an API key is saved in the user profile or supplied through the environment. Public assistant state never includes the key. Unit tests use a fake provider and a fake `fetch`, so they do not touch the network.

## Page and chrome context

Context is collected only after an explicit action: Ask about page, or Ask the assistant about this on a chrome control. The main process reads the active tab through the tab host, redacts password fields and secret-looking values, applies size limits, and returns a preview. The chrome shows that preview before the next message is sent. On send, the main process collects the same context again so the renderer cannot inject an unredacted payload.

A failed or cross-origin page read becomes an error in the preview. An empty page is reported as having no visible text. The coding IDE connection is not part of this change.

## Later pieces

### Coding IDE connection

A website served or opened by the product will connect the browser to a coding IDE. That bridge will let the assistant and the IDE share workspace context without giving pages direct access to the desktop process.

## Boundaries

- Page content runs in isolated web contents, never with Node privileges.
- The preload bridge stays small and allowlisted.
- Model calls, local inference, and IDE connections stay in the main process or a dedicated helper, behind IPC.
- Secrets for hosted providers stay on disk in the user profile, not in the renderer or the repository.
