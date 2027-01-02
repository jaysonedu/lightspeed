import { waitFor } from './cdp.mjs'
import { assert, launch, removeDir, runSuite, tempDir } from './security-harness.mjs'
import { startFakeModelServer, startPageServer } from './servers.mjs'

const pages = await startPageServer()
const model = await startFakeModelServer()
const sent = () =>
  model.requests.filter((request) => request.url.endsWith('/chat/completions')).map((request) => JSON.parse(request.body).messages.at(-1).content)

await runSuite('IDE context window tests', async (check) => {
  const profile = tempDir('ide-context')
  const app = await launch(profile, {
    LIGHTSPEED_PROVIDER: 'local',
    LIGHTSPEED_LOCAL_BASE_URL: model.baseUrl,
    LIGHTSPEED_LOCAL_MODEL: 'llama3.2'
  })
  const hidden = (id) => app.run(`document.getElementById('${id}').hidden`)
  const preview = () => app.text('#assistant-context-preview')
  const notice = () => app.text('#assistant-context-notice')
  const until = (fn, label) => waitFor(fn, 10000, label)
  const submit = async (text) => {
    await app.fill('#assistant-input', text)
    await app.run(`document.getElementById('assistant-form').requestSubmit()`)
  }
  const sendAndWait = async (text) => {
    const before = sent().length
    await submit(text)
    await until(() => sent().length === before + 1, 'the model request')
    await until(async () => (await hidden('assistant-context')) && (await app.run(`!document.getElementById('assistant-send').disabled`)), 'the reply')
    return sent().at(-1)
  }
  const expectBlocked = async () => {
    const before = sent().length
    await submit('Blocked question')
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert(sent().length === before, 'A stale preview was sent.')
    assert((await app.run(`document.getElementById('assistant-input').value`)) === 'Blocked question', 'The question was lost.')
  }
  const rejection = (payload) =>
    app.run(`window.lightspeed.sendAssistantMessage(${JSON.stringify(payload)}).then(() => '', (error) => error.message)`)

  let origin = ''
  let session = ''
  const post = async (path, body) => {
    const response = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
      body: JSON.stringify(body)
    })
    assert(response.ok, `${path} returned ${response.status}`)
    return response.json()
  }
  const connect = async () => {
    session = ''
    const state = await app.api('connectIde')
    origin = new URL(state.companionUrl).origin
    session = (await post('/v1/handshake', { protocol: 'lightspeed-ide/1', token: state.pairingToken, client: 'window-ide' })).sessionToken
  }
  const publish = async (selection, extra = {}) => {
    await post('/v1/ide-context', { workspace: 'shop', file: 'src/cart.ts', selection, notes: 'Check the total', ...extra })
    await until(async () => (await app.text('#ide-context')).includes(selection.split('\n')[0]), 'IDE context')
  }
  const ask = async (expected) => {
    await app.click('#ide-ask')
    await until(async () => (await preview()).includes(expected), `preview with ${expected}`)
  }

  await app.navigate(pages.origin)
  await until(async () => (await app.text('#status-page')) === 'Context Page', 'the page')

  await check('the action appears only with IDE context', async () => {
    assert(await hidden('ide-ask'), 'Shown while disconnected.')
    await connect()
    await until(async () => !(await hidden('ide-send')), 'connection')
    assert(await hidden('ide-ask'), 'Shown without context.')
    await publish('const total = sum(items)\nconst password = "hunter2-ide"\nDB_TOKEN=envvalue77\n-----BEGIN PRIVATE KEY-----\nMIIEKEYBODY\n-----END PRIVATE KEY-----')
    assert(!(await hidden('ide-ask')), 'Hidden with context.')
  })

  await check('IDE context is not sent unless chosen', async () => {
    const content = await sendAndWait('Plain question')
    assert(content.endsWith('Plain question') && !content.includes('sum(items)') && !content.includes('IDE DATA'), 'IDE context was attached silently.')
  })

  await check('IDE context alone is previewed, redacted, and sent', async () => {
    await ask('sum(items)')
    const shown = await preview()
    assert(shown.includes('UNTRUSTED IDE DATA') && !shown.includes('Current page'), 'Unexpected preview.')
    const everything = shown + (await app.text('#ide-context'))
    for (const secret of ['hunter2-ide', 'envvalue77', 'MIIEKEYBODY']) {
      assert(!everything.includes(secret), `${secret} was not redacted.`)
    }
    const content = await sendAndWait('Explain this')
    assert(content.includes(shown) && content.endsWith('Explain this'), 'The sent context differs from the preview.')
    assert(await hidden('assistant-context-actions'), 'Controls stayed visible.')
  })

  await check('IDE and page context combine in either order', async () => {
    await ask('sum(items)')
    await app.click('#assistant-context-page')
    await until(async () => (await preview()).includes('Visible heading'), 'page context')
    await app.click('#assistant-context-page')
    await until(async () => !(await preview()).includes('Current page'), 'page removal')
    await app.click('#ask-page')
    await until(async () => (await preview()).includes('Visible heading'), 'page context again')
    assert((await preview()).includes('sum(items)'), 'IDE context was dropped.')
    await app.click('#assistant-context-cancel')
    await app.click('#ask-page')
    await until(async () => (await preview()).includes('Visible heading'), 'page only')
    assert(await hidden('assistant-context-actions'), 'IDE controls shown for page context.')
    await ask('sum(items)')
    const content = await sendAndWait('Compare')
    assert(content.includes('sum(items)') && content.includes('Visible heading'), 'Combined context was not sent.')
  })

  await check('changed context needs a fresh review', async () => {
    await ask('sum(items)')
    await publish('const changed = 2')
    await until(async () => (await notice()).includes('changed'), 'the change notice')
    assert((await preview()).includes('sum(items)'), 'The preview changed silently.')
    await expectBlocked()
    await app.click('#assistant-context-refresh')
    await until(async () => (await preview()).includes('changed = 2'), 'the refreshed preview')
    assert(await hidden('assistant-context-notice'), 'The notice stayed.')
    assert((await sendAndWait('Again')).includes('changed = 2'), 'Refreshed context was not sent.')
  })

  await check('the main process enforces review', async () => {
    const before = sent().length
    assert((await rejection({ prompt: 'x', attachContext: true, includeIde: true })).includes('Review the IDE context'), 'Unreviewed send accepted.')
    const { reviewId } = await app.api('previewAssistantContext', { includePage: false, includeIde: true })
    await publish('const third = 3')
    assert((await rejection({ prompt: 'x', includeIde: true, reviewId })).includes('changed'), 'Stale send accepted.')
    assert(sent().length === before, 'A rejected send reached the model.')
  })

  await check('a rejection at send time keeps the question', async () => {
    await ask('third = 3')
    // Replacing the held review makes the main process refuse the next send.
    await app.api('previewAssistantContext', { includePage: false, includeIde: true })
    await submit('Keep me')
    await until(async () => (await notice()).includes('changed'), 'the rejection notice')
    assert((await app.run(`document.getElementById('assistant-input').value`)) === 'Keep me', 'The question was lost.')
    await app.click('#assistant-context-cancel')
  })

  await check('oversized context is limited', async () => {
    await publish(`const big = 1\n${'x'.repeat(9000)}`, { notes: 'n'.repeat(5000) })
    await ask('big = 1')
    const shown = await preview()
    assert(shown.length < 6300 && shown.includes('[IDE context truncated]') && shown.endsWith('<<<END UNTRUSTED IDE DATA>>>'), 'Limits were not applied.')
  })

  await check('a disconnect from the IDE blocks sending', async () => {
    await post('/v1/disconnect', {})
    await until(async () => (await notice()).includes('no longer available'), 'the disconnect notice')
    assert(await hidden('ide-ask'), 'The action stayed visible.')
    await expectBlocked()
    await app.click('#assistant-context-cancel')
    assert(!(await sendAndWait('After cancel')).includes('IDE DATA'), 'Context leaked after cancel.')
  })

  await check('a disconnect from the panel blocks sending', async () => {
    await connect()
    await publish('const fourth = 4')
    await ask('fourth = 4')
    await app.click('#ide-disconnect')
    await until(async () => (await notice()).includes('no longer available'), 'the disconnect notice')
    await expectBlocked()
  })

  await app.quit()
  removeDir(profile)
  await pages.close()
  await model.close()
})
