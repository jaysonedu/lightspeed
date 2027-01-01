import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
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
  if (!child?.pid || child.exitCode !== null) {
    return
  }
  const exited = new Promise((resolve) => child.once('exit', resolve))
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))])
  child.stdout?.destroy()
  child.stderr?.destroy()
}

const text = (client, selector) =>
  evaluate(client, `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`)

const click = (client, selector) =>
  evaluate(client, `document.querySelector(${JSON.stringify(selector)}).click()`)

// Runs in the chrome. Reports every way the assistant panel is unusable.
function inspectLayout(opened) {
  const problems = []
  const rail = document.querySelector('.assistant-rail').getBoundingClientRect()
  const workspace = document.querySelector('.workspace').getBoundingClientRect()
  const bottom = Math.min(workspace.bottom, window.innerHeight)
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect()

  if (document.documentElement.scrollHeight > window.innerHeight + 1 || window.scrollY !== 0) {
    problems.push('the window content overflows')
  }
  if (rail.bottom > bottom + 1) {
    problems.push(`the assistant rail ends at ${Math.round(rail.bottom)}, below ${Math.round(bottom)}`)
  }

  for (const element of document.querySelectorAll('.assistant-rail [hidden]')) {
    if (element.getClientRects().length > 0) {
      problems.push(`#${element.id} is marked hidden but is displayed`)
    }
  }

  const onScreen = (selector, minHeight) => {
    const element = document.querySelector(selector)
    const rect = element.getBoundingClientRect()
    if (rect.height < minHeight || rect.width < 20) {
      problems.push(`${selector} is too small (${Math.round(rect.width)}x${Math.round(rect.height)})`)
      return
    }
    if (rect.top < workspace.top - 1 || rect.bottom > bottom + 1 || rect.right > window.innerWidth + 1) {
      problems.push(`${selector} is off screen (${Math.round(rect.top)} to ${Math.round(rect.bottom)})`)
      return
    }
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    if (!hit || !element.contains(hit)) {
      problems.push(`${selector} is covered`)
    }
  }

  onScreen('#assistant-messages', 80)
  onScreen('#assistant-input', 40)
  onScreen('#assistant-send', 28)
  onScreen('#assistant-settings-toggle', 28)

  const reply = document.querySelector('.assistant-message.assistant .assistant-bubble')
  if (reply) {
    const list = box('#assistant-messages')
    const rect = reply.getBoundingClientRect()
    const visible = Math.min(rect.bottom, list.bottom, bottom) - Math.max(rect.top, list.top)
    if (visible < Math.min(rect.height, 30) - 1) {
      problems.push('the assistant reply is not visible')
    }
  }

  const sections = box('.assistant-sections')
  if (sections.height < 80 || sections.bottom > box('#assistant-messages').top + 1) {
    problems.push('the sections above the chat are collapsed or overlap it')
  }
  if (opened) {
    const rect = box(opened)
    if (Math.min(rect.bottom, sections.bottom) - Math.max(rect.top, sections.top) < 60) {
      problems.push(`${opened} opened out of view`)
    }
  }
  return problems
}

async function run() {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('Build the app before running layout window tests.')
  }

  const pages = await startPageServer()
  const model = await startFakeModelServer()
  const debugPort = await freePort()
  const profile = mkdtempSync(join(tmpdir(), 'lightspeed-layout-'))
  const child = spawn(
    electronPath,
    ['tests/window/layout-host.mjs', `--remote-debugging-port=${debugPort}`, '--disable-gpu', '--disable-dev-shm-usage'],
    {
      cwd: root,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        LIGHTSPEED_TEST_PROFILE: profile,
        LIGHTSPEED_DOWNLOAD_DIR: join(profile, 'downloads'),
        LIGHTSPEED_PROVIDER: 'local',
        LIGHTSPEED_LOCAL_BASE_URL: model.baseUrl,
        LIGHTSPEED_LOCAL_MODEL: 'llama3.2'
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    }
  )

  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))

  let nextId = 0
  const host = (message = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => reject(new Error('The window host did not answer.')), 10000)
      const listener = (reply) => {
        if (reply.id !== id) {
          return
        }
        clearTimeout(timer)
        child.off('message', listener)
        if (reply.error) {
          reject(new Error(reply.error))
        } else {
          resolve(reply)
        }
      }
      child.on('message', listener)
      child.send({ ...message, id })
    })

  const failures = []
  let checks = 0
  let client = null
  const watchdog = setTimeout(() => {
    console.error('Layout window tests timed out.')
    void stopChild(child).finally(() => process.exit(1))
  }, 120000)

  try {
    const target = await waitFor(
      async () => (await listTargets(debugPort)).find((item) => item.url?.includes('renderer/index.html')),
      20000,
      'the Lightspeed chrome window'
    )
    client = await connectTarget(target.webSocketDebuggerUrl)
    await waitFor(
      () =>
        evaluate(
          client,
          'document.querySelectorAll("#tab-list .tab").length === 1 && document.getElementById("assistant-status").textContent.includes("llama3.2")'
        ),
      15000,
      'the assistant panel'
    )

    const { size: defaultSize } = await host()
    const resize = async (message) => {
      const result = await host(message)
      await waitFor(
        async () => Math.abs((await evaluate(client, 'window.innerHeight')) - result.content[1]) <= 2,
        10000,
        'the window to resize'
      )
      return result
    }

    const check = async (label, opened = '') => {
      for (const [name, message] of [
        ['default', { size: defaultSize }],
        ['minimum', { minimum: true }]
      ]) {
        const result = await resize(message)
        if (name === 'minimum') {
          assert(
            Math.abs(result.size[0] - result.minimum[0]) <= 2 && Math.abs(result.size[1] - result.minimum[1]) <= 2,
            `The window did not reach its minimum size: ${result.size}`
          )
        }
        await evaluate(
          client,
          `(() => { const list = document.getElementById('assistant-messages'); list.scrollTop = list.scrollHeight })()`
        )
        const problems = await evaluate(client, `(${inspectLayout})(${JSON.stringify(opened)})`)
        assert(problems.length === 0, `${label} at ${name} size (${result.size.join('x')}): ${problems.join('; ')}`)
        checks += 1
      }
    }

    const openPreview = async () => {
      await click(client, '#ask-page')
      await waitFor(() => evaluate(client, '!document.getElementById("assistant-context").hidden'), 10000, 'the preview')
    }

    await check('Empty chat')

    await evaluate(
      client,
      `(() => {
        document.getElementById('address-input').value = ${JSON.stringify(pages.origin)};
        document.getElementById('address-form').requestSubmit();
      })()`
    )
    await waitFor(async () => (await text(client, '#status-page')) === 'Context Page', 15000, 'the test page')

    await openPreview()
    await check('Context preview', '#assistant-context')

    await evaluate(
      client,
      `(() => {
        document.getElementById('assistant-input').value = 'What is on this page?';
        document.getElementById('assistant-form').requestSubmit();
      })()`
    )
    await waitFor(
      async () =>
        (await text(client, '#assistant-messages')).includes('Window reply') &&
        (await evaluate(client, 'document.getElementById("assistant-context").hidden')),
      15000,
      'the reply'
    )
    await check('Reply')

    await click(client, '#assistant-settings-toggle')
    await check('Settings', '#assistant-settings')
    await click(client, '#assistant-settings-toggle')

    await click(client, '#ide-connect')
    const token = await waitFor(async () => (await text(client, '#ide-token')).trim(), 10000, 'pairing')
    await check('IDE pairing')
    const { companionUrl } = await evaluate(client, 'window.lightspeed.getIdeState()')
    const post = async (path, body, session) => {
      const response = await fetch(new URL(path, companionUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
        body: JSON.stringify(body)
      })
      assert(response.ok, `${path} returned ${response.status}`)
      return response.json()
    }
    const { sessionToken } = await post('/v1/handshake', { protocol: 'lightspeed-ide/1', token, client: 'layout-test' })
    await post(
      '/v1/ide-context',
      { workspace: 'demo', file: 'src/index.ts', selection: 'const value = 1', notes: 'A long note. '.repeat(60) },
      sessionToken
    )
    await waitFor(async () => (await text(client, '#ide-context')).includes('demo'), 10000, 'IDE context')
    await check('IDE connected')

    await openPreview()
    await check('IDE connected with preview')
    await click(client, '#assistant-settings-toggle')
    await check('IDE connected with preview and settings')
    await click(client, '#assistant-settings-toggle')

    await click(client, '#ide-ask')
    await waitFor(async () => (await text(client, '#assistant-context-preview')).includes('UNTRUSTED IDE DATA'), 10000, 'IDE preview')
    await check('IDE context preview', '#assistant-context')
    await post('/v1/ide-context', { workspace: 'demo', notes: 'Changed note. '.repeat(60) }, sessionToken)
    await waitFor(async () => (await text(client, '#assistant-context-notice')).includes('changed'), 10000, 'stale notice')
    await check('Stale IDE context preview', '#assistant-context')

    console.log(`Layout window tests passed (${checks} checks).`)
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
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      // A locked temp profile is not a test failure.
    }
  }

  if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exit(1)
  }
}

await run()
