// Starts the built app and lets the layout test resize the real window.
import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

app.setPath('userData', process.env.LIGHTSPEED_TEST_PROFILE)

process.on('message', (message) => {
  const window = BrowserWindow.getAllWindows()[0]
  if (!window) {
    process.send({ id: message.id, error: 'No window is open.' })
    return
  }
  if (message.minimum) {
    window.setSize(1, 1)
  } else if (message.size) {
    window.setSize(message.size[0], message.size[1])
  }
  process.send({
    id: message.id,
    size: window.getSize(),
    minimum: window.getMinimumSize(),
    content: window.getContentSize()
  })
})

await import(pathToFileURL(join(process.cwd(), 'out/main/index.js')).href)
