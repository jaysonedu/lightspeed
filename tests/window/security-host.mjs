// Starts the built app in a test profile with controllable secure storage,
// file opening, and confirmation dialogs.
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, safeStorage, shell } from 'electron'

app.setPath('userData', process.env.LIGHTSPEED_TEST_PROFILE)

const mode = process.env.LIGHTSPEED_TEST_STORAGE
if (mode === 'unavailable') {
  safeStorage.isAsyncEncryptionAvailable = async () => false
} else if (mode === 'fake') {
  // Lets the encrypted path run on CI machines that have no OS keyring.
  const key = createHash('sha256').update('lightspeed-test-only').digest()
  const iv = Buffer.alloc(16)
  safeStorage.isAsyncEncryptionAvailable = async () => true
  safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret'
  safeStorage.encryptStringAsync = async (plain) => {
    const cipher = createCipheriv('aes-256-cbc', key, iv)
    return Buffer.concat([Buffer.from('v11'), cipher.update(plain), cipher.final()])
  }
  safeStorage.decryptStringAsync = async (data) => {
    const decipher = createDecipheriv('aes-256-cbc', key, iv)
    const result = Buffer.concat([decipher.update(data.subarray(3)), decipher.final()]).toString()
    return { result, shouldReEncrypt: false }
  }
}

// Tests never hand a file to the operating system.
const shellLog = { opened: [], shown: [], dialogs: [] }
let dialogAnswer = 'Cancel'
shell.openPath = async (path) => {
  shellLog.opened.push(path)
  return ''
}
shell.openExternal = async () => undefined
shell.showItemInFolder = (path) => {
  shellLog.shown.push(path)
}
dialog.showMessageBox = async (...args) => {
  const options = args.at(-1)
  shellLog.dialogs.push(options)
  const response = options.buttons.indexOf(dialogAnswer)
  return { response: response < 0 ? options.cancelId : response, checkboxChecked: false }
}

const handlers = {
  shellLog: () => shellLog,
  windows: () => BrowserWindow.getAllWindows().length,
  closeWindow() {
    setTimeout(() => BrowserWindow.getAllWindows()[0]?.close(), 10)
    return true
  },
  answer(label) {
    dialogAnswer = label
    return true
  },
  async storage() {
    const available = await safeStorage.isAsyncEncryptionAvailable()
    const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : process.platform
    return { available: available && backend !== 'basic_text' && backend !== 'unknown', backend }
  },
  quit() {
    setTimeout(() => {
      process.disconnect()
      app.quit()
    }, 10)
    return true
  }
}

process.on('message', async ({ id, command, args }) => {
  try {
    process.send({ id, result: await handlers[command](args) })
  } catch (error) {
    process.send({ id, error: String(error) })
  }
})

await import(pathToFileURL(join(process.cwd(), 'out/main/index.js')).href)
