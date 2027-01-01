import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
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
    () => evaluate(client, 'Boolean(window.lightspeed && document.getElementById("open-downloads"))'),
    15000,
    'the downloads control'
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

async function run() {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('Build the app before running download window tests.')
  }

  const pages = await startPageServer()
  const debugPort = await freePort()
  const userData = mkdtempSync(join(tmpdir(), 'lightspeed-downloads-profile-'))
  const downloadDir = mkdtempSync(join(tmpdir(), 'lightspeed-downloads-files-'))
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
      env: { ...process.env, LIGHTSPEED_DOWNLOAD_DIR: downloadDir },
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
    console.error('Download window tests timed out.')
    void stopChild(child).finally(() => process.exit(1))
  }, 120000)

  try {
    client = await chromeClient(debugPort)

    await click(client, '#open-downloads')
    await waitFor(async () => (await text(client, '#downloads-empty')) === 'No downloads yet.', 10000, 'the empty downloads view')
    await click(client, '#downloads-close')

    await navigate(client, `${pages.origin}/files/report.txt?token=super-secret-token`)
    await waitFor(async () => (await text(client, '#status-download')).includes('report.txt'), 15000, 'download status for the report')
    await click(client, '#open-downloads')
    await waitFor(async () => (await text(client, '#downloads-list')).includes('Saved'), 15000, 'the finished report download')
    const reportList = await text(client, '#downloads-list')
    assert(reportList.includes('report.txt'), 'The downloads list did not show the saved file.')
    assert(reportList.includes('[redacted]'), 'The downloads list did not redact a secret query value.')
    assert(!reportList.includes('super-secret-token'), 'The downloads list showed a secret query value.')
    assert(existsSync(join(downloadDir, 'report.txt')), 'The report file was not saved.')
    assert(readFileSync(join(downloadDir, 'report.txt'), 'utf8').includes('Lightspeed download report'), 'The saved report contents were wrong.')

    await click(client, '[data-open-download]')
    await waitFor(async () => (await text(client, '#status-page')).includes('Opened the downloaded file.'), 10000, 'opening the saved download')
    await click(client, '[data-show-download]')
    await waitFor(async () => (await text(client, '#status-page')).includes('Showing the downloaded file'), 10000, 'showing the saved download in its folder')

    await evaluate(
      client,
      `document.querySelector('.download-item')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 48, clientY: 160 }))`
    )
    await waitFor(async () => (await evaluate(client, 'document.getElementById("ask-menu").hidden')) === false, 5000, 'the download ask menu')
    await click(client, '#ask-menu-action')
    await waitFor(async () => (await text(client, '#assistant-context-preview')).includes('Download'), 10000, 'download screen context')
    const preview = await text(client, '#assistant-context-preview')
    assert(!preview.includes('super-secret-token'), 'The assistant preview leaked a download secret.')

    await click(client, '#downloads-close')
    await navigate(client, `${pages.origin}/files/slow.bin`)
    await waitFor(async () => (await text(client, '#status-download')).includes('Downloading slow.bin'), 15000, 'progress for the slow download')
    await click(client, '#open-downloads')
    await waitFor(async () => Boolean(await evaluate(client, 'document.querySelector("[data-cancel-download]")')), 10000, 'the cancel control')
    await waitFor(async () => (await text(client, '#downloads-list')).includes('%') || (await text(client, '#downloads-list')).includes('received'), 10000, 'visible download progress')
    await click(client, '[data-cancel-download]')
    await waitFor(async () => (await text(client, '#downloads-list')).includes('Cancelled'), 10000, 'the cancelled download')

    await click(client, '#downloads-clear')
    await waitFor(async () => (await text(client, '#downloads-empty')) === 'No downloads yet.', 10000, 'the downloads list after clearing finished items')
    assert(existsSync(join(downloadDir, 'report.txt')), 'Clearing the list deleted the saved file.')
    const saved = JSON.parse(readFileSync(join(userData, 'downloads.json'), 'utf8'))
    assert(Array.isArray(saved.entries) && saved.entries.length === 0, 'The cleared download list was not persisted.')
    assert(readdirSync(downloadDir).includes('report.txt'), 'The saved download folder no longer contains the file.')

    console.log('Download window tests passed.')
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
