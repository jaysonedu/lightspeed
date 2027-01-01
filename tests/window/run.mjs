import { spawn } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { connectTarget, evaluate, listTargets, waitFor } from './cdp.mjs'
import { freePort, startFakeModelServer, startPageServer } from './servers.mjs'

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

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const root = process.cwd()

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function chromeClient(debugPort) {
  const target = await waitFor(async () => {
    const targets = await listTargets(debugPort)
    return targets.find(
      (item) =>
        item.type === 'page' &&
        typeof item.url === 'string' &&
        item.url.includes('renderer/index.html') &&
        item.webSocketDebuggerUrl
    )
  }, 20000, 'the Lightspeed chrome window')
  const client = await connectTarget(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await waitFor(
    () => evaluate(client, 'Boolean(window.lightspeed && document.getElementById("address-input"))'),
    15000,
    'the chrome preload bridge'
  )
  return client
}

async function text(client, selector) {
  return evaluate(client, `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`)
}

async function value(client, selector) {
  return evaluate(client, `document.querySelector(${JSON.stringify(selector)})?.value ?? ''`)
}

async function click(client, selector) {
  await evaluate(
    client,
    `document.querySelector(${JSON.stringify(selector)})?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
  )
}

async function navigate(client, url) {
  await evaluate(
    client,
    `(() => {
      const input = document.getElementById('address-input');
      const form = document.getElementById('address-form');
      input.value = ${JSON.stringify(url)};
      form.requestSubmit();
    })()`
  )
}

async function tabCount(client) {
  return evaluate(client, 'document.querySelectorAll("#tab-list .tab").length')
}

async function run() {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('Build the app before running window tests.')
  }

  const pages = await startPageServer()
  const model = await startFakeModelServer()
  const debugPort = await freePort()
  const userData = mkdtempSync(join(tmpdir(), 'lightspeed-window-'))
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
  const watchdog = setTimeout(() => {
    console.error('Window tests timed out.')
    void stopChild(child).finally(() => process.exit(1))
  }, 90000)

  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk.toString()
  })
  child.stderr.on('data', (chunk) => {
    output += chunk.toString()
  })

  const failures = []
  let client = null

  try {
    client = await chromeClient(debugPort)

    await waitFor(async () => (await tabCount(client)) === 1, 15000, 'the first tab')
    assert((await text(client, '#status-page')).includes('New Tab') || (await text(client, '.tab-title')).includes('New Tab'), 'The home tab did not open.')

    await click(client, '#new-tab')
    await waitFor(async () => (await tabCount(client)) === 2, 10000, 'a second tab')

    await navigate(client, pages.origin)
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 15000, 'the context page title')
    await waitFor(async () => (await value(client, '#address-input')).startsWith(pages.origin), 5000, 'the address bar URL')

    await waitFor(async () => (await evaluate(client, 'document.getElementById("go-back").disabled')) === false, 5000, 'Back to enable after navigation')
    await click(client, '#go-back')
    await waitFor(async () => (await text(client, '#status-page')).includes('New Tab'), 10000, 'the home tab after Back')
    await click(client, '#go-forward')
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the context page after Forward')
    await click(client, '#reload')
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the context page after Reload')

    await navigate(client, `${pages.origin}/second`)
    await waitFor(async () => (await text(client, '#status-page')).includes('Second Page'), 10000, 'the second page')

    const tabs = await evaluate(
      client,
      '[...document.querySelectorAll("#tab-list .tab")].map((tab) => tab.dataset.tabId)'
    )
    assert(Array.isArray(tabs) && tabs.length === 2, 'Expected two open tabs.')
    await evaluate(
      client,
      `document.querySelector('[data-tab-id="${tabs[0]}"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
    )
    await waitFor(async () => (await evaluate(client, 'document.querySelector(".tab.active")?.dataset.tabId')) === tabs[0], 5000, 'the first tab to activate')

    await click(client, '#ask-page')
    await waitFor(async () => {
      const previewHidden = await evaluate(client, 'document.getElementById("assistant-context").hidden')
      const preview = await text(client, '#assistant-context-preview')
      return previewHidden === false && preview.length > 0
    }, 10000, 'the context preview')
    const preview = await text(client, '#assistant-context-preview')
    assert(preview.includes('Context Page') || preview.includes('New Tab') || preview.includes('Visible heading'), `Unexpected context preview: ${preview}`)
    assert(!preview.includes('hunter2'), 'The context preview leaked a form password.')

    await evaluate(
      client,
      `document.querySelector('[data-tab-id="${tabs[1]}"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
    )
    await navigate(client, pages.origin)
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the context page on the second tab')
    await click(client, '#ask-page')
    await waitFor(async () => (await text(client, '#assistant-context-preview')).includes('Visible heading'), 10000, 'page text in the context preview')
    const pagePreview = await text(client, '#assistant-context-preview')
    assert(pagePreview.includes('Selectable sentence'), 'Selected text was missing from the preview.')
    assert(!pagePreview.includes('hunter2'), 'The page preview leaked a form password.')

    await evaluate(
      client,
      `(() => {
        const input = document.getElementById('assistant-input');
        input.value = 'What is on this page?';
        document.getElementById('assistant-form').requestSubmit();
      })()`
    )
    await waitFor(async () => (await text(client, '#assistant-messages')).includes('Window reply'), 15000, 'the fake model reply')
    const chatRequest = model.requests.find((item) => item.url.endsWith('/chat/completions'))
    assert(chatRequest, 'The assistant never called the fake local model.')
    assert(chatRequest.body.includes('Visible heading'), 'The assistant request did not include page context.')
    assert(!chatRequest.body.includes('hunter2'), 'The assistant request leaked a form password.')

    await evaluate(
      client,
      `document.querySelector('[data-close-tab="${tabs[0]}"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
    )
    await waitFor(async () => (await tabCount(client)) === 1, 10000, 'the remaining tab after close')

    console.log('Window tests passed.')
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error))
    if (output.trim()) {
      failures.push(output.trim())
    }
  } finally {
    clearTimeout(watchdog)
    client?.close()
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
