import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join } from 'node:path'
import { waitFor } from './cdp.mjs'
import { assert, launch, removeDir, runSuite, tempDir } from './security-harness.mjs'
import { closeServer, listen } from './servers.mjs'

const RISKY = ['setup.exe', 'invoice.pdf.EXE', 'install.Sh', 'deploy.ps1', 'launcher.desktop']
const files = { 'notes.txt': 'plain notes', disguised: '#!/bin/sh\n# inert test text\n' }
for (const name of RISKY) {
  files[name] = 'inert test text'
}

const server = createServer((request, response) => {
  const name = decodeURIComponent(request.url.slice(1))
  if (!(name in files)) {
    response.writeHead(404)
    response.end()
    return
  }
  response.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="${name}"`
  })
  response.end(files[name])
})
const origin = `http://127.0.0.1:${await listen(server)}`

await runSuite('Download safety window tests', async (check) => {
  const profile = tempDir('safety')
  const app = await launch(profile)
  const log = async () => {
    const { opened, shown, dialogs } = await app.host('shellLog')
    return { opened: opened.map((path) => basename(path)), shown: shown.map((path) => basename(path)), dialogs }
  }
  const ids = {}

  await check('download the test files', async () => {
    for (const name of Object.keys(files)) {
      await app.navigate(`${origin}/${encodeURIComponent(name)}`)
      ids[name] = await waitFor(
        async () =>
          (await app.api('getDownloadState')).downloads.find((item) => item.filename === name && item.state === 'completed')?.id,
        15000,
        `${name} to download`
      )
      assert(existsSync(join(profile, 'downloads', name)), `${name} was not saved.`)
    }
    await app.click('#open-downloads')
    await waitFor(() => app.run(`document.querySelectorAll('[data-open-download]').length === ${Object.keys(files).length}`), 10000, 'the list')
  })

  const press = async (attribute, name, expected) => {
    await app.run(`document.getElementById('status-page').textContent = ''`)
    await app.click(`[data-${attribute}-download="${ids[name]}"]`)
    await waitFor(async () => (await app.text('#status-page')).includes(expected), 10000, expected)
  }

  await check('ordinary files open without a prompt', async () => {
    await press('open', 'notes.txt', 'Opened the downloaded file.')
    const state = await log()
    assert(state.dialogs.length === 0 && state.opened.join() === 'notes.txt', 'Unexpected open behavior.')
  })

  await check('cancelling the prompt opens nothing', async () => {
    await app.host('answer', 'Cancel')
    for (const name of [...RISKY, 'disguised']) {
      await press('open', name, 'was not opened')
      const { dialogs, opened } = await log()
      const prompt = dialogs.at(-1)
      assert(prompt?.message.includes(name), `No prompt for ${name}.`)
      assert(prompt.buttons[prompt.defaultId] === 'Cancel' && prompt.buttons[prompt.cancelId] === 'Cancel', 'Cancel is not the default.')
      assert(opened.length === 1, `${name} was opened.`)
    }
  })

  await check('the renderer cannot skip the prompt', async () => {
    const before = (await log()).dialogs.length
    const result = await app.api('openDownload', ids['setup.exe'], true)
    assert(result.declined === true, 'The direct call was not declined.')
    const forged = await app.api('openDownload', { id: ids['setup.exe'], confirmed: true })
    assert(forged.ok === false, 'A forged request was accepted.')
    const state = await log()
    assert(state.dialogs.length === before + 1 && state.opened.length === 1, 'The prompt was skipped.')
  })

  await check('show in folder needs no prompt', async () => {
    const before = (await log()).dialogs.length
    await press('show', 'setup.exe', 'Showing the downloaded file')
    const state = await log()
    assert(state.shown.join() === 'setup.exe' && state.dialogs.length === before, 'Show in folder was blocked.')
  })

  await check('confirming opens the file', async () => {
    await app.host('answer', 'Open anyway')
    await press('open', 'invoice.pdf.EXE', 'Opened the downloaded file.')
    assert((await log()).opened.at(-1) === 'invoice.pdf.EXE', 'The confirmed file was not opened.')
  })

  await app.quit()
  removeDir(profile)
  await closeServer(server)
})
