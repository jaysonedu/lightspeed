export const COMPANION_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'" />
    <title>Lightspeed IDE Bridge</title>
    <style>
      :root { color-scheme: dark; }
      html, body { margin: 0; min-height: 100%; background: #0f1419; color: #e8eef5; font-family: "Segoe UI", "Helvetica Neue", sans-serif; }
      main { max-width: 760px; margin: 0 auto; padding: 32px 24px 48px; }
      h1 { margin: 0 0 8px; font-size: 28px; }
      p, li { color: #93a0b0; line-height: 1.5; }
      section { margin-top: 20px; padding: 16px; border: 1px solid #2a3441; border-radius: 12px; background: #171d25; }
      label { display: grid; gap: 6px; margin-top: 10px; color: #93a0b0; font-size: 13px; }
      input, textarea { width: 100%; box-sizing: border-box; border: 1px solid #2a3441; border-radius: 8px; background: #10161d; color: #e8eef5; padding: 8px 10px; font: inherit; }
      textarea { min-height: 88px; resize: vertical; }
      .row { display: flex; gap: 8px; margin-top: 12px; }
      button { height: 34px; padding: 0 12px; border-radius: 8px; border: 1px solid #2a3441; background: #1e2630; color: #e8eef5; cursor: pointer; }
      button.primary { border: 0; background: #4da3ff; color: #081018; font-weight: 600; }
      pre { white-space: pre-wrap; background: #10161d; padding: 12px; border-radius: 8px; min-height: 72px; }
      #status { color: #e8eef5; }
    </style>
  </head>
  <body>
    <main>
      <h1>Lightspeed IDE Bridge</h1>
      <p>This local page is the website a coding IDE or its web UI can use to connect to Lightspeed.</p>
      <section>
        <strong id="status">Disconnected</strong>
        <p id="detail">Start a connection from the Lightspeed assistant panel, then complete the handshake here.</p>
        <label>Pairing token <input id="token" autocomplete="off" spellcheck="false" /></label>
        <label>Client name <input id="client" value="companion" spellcheck="false" /></label>
        <div class="row">
          <button id="connect" class="primary" type="button">Connect</button>
          <button id="disconnect" type="button">Disconnect</button>
        </div>
      </section>
      <section>
        <h2>Browser context</h2>
        <pre id="browser-context">No browser context has been sent yet.</pre>
      </section>
      <section>
        <h2>IDE context</h2>
        <label>Workspace <input id="workspace" /></label>
        <label>File <input id="file" /></label>
        <label>Selection <textarea id="selection"></textarea></label>
        <label>Notes <textarea id="notes"></textarea></label>
        <div class="row">
          <button id="send-ide" class="primary" type="button">Send IDE context</button>
        </div>
      </section>
    </main>
    <script src="/ide.js"></script>
  </body>
</html>
`

export const COMPANION_JS = `const statusEl = document.getElementById('status');
const detailEl = document.getElementById('detail');
const tokenEl = document.getElementById('token');
const clientEl = document.getElementById('client');
const browserEl = document.getElementById('browser-context');

function sessionToken() {
  return sessionStorage.getItem('lightspeed.ide.session') || '';
}

function setSession(token) {
  if (token) sessionStorage.setItem('lightspeed.ide.session', token);
  else sessionStorage.removeItem('lightspeed.ide.session');
}

async function request(path, options = {}) {
  const headers = Object.assign({ 'content-type': 'application/json' }, options.headers || {});
  const token = sessionToken();
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(path, Object.assign({}, options, { headers }));
  const body = await response.json().catch(() => ({ error: 'The bridge returned an unreadable response.' }));
  if (!response.ok) throw new Error(body.error || 'The IDE bridge request failed.');
  return body;
}

async function refresh() {
  const status = await request('/v1/status', { method: 'GET', headers: { 'content-type': 'application/json' } });
  statusEl.textContent = status.status;
  if (status.status === 'waiting') {
    detailEl.textContent = 'Enter the pairing token shown in Lightspeed, then connect.';
  } else if (status.status === 'connected') {
    detailEl.textContent = 'Connected as ' + (status.clientName || 'ide') + '.';
    if (sessionToken()) {
      const payload = await request('/v1/browser', { method: 'GET' });
      browserEl.textContent = payload && payload.preview
        ? payload.preview + (payload.assistantReply ? '\\n\\nAssistant reply:\\n' + payload.assistantReply : '')
        : 'No browser context has been sent yet.';
    }
  } else {
    detailEl.textContent = status.error || 'Start a connection from the Lightspeed assistant panel.';
  }
}

document.getElementById('connect').addEventListener('click', async () => {
  try {
    const result = await request('/v1/handshake', {
      method: 'POST',
      body: JSON.stringify({ protocol: 'lightspeed-ide/1', token: tokenEl.value.trim(), client: clientEl.value.trim() || 'companion' })
    });
    setSession(result.sessionToken);
    tokenEl.value = '';
    await refresh();
  } catch (error) {
    detailEl.textContent = error instanceof Error ? error.message : 'The handshake failed.';
  }
});

document.getElementById('disconnect').addEventListener('click', async () => {
  try {
    if (sessionToken()) {
      await request('/v1/disconnect', { method: 'POST', body: JSON.stringify({}) });
    }
    setSession('');
    await refresh();
  } catch (error) {
    setSession('');
    detailEl.textContent = error instanceof Error ? error.message : 'Disconnect failed.';
  }
});

document.getElementById('send-ide').addEventListener('click', async () => {
  try {
    await request('/v1/ide-context', {
      method: 'POST',
      body: JSON.stringify({
        workspace: document.getElementById('workspace').value,
        file: document.getElementById('file').value,
        selection: document.getElementById('selection').value,
        notes: document.getElementById('notes').value
      })
    });
    detailEl.textContent = 'IDE context sent to the browser.';
  } catch (error) {
    detailEl.textContent = error instanceof Error ? error.message : 'IDE context could not be sent.';
  }
});

refresh().catch((error) => {
  detailEl.textContent = error instanceof Error ? error.message : 'The bridge is unavailable.';
});
setInterval(() => { refresh().catch(() => undefined); }, 2000);
`
