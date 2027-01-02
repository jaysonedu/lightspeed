import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { connectTarget, evaluate, listTargets, waitFor } from './cdp.mjs'
import { freePort } from './servers.mjs'

const electronPath = createRequire(import.meta.url)('electron')
const root = process.cwd()
const running = new Set()

export function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

export const tempDir = (name) => mkdtempSync(join(tmpdir(), `lightspeed-${name}-`))

export function removeDir(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch {
    // A locked temp folder is not a test failure.
  }
}

function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return
  }
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }
}

export async function launch(profile, env = {}, args = []) {
  const port = await freePort()
  const base = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('LIGHTSPEED_')))
  const child = spawn(
    electronPath,
    ['tests/window/security-host.mjs', `--remote-debugging-port=${port}`, '--disable-gpu', '--disable-dev-shm-usage', ...args],
    {
      cwd: root,
      detached: process.platform !== 'win32',
      env: {
        ...base,
        LIGHTSPEED_TEST_PROFILE: profile,
        LIGHTSPEED_DOWNLOAD_DIR: join(profile, 'downloads'),
        ...env
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    }
  )
  running.add(child)
  const exited = new Promise((resolve) => child.once('exit', resolve))
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))

  let nextId = 0
  const host = (command, hostArgs) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => reject(new Error(`The test host did not answer ${command}.`)), 10000)
      const listener = (reply) => {
        if (reply.id === id) {
          clearTimeout(timer)
          child.off('message', listener)
          if (reply.error) reject(new Error(reply.error))
          else resolve(reply.result)
        }
      }
      child.on('message', listener)
      child.send({ id, command, args: hostArgs })
    })

  const target = await waitFor(
    async () => (await listTargets(port)).find((item) => item.url?.includes('renderer/index.html')),
    60000,
    'the Lightspeed chrome window'
  ).catch((error) => {
    throw new Error(`${error.message}\n${output}`)
  })
  const client = await connectTarget(target.webSocketDebuggerUrl)
  const run = (expression) => evaluate(client, expression)
  await waitFor(
    () =>
      run('document.querySelectorAll("#tab-list .tab").length === 1 && document.getElementById("assistant-status").textContent !== "Local model"'),
    40000,
    'the chrome to start'
  )
  // The remaining controls are wired right after the assistant panel.
  await run('window.lightspeed.getDownloadState()')
  await new Promise((resolve) => setTimeout(resolve, 300))

  return {
    run,
    host,
    port,
    child,
    output: () => output,
    api: (method, ...apiArgs) => run(`window.lightspeed.${method}(...${JSON.stringify(apiArgs)})`),
    text: (selector) => run(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`),
    click: (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`),
    fill: (selector, value) => run(`document.querySelector(${JSON.stringify(selector)}).value = ${JSON.stringify(value)}`),
    navigate: (url) =>
      run(`(() => {
        document.getElementById('address-input').value = ${JSON.stringify(url)};
        document.getElementById('address-form').requestSubmit();
      })()`),
    async quit() {
      client.close()
      if (!child.connected && child.exitCode !== null) {
        running.delete(child)
        return
      }
      // A clean exit lets Chromium flush the key that protects stored secrets.
      await host('quit').catch(() => undefined)
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 8000))])
      kill(child)
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))])
      running.delete(child)
    }
  }
}

export async function runSuite(name, body, timeoutMs = 150000) {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error(`Build the app before running ${name}.`)
  }
  const watchdog = setTimeout(() => {
    console.error(`${name} timed out.`)
    running.forEach(kill)
    process.exit(1)
  }, timeoutMs)
  let checks = 0
  try {
    await body(async (label, step) => {
      try {
        await step()
        checks += 1
      } catch (error) {
        throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
    })
    console.log(`${name} passed (${checks} checks).`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    running.forEach(kill)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    process.exit(1)
  }
  clearTimeout(watchdog)
  process.exit(0)
}
