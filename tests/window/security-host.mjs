// Starts the built app in a test profile with controllable secure storage.
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, safeStorage } from 'electron'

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

const handlers = {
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
