import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { connectTarget, evaluate, listTargets, waitFor } from './cdp.mjs'
import { freePort, startPageServer } from './servers.mjs'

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
    () => evaluate(client, 'Boolean(window.lightspeed && document.getElementById("open-history"))'),
    15000,
    'the history controls'
  )
  await waitFor(async () => (await evaluate(client, 'document.querySelectorAll("#tab-list .tab").length')) === 1, 15000, 'the first tab')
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

async function setSearch(client, value) {
  await evaluate(
    client,
    `(() => {
      const input = document.getElementById('library-search');
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`
  )
}

async function run() {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('Build the app before running history and bookmark window tests.')
  }

  const pages = await startPageServer()
  const debugPort = await freePort()
  const userData = mkdtempSync(join(tmpdir(), 'lightspeed-library-'))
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
      env: { ...process.env },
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
  let client = null
  const watchdog = setTimeout(() => {
    console.error('History and bookmark window tests timed out.')
    void stopChild(child).finally(() => process.exit(1))
  }, 120000)

  try {
    client = await chromeClient(debugPort)

    await click(client, '#open-history')
    await waitFor(async () => (await text(client, '#library-empty')) === 'No history yet.', 10000, 'the empty history view')
    await click(client, '#open-bookmarks')
    await waitFor(async () => (await text(client, '#library-empty')) === 'No bookmarks yet.', 10000, 'the empty bookmarks view')
    await click(client, '#library-close')

    await navigate(client, pages.origin)
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 15000, 'the context page')

    await click(client, '#open-history')
    await waitFor(async () => (await text(client, '#library-list')).includes('Context Page'), 10000, 'the context page in history')
    await setSearch(client, 'missing-page')
    await waitFor(async () => (await text(client, '#library-empty')) === 'No matches.', 10000, 'an empty history search')
    await setSearch(client, 'Context')
    await waitFor(async () => (await text(client, '#library-list')).includes('Context Page'), 10000, 'a history search match')

    await navigate(client, `${pages.origin}/second`)
    await click(client, '#library-close')
    await waitFor(async () => (await text(client, '#status-page')).includes('Second Page'), 10000, 'the second page')
    await click(client, '#open-history')
    await waitFor(async () => (await text(client, '#library-list')).includes('Context Page'), 10000, 'history after the second visit')
    await evaluate(
      client,
      `[...document.querySelectorAll('[data-open-library]')].find((item) => item.textContent.includes('Context Page'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }))`
    )
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the history entry to reopen')

    await click(client, '#bookmark-page')
    await waitFor(async () => (await evaluate(client, 'document.getElementById("bookmark-page").getAttribute("aria-pressed")')) === 'true', 10000, 'the current page to be bookmarked')
    await click(client, '#open-bookmarks')
    await waitFor(async () => (await text(client, '#library-list')).includes('Context Page'), 10000, 'the saved bookmark')
    await click(client, '#library-close')
    await navigate(client, `${pages.origin}/second`)
    await waitFor(async () => (await text(client, '#status-page')).includes('Second Page'), 10000, 'leaving the bookmarked page')
    await click(client, '#open-bookmarks')
    await waitFor(async () => (await text(client, '#library-list')).includes('Context Page'), 10000, 'the bookmark list before reopen')
    await click(client, '[data-open-library]')
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the bookmark to reopen')

    await click(client, '#open-bookmarks')
    await click(client, '[data-remove-bookmark]')
    await waitFor(async () => (await text(client, '#library-empty')) === 'No bookmarks yet.', 10000, 'the bookmark list after removal')

    const secretUrl = `${pages.origin}/?token=super-secret-token`
    await click(client, '#library-close')
    await navigate(client, secretUrl)
    await waitFor(async () => (await text(client, '#status-page')).includes('Context Page'), 10000, 'the page with a token query')
    await click(client, '#open-history')
    await waitFor(async () => (await text(client, '#library-list')).includes('[redacted]'), 10000, 'the redacted history URL')
    assert(!(await text(client, '#library-list')).includes('super-secret-token'), 'History showed a secret query value.')
    await evaluate(
      client,
      `document.querySelector('.library-item')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 48, clientY: 160 }))`
    )
    await waitFor(async () => (await evaluate(client, 'document.getElementById("ask-menu").hidden')) === false, 5000, 'the history ask menu')
    await click(client, '#ask-menu-action')
    await waitFor(async () => (await text(client, '#assistant-context-preview')).includes('History entry'), 10000, 'history screen context')
    const preview = await text(client, '#assistant-context-preview')
    assert(!preview.includes('super-secret-token'), 'The assistant preview leaked a history secret.')

    await click(client, '#library-clear')
    await waitFor(async () => (await text(client, '#library-empty')) === 'No history yet.', 10000, 'history after clear')

    console.log('History and bookmark window tests passed.')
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
  }

  if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exitCode = 1
  }
}

await run()
