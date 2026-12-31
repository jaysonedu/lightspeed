# Architecture

Lightspeed is a desktop browser shell that hosts page content, an assistant panel, and a later website bridge to a coding IDE. The current tree implements the shell, tabs, navigation, and isolated page rendering. The assistant rail is still a placeholder.

## Current shell

The main process creates a single `BrowserWindow` with a locked-down chrome renderer: context isolation, sandboxing, no Node integration, and a CommonJS preload script. Sandboxed Electron preloads cannot use ESM, so the preload build stays on CommonJS even though the rest of the app is TypeScript modules.

The chrome draws the tab strip, navigation toolbar, address bar, page surface, assistant rail, and status bar. The page surface is an empty region. The main process overlays a `WebContentsView` on that region so pages render outside the chrome document.

## Tabs and navigation

Each tab owns a `WebContentsView` with the same security defaults as the chrome. Only the active view is attached to the window. Tab lifecycle, history, and load state live in `TabManager`, which talks to a host interface so the same rules can be tested without launching Electron.

The address bar accepts a full URL, a bare hostname, localhost, or a search query. Dangerous schemes such as `javascript:`, `file:`, and `data:` are rejected. An empty tab loads `lightspeed://newtab`. Back, forward, and reload operate on the active tab. Closing the last tab opens a fresh home tab.

## Later pieces

### Assistant

The assistant rail will become a conversation panel. It will support an open-source local model for offline use and hosted providers when the user configures them. Provider choice, credentials, and model routing belong in the main process, not in page content.

### Page and UI context

When the user asks a question, the assistant will receive selected page context and relevant chrome state: the active tab URL, title, a text snapshot or selection, and which panel has focus. Context collection will be explicit and scoped to the current session.

### Coding IDE connection

A website served or opened by the product will connect the browser to a coding IDE. That bridge will let the assistant and the IDE share workspace context without giving pages direct access to the desktop process.

## Boundaries

- Page content runs in isolated web contents, never with Node privileges.
- The preload bridge stays small and allowlisted.
- Model calls, local inference, and IDE connections stay in the main process or a dedicated helper, behind IPC.
- Secrets for hosted providers stay on disk in the user profile, not in the renderer.
