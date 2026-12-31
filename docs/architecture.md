# Architecture

Lightspeed is a desktop browser shell that will later host page content, an assistant panel, and a website bridge to a coding IDE. The current tree implements only the shell, the chrome layout, and the project tooling.

## Current shell

The main process creates a single `BrowserWindow` with a locked-down renderer: context isolation, sandboxing, no Node integration, and a CommonJS preload script that exposes a small `window.lightspeed` API. Sandboxed Electron preloads cannot use ESM, so the preload build stays on CommonJS even though the rest of the app is TypeScript modules. The renderer draws the chrome: a toolbar, a page surface, an assistant rail, and a status bar.

Those regions are placeholders. They mark where later features will attach. They do not yet load arbitrary websites, switch tabs, or talk to a model.

## Later pieces

### Tabs and navigation

The page surface will host one or more browser tabs. Navigation will cover the usual address bar, back, forward, reload, and tab lifecycle. Each tab will be a separate web contents instance so page scripts stay out of the chrome.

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
