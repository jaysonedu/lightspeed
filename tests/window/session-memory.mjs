import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { connectTarget, evaluate, listTargets, waitFor } from './cdp.mjs'
import { assert, launch, removeDir, runSuite, tempDir } from './security-harness.mjs'
import { closeServer, listen, startFakeModelServer } from './servers.mjs'

const pages = {
  '/stars': `<title>Zorvath Observatory</title><main><h1>Zorvath Observatory</h1><p id="fact">The observatory telescope is called Brindlewick.</p>
    <p>api_key=leakedvalue123</p><textarea>typedtextarea</textarea><div contenteditable="true">typededitable</div><input value="typedinput"><p hidden>hiddentext</p></main>`,
  '/bread': '<title>Crumb Bakery</title><p>Fresh sourdough every morning.</p>',
  '/login': '<title>Bank sign in</title><p>privateaccount</p><input type="password" value="hunter2pass">',
  '/later': '<title>Later Page</title><p>Content seen while paused.</p>'
}
const server = createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  response.end(`<!doctype html>${pages[request.url.split('?')[0]] ?? ''}`)
})
const origin = `http://127.0.0.1:${await listen(server)}`
const model = await startFakeModelServer()
const env = { LIGHTSPEED_PROVIDER: 'local', LIGHTSPEED_LOCAL_BASE_URL: model.baseUrl, LIGHTSPEED_LOCAL_MODEL: 'llama3.2' }
const chats = () => model.requests.filter((r) => r.url.endsWith('/chat/completions')).map((r) => JSON.parse(r.body).messages)

await runSuite('Session memory window tests', async (check) => {
  const profile = tempDir('memory')
  let app = await launch(profile, env)
  const until = (fn, label) => waitFor(fn, 30000, label)
  const state = () => app.api('getSessionMemory')
  const visit = async (path, title) => {
    await app.navigate(`${origin}${path}`)
    await until(async () => (await app.text('#status-page')) === title, title).catch(async (e) => { throw new Error(e.message + ' Status: ' + await app.text('#status-page')) })
  }
  const ask = async (question) => {
    const before = chats().length
    await app.fill('#assistant-input', question)
    await app.run(`document.getElementById('assistant-form').requestSubmit()`)
    await until(() => chats().length > before, 'the model request')
    await until(() => app.run(`!document.getElementById('assistant-send').disabled`), 'the reply')
    return chats().at(-1)
  }
  const last = async (question) => (await ask(question)).at(-1).content

  await check('tracking is on and visible', async () => {
    await until(async () => (await app.text('#memory-status')).includes('on'), 'the status')
    assert((await last('where am i')).includes('new tab page'), 'The new tab page was not described.')
  })

  await check('a plain question includes the current page', async () => {
    await visit('/stars?session=querysecret', 'Zorvath Observatory')
    await until(async () => (await app.text('#memory-status')).includes('1 page'), 'one page')
    const messages = await ask('what website am i currently on')
    const content = messages.at(-1).content
    assert(messages[0].role === 'system', 'No system prompt.')
    assert(content.includes('Title: Zorvath Observatory') && content.includes('Brindlewick'), `Current page missing: ${content}`)
    assert(content.includes('UNTRUSTED BROWSING DATA'), 'Data is not marked untrusted.')
    for (const hidden of ['leakedvalue123', 'typedtextarea', 'typededitable', 'typedinput', 'hiddentext', 'querysecret']) {
      assert(!content.includes(hidden), `${hidden} leaked.`)
    }
    const shown = await app.run(`[...document.querySelectorAll('.assistant-message.user .assistant-bubble')].at(-1).textContent`)
    assert(shown === 'what website am i currently on', 'The bubble shows raw context.')
    assert(await app.run(`Boolean(document.querySelector('.assistant-used-context'))`), 'Used context is not inspectable.')
  })

  await check('selections are recorded', async () => {
    const target = (await listTargets(app.port)).find((t) => t.url.includes('/stars'))
    const page = await connectTarget(target.webSocketDebuggerUrl)
    const before = (await state()).events
    await evaluate(page, "getSelection().selectAllChildren(document.getElementById('fact'))")
    page.close()
    await until(async () => (await state()).events > before, 'a selection event')
  })

  await check('earlier pages are retrieved', async () => {
    await visit('/bread', 'Crumb Bakery')
    const content = await last('what was the observatory telescope called earlier?')
    assert(content.includes('Title: Crumb Bakery'), 'Current page missing.')
    assert(content.includes('earlier page, Zorvath Observatory') && content.includes('Brindlewick'), 'Earlier page missing.')
    assert(content.includes('Selected text'), 'Selection missing.')
  })

  await check('sign-in page text is withheld', async () => {
    await visit('/login', 'Bank sign in')
    const content = await last('what is here')
    assert(content.includes('withheld') && !content.includes('privateaccount') && !content.includes('hunter2pass'), 'Sign-in content leaked.')
  })

  await check('pause stops tracking and sharing', async () => {
    await app.click('#memory-toggle')
    await until(async () => (await app.text('#memory-status')).includes('paused'), 'paused')
    const before = await state()
    await visit('/later', 'Later Page')
    const messages = await ask('plain question')
    assert(messages.at(-1).content === 'plain question' && messages[0].role === 'user', 'Context was sent while paused.')
    assert((await state()).pages === before.pages, 'Recorded while paused.')
  })

  await check('clear forgets the session', async () => {
    await app.click('#memory-toggle')
    await until(async () => (await state()).enabled, 'resumed')
    await app.click('#memory-clear')
    await until(async () => (await app.text('#memory-status')).includes('cleared'), 'cleared')
    assert((await state()).pages === 0, 'Pages remain.')
    assert(!(await app.run(`Boolean(document.querySelector('.assistant-used-context'))`)), 'Old context remains in chat.')
    const content = await last('what was the observatory telescope called?')
    assert(!content.includes('Brindlewick') && content.includes('cleared session memory'), 'Cleared content came back.')
  })

  await check('a second launch reuses the running app', async () => {
    const electron = createRequire(import.meta.url)('electron')
    const second = spawn(electron, ['tests/window/security-host.mjs', '--disable-gpu'], {
      env: { ...process.env, LIGHTSPEED_TEST_PROFILE: profile, LIGHTSPEED_DOWNLOAD_DIR: join(profile, 'downloads') },
      stdio: 'ignore'
    })
    const code = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        second.kill()
        resolve('timeout')
      }, 20000)
      second.once('exit', (value) => {
        clearTimeout(timer)
        resolve(value)
      })
    })
    assert(code === 0, `The second instance did not exit cleanly (${code}).`)
    assert((await app.host('windows')) === 1, 'Unexpected window count.')
  })

  await check('closing the window ends the process', async () => {
    await app.click('#memory-toggle')
    await until(async () => !(await state()).enabled, 'paused')
    await app.api('connectIde')
    const exited = new Promise((resolve) => app.child.once('exit', () => resolve(true)))
    await app.host('closeWindow')
    assert(await Promise.race([exited, new Promise((r) => setTimeout(() => r(false), 15000))]), 'The app kept running.')
    await app.quit()
    for (const name of readdirSync(profile).filter((n) => n.endsWith('.json'))) {
      assert(!readFileSync(join(profile, name), 'utf8').includes('Brindlewick'), `${name} stored page text.`)
    }
  })

  app = await launch(profile, env)
  await check('the paused choice survives a restart', async () => {
    await until(async () => (await app.text('#memory-toggle')) === 'Resume', 'paused after restart')
  })
  await app.quit()
  removeDir(profile)
  await model.close()
  await closeServer(server)
})
