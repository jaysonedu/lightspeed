export type SecretStorage = {
  isAvailable: () => Promise<boolean>
  encrypt: (plain: string) => Promise<string>
  decrypt: (encrypted: string) => Promise<{ value: string; rotate: boolean }>
}

export type SafeStorageLike = {
  isAsyncEncryptionAvailable: () => Promise<boolean>
  encryptStringAsync: (plain: string) => Promise<Buffer>
  decryptStringAsync: (encrypted: Buffer) => Promise<{ result: string; shouldReEncrypt: boolean }>
  getSelectedStorageBackend: () => string
}

const LINUX_KEYRINGS = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'])

// On Linux, "v10" data is protected by a fixed, publicly known password.
function isWeakLinuxCiphertext(data: Buffer, platform: string): boolean {
  return platform === 'linux' && data.subarray(0, 3).toString('latin1') === 'v10'
}

export function createSecretStorage(safe: SafeStorageLike, platform: string = process.platform): SecretStorage {
  const isAvailable = async (): Promise<boolean> => {
    try {
      if (!(await safe.isAsyncEncryptionAvailable())) {
        return false
      }
      return platform !== 'linux' || LINUX_KEYRINGS.has(safe.getSelectedStorageBackend())
    } catch {
      return false
    }
  }

  return {
    isAvailable,
    encrypt: async (plain) => {
      if (!(await isAvailable())) {
        throw new Error('Secure storage is unavailable.')
      }
      const data = await safe.encryptStringAsync(plain)
      if (data.length === 0 || isWeakLinuxCiphertext(data, platform)) {
        throw new Error('Secure storage did not protect the key.')
      }
      return data.toString('base64')
    },
    decrypt: async (encrypted) => {
      if (!(await isAvailable())) {
        throw new Error('Secure storage is unavailable.')
      }
      const data = Buffer.from(encrypted, 'base64')
      const { result, shouldReEncrypt } = await safe.decryptStringAsync(data)
      return { value: result, rotate: shouldReEncrypt || isWeakLinuxCiphertext(data, platform) }
    }
  }
}
