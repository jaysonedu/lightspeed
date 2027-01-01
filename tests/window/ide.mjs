import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { connectTarget, evaluate, listTargets, waitFor } from './cdp.mjs'
import { freePort, startFakeModelServer, startPageServer } from './servers.mjs'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const root = process.cwd()

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function stopChild(child) {
  if (!child?.pid) {
    return
  }
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
      killer.on('exit', resolve)
      killer.on('error', resolve)
    })
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }
  child.stdout?.destroy()
  child.stderr?.destroy()
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 2000))
  ])
}

async function openTarget(debugPort, match, label) {
  const target = await waitFor(async () => {
    const targets = await listTargets(debugPort)
    return targets.find(
      (item) =>
        typeof item.url === 'string' &&
        item.webSocketDebuggerUrl &&
        match(item)
    )
  }, 20000, label)
  const client = await connectTarget(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  return client
}

async function text(client, selector) {
  return evaluate(client, `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`)
}

async function click(client, selector) {
  await evaluate(
    client,
    `document.querySelector(${JSON.stringify(selector)})?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
  )
}

async function setValue(client, selector, value) {
  await evaluate(
    client,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return;
      element.value = ${JSON.stringify(value)};
      element.dispatchEvent(new Event('input', { bubbles: true }));
    })()`
  )
}

async function run() {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('Build the app before running IDE page checks.')
  }

  const pages = await startPageServer()
  const model = await startFakeModelServer()
  const debugPort = await freePort()
  const userData = mkdtempSync(join(tmpdir(), 'lightspeed-ide-'))
  const child = spawn(
    electronPath,
    [
      '.',
      `--user-data-dir=${userData}`,
      `--remote-debugging-port=${debugPort}`,
      '--disable-gpu',
      '--disable-dev-shm-usage'
    ],
    {
      cwd: root,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        LIGHTSPEED_PROVIDER: 'local',
        LIGHTSPEED_LOCAL_BASE_URL: model.baseUrl,
        LIGHTSPEED_LOCAL_MODEL: 'llama3.2'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )

  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk.toString()
  })
  child.stderr.on('data', (chunk) => {
    output += chunk.toString()
  })

  const failures = []
  let chrome = null
  let companion = null
  const watchdog = setTimeout(() => {
    console.error('IDE page checks timed out.')
    void stopChild(child).finally(() => process.exit(1))
  }, 120000)

  try {
    chrome = await openTarget(
      debugPort,
      (item) => item.type === 'page' && item.url.includes('renderer/index.html'),
      'the Lightspeed chrome window'
    )
    await waitFor(
      () => evaluate(chrome, 'Boolean(window.lightspeed && document.getElementById("ide-connect"))'),
      15000,
      'the chrome IDE controls'
    )
    await waitFor(
      async () => (await evaluate(chrome, 'document.querySelectorAll("#tab-list .tab").length')) === 1,
      15000,
      'the first tab'
    )

    await evaluate(
      chrome,
      `(() => {
        const input = document.getElementById('address-input');
        const form = document.getElementById('address-form');
        input.value = ${JSON.stringify(pages.origin)};
        form.requestSubmit();
      })()`
    )
    await waitFor(async () => (await text(chrome, '#status-page')).includes('Context Page'), 15000, 'the context page')

    await click(chrome, '#ask-page')
    await waitFor(async () => (await text(chrome, '#assistant-context-preview')).includes('Visible heading'), 10000, 'page context before the assistant reply')
    await evaluate(
      chrome,
      `(() => {
        const input = document.getElementById('assistant-input');
        input.value = 'What is on this page?';
        document.getElementById('assistant-form').requestSubmit();
      })()`
    )
    await waitFor(async () => (await text(chrome, '#assistant-messages')).includes('Window reply'), 15000, 'the fake model reply')

    await click(chrome, '#ide-connect')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Waiting for handshake'), 10000, 'the pairing state')
    const pairingToken = (await text(chrome, '#ide-token')).trim()
    assert(pairingToken.length > 0, 'The browser did not show a pairing token.')

    companion = await openTarget(
      debugPort,
      (item) => typeof item.url === 'string' && /\/ide(?:\?|$)/.test(item.url),
      'the IDE companion page'
    )
    await waitFor(
      () => evaluate(companion, 'Boolean(document.getElementById("token") && document.getElementById("connect"))'),
      15000,
      'the companion page controls'
    )
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('waiting'), 10000, 'the companion page to wait for a handshake')

    await setValue(companion, '#token', 'not-the-pairing-token')
    await click(companion, '#connect')
    await waitFor(async () => (await text(companion, '#detail')).toLowerCase().includes('invalid pairing token'), 10000, 'the bad pairing token error')
    assert((await text(chrome, '#ide-status')).includes('Waiting for handshake'), 'A bad pairing token ended the handshake.')

    await setValue(companion, '#token', pairingToken)
    await click(companion, '#connect')
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('connected'), 10000, 'the companion handshake')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Connected'), 10000, 'the browser handshake')

    const tabs = await evaluate(
      chrome,
      '[...document.querySelectorAll("#tab-list .tab")].map((tab) => ({ id: tab.dataset.tabId, title: tab.querySelector(".tab-title")?.textContent ?? "" }))'
    )
    const pageTab = Array.isArray(tabs) ? tabs.find((tab) => String(tab.title).includes('Context Page')) : null
    assert(pageTab?.id, 'The context page tab was missing after the companion page opened.')
    await evaluate(
      chrome,
      `document.querySelector('[data-tab-id="${pageTab.id}"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
    )
    await waitFor(async () => (await text(chrome, '#status-page')).includes('Context Page'), 10000, 'the context page tab')

    await click(chrome, '#ide-send')
    await waitFor(async () => (await text(chrome, '#ide-detail')).includes('Sent the current page context'), 10000, 'the browser to send page context')
    await waitFor(async () => {
      const preview = await text(companion, '#browser-context')
      return preview.includes('Visible heading') && preview.includes('Window reply')
    }, 10000, 'page context and the assistant reply on the companion page')
    const browserContext = await text(companion, '#browser-context')
    assert(browserContext.includes('Selectable sentence'), 'The companion page did not receive the selected page text.')
    assert(!browserContext.includes('hunter2'), 'The companion page received a form password.')

    const sessionToken = await evaluate(companion, `sessionStorage.getItem('lightspeed.ide.session') || ''`)
    assert(typeof sessionToken === 'string' && sessionToken.length > 0, 'The companion page did not keep the session token.')
    await evaluate(companion, `sessionStorage.setItem('lightspeed.ide.session', 'not-the-session-token')`)
    await setValue(companion, '#workspace', 'should-not-arrive')
    await click(companion, '#send-ide')
    await waitFor(async () => (await text(companion, '#detail')).toLowerCase().includes('invalid session token'), 10000, 'the bad session token error')
    assert(!(await text(chrome, '#ide-context')).includes('should-not-arrive'), 'A bad session token published IDE context.')
    await evaluate(
      companion,
      `sessionStorage.setItem('lightspeed.ide.session', ${JSON.stringify(sessionToken)})`
    )

    await setValue(companion, '#workspace', 'lightspeed-workspace')
    await setValue(companion, '#file', 'src/main/ide/bridge.ts')
    await setValue(companion, '#selection', 'publishBrowserPayload')
    await setValue(companion, '#notes', 'Companion page check')
    await click(companion, '#send-ide')
    await waitFor(async () => (await text(companion, '#detail')).includes('IDE context sent'), 10000, 'the companion page to send IDE context')
    await waitFor(async () => {
      const context = await text(chrome, '#ide-context')
      return (
        context.includes('lightspeed-workspace') &&
        context.includes('src/main/ide/bridge.ts') &&
        context.includes('publishBrowserPayload') &&
        context.includes('Companion page check')
      )
    }, 10000, 'IDE context in the browser')

    await click(companion, '#disconnect')
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('disconnected'), 10000, 'the companion disconnect')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Disconnected'), 10000, 'the browser to notice the companion disconnect')

    await click(chrome, '#ide-connect')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Waiting for handshake'), 10000, 'a second pairing state')
    const secondToken = (await text(chrome, '#ide-token')).trim()
    assert(secondToken.length > 0 && secondToken !== pairingToken, 'The second pairing token was missing.')
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('waiting'), 10000, 'the companion page to wait again')
    await setValue(companion, '#token', secondToken)
    await click(companion, '#connect')
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('connected'), 10000, 'the second companion handshake')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Connected'), 10000, 'the second browser handshake')

    await click(chrome, '#ide-disconnect')
    await waitFor(async () => (await text(chrome, '#ide-status')).includes('Disconnected'), 10000, 'the browser disconnect')
    await waitFor(async () => (await text(companion, '#status')).toLowerCase().includes('disconnected'), 10000, 'the companion page to notice the browser disconnect')

    console.log('IDE page checks passed.')
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error))
    if (output.trim()) {
      failures.push(output.trim())
    }
  } finally {
    clearTimeout(watchdog)
    companion?.close()
    chrome?.close()
    await stopChild(child)
    await pages.close()
    await model.close()
  }

  if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exitCode = 1
  }
}

await run()
