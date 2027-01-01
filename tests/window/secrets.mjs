import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { waitFor } from './cdp.mjs'
import { assert, launch, removeDir, runSuite, tempDir } from './security-harness.mjs'
import { closeServer, listen } from './servers.mjs'

// Fake keys that match none of the pattern-based redaction rules.
const LEGACY = 'legacywindowvalue-1a2b3c'
const SAVED = 'savedwindowvalue-4d5e6f'

const auth = []
const bodies = []
let failNext = false
const server = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    const header = request.headers.authorization ?? ''
    if (request.url.endsWith('/models')) {
      auth.push(header)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'test-model' }] }))
    } else if (request.url.endsWith('/chat/completions')) {
      auth.push(header)
      bodies.push(body)
      const key = header.replace('Bearer ', '')
      if (failNext) {
        failNext = false
        response.writeHead(401)
        response.end(`Rejected credential ${key}`)
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Echo ${key} done` } }] })}\n\ndata: [DONE]\n\n`)
    } else {
      response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
      response.end(`<title>Leak page</title><p>Values ${LEGACY} and ${SAVED}</p>`)
    }
  })
})
const origin = `http://127.0.0.1:${await listen(server)}`
const baseUrl = `${origin}/v1`

function seed(profile, extra = {}) {
  writeFileSync(
    join(profile, 'assistant.json'),
    JSON.stringify({ provider: 'hosted', model: 'test-model', localBaseUrl: baseUrl, hostedBaseUrl: baseUrl, ...extra })
  )
}

const config = (profile) => JSON.parse(readFileSync(join(profile, 'assistant.json'), 'utf8'))

function assertNotOnDisk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    let content
    try {
      if (statSync(path).isDirectory()) {
        assertNotOnDisk(path)
        continue
      }
      content = readFileSync(path)
    } catch (error) {
      if (error.code) continue
      throw error
    }
    for (const key of [LEGACY, SAVED]) {
      assert(!content.includes(key), `${name} contains a plain-text key.`)
    }
  }
}

async function assertHidden(app) {
  const visible = await app.run(
    `Promise.all([window.lightspeed.getAssistantState(), window.lightspeed.previewAssistantContext({ includePage: true })])
      .then((state) => JSON.stringify(state) + document.documentElement.outerHTML + document.getElementById('assistant-hosted-key').value)`
  )
  for (const key of [LEGACY, SAVED]) {
    assert(!visible.includes(key), 'The key reached the renderer or context.')
    assert(!app.output().includes(key), 'The key reached the logs.')
  }
}

const usedKey = (key) => waitFor(() => auth.includes(`Bearer ${key}`), 10000, 'the provider to receive the key')
const placeholder = (app) => app.run(`document.getElementById('assistant-hosted-key').placeholder`)

async function saveKey(app, key) {
  await app.click('#assistant-settings-toggle')
  await app.fill('#assistant-hosted-key', key)
  await app.run(`document.getElementById('assistant-settings').requestSubmit()`)
  await waitFor(() => app.run(`document.getElementById('assistant-hosted-key').value === ''`), 10000, 'settings to save')
}

async function ask(app, expected) {
  await app.click('#ask-page')
  await waitFor(async () => (await app.text('#assistant-context-preview')).includes('Leak page'), 10000, 'the preview')
  await app.fill('#assistant-input', 'What is here?')
  await app.run(`document.getElementById('assistant-form').requestSubmit()`)
  await waitFor(async () => (await app.text('#assistant-messages')).includes(expected), 10000, expected)
}

async function flow(check, label, env, args, secure) {
  const profile = tempDir('secrets')
  seed(profile, { hostedApiKey: LEGACY })
  auth.length = 0
  bodies.length = 0

  let app = await launch(profile, env, args)
  assert((await app.host('storage')).available === secure, 'Unexpected secure storage availability.')
  const savedText = secure ? 'Key saved on this computer' : 'Key kept until Lightspeed closes'

  await check(`${label}: migrate a plain-text key`, async () => {
    await usedKey(LEGACY)
    assert(!('hostedApiKey' in config(profile)), 'The legacy field remains.')
    assert(Boolean(config(profile).hostedApiKeyEncrypted) === secure, 'Unexpected stored key state.')
    assert((await placeholder(app)) === savedText, `Unexpected placeholder: ${await placeholder(app)}`)
    assertNotOnDisk(profile)
  })

  await check(`${label}: save a key from settings`, async () => {
    await saveKey(app, SAVED)
    await usedKey(SAVED)
    assert((await placeholder(app)) === savedText, 'The saved state was not shown.')
    assertNotOnDisk(profile)
  })

  await check(`${label}: keep the key out of context, replies, and errors`, async () => {
    await app.navigate(`${origin}/page`)
    await waitFor(async () => (await app.text('#status-page')) === 'Leak page', 10000, 'the page')
    await ask(app, 'Echo [redacted] done')
    failNext = true
    await ask(app, 'Rejected credential [redacted]')
    assert(bodies.every((body) => !body.includes(SAVED) && !body.includes(LEGACY)), 'A prompt contained the key.')
    const field = await app.api('previewAssistantContext', {
      includePage: false,
      chrome: { id: 'assistant-hosted-key', label: 'Hosted API key', role: 'input', type: 'text', value: 'unsaved', text: '' }
    })
    assert(!field.preview.includes('unsaved'), 'The key field value reached context.')
    await assertHidden(app)
  })
  await app.quit()

  auth.length = 0
  app = await launch(profile, env, args)
  await check(`${label}: restart`, async () => {
    const { settings } = await app.api('getAssistantState')
    assert(settings.hostedConfigured === secure, 'Unexpected key state after restart.')
    if (secure) {
      await usedKey(SAVED)
    } else {
      assert(auth.length === 0, 'A session-only key survived a restart.')
      await saveKey(app, SAVED)
    }
    await assertHidden(app)
  })

  await check(`${label}: clear the key`, async () => {
    await app.click('#assistant-clear-key')
    await waitFor(async () => (await placeholder(app)) === 'Stored only on this computer', 10000, 'the key to clear')
    assert(existsSync(join(profile, 'assistant.json')) && !config(profile).hostedApiKeyEncrypted, 'The stored key remains.')
  })
  await app.quit()
  assertNotOnDisk(profile)
  removeDir(profile)
}

await runSuite('Secret storage window tests', async (check) => {
  if (process.platform === 'linux') {
    await flow(check, 'real storage', {}, ['--password-store=basic'], false)
    await flow(check, 'substituted storage', { LIGHTSPEED_TEST_STORAGE: 'fake' }, [], true)
  } else {
    await flow(check, 'real storage', {}, [], true)
    await flow(check, 'unavailable storage', { LIGHTSPEED_TEST_STORAGE: 'unavailable' }, [], false)
  }
  await closeServer(server)
})
