import { closeSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import type { DownloadEntry } from '../../shared/downloads'
import { isInsideDirectory } from './paths'
import { displayFileName, hasExecutableContent, isRiskyFileName } from './risk'

export type FileFacts = {
  realPath: string
  executableBit: boolean
  header: Uint8Array
  identity: string
}

export type OpenerDeps = {
  directory: string
  platform?: string
  inspect?: (path: string) => FileFacts
  confirm: (fileName: string) => Promise<boolean>
  open: (path: string) => Promise<string>
}

export function inspectFile(path: string): FileFacts {
  const stats = lstatSync(path)
  if (!stats.isFile()) {
    throw new Error('That download is not a regular file.')
  }
  const header = Buffer.alloc(8)
  const handle = openSync(path, 'r')
  let read: number
  try {
    read = readSync(handle, header, 0, header.length, 0)
  } finally {
    closeSync(handle)
  }
  return {
    realPath: realpathSync(path),
    executableBit: (stats.mode & 0o111) !== 0,
    header: header.subarray(0, read),
    identity: `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}`
  }
}

export class DownloadOpener {
  private confirming = false

  constructor(private readonly deps: OpenerDeps) {}

  // Resolves to false when the user declines to open a risky file.
  async open(entry: DownloadEntry | null): Promise<boolean> {
    if (!entry || entry.state !== 'completed' || !isInsideDirectory(this.deps.directory, entry.savePath)) {
      throw new Error('That download is not ready to open.')
    }
    const inspect = this.deps.inspect ?? inspectFile
    const facts = this.look(inspect, entry.savePath)
    const platform = this.deps.platform ?? process.platform
    const risky =
      [entry.filename, entry.savePath, facts.realPath].some(isRiskyFileName) ||
      hasExecutableContent(facts.header) ||
      (platform !== 'win32' && facts.executableBit)

    if (risky) {
      if (this.confirming) {
        return false
      }
      this.confirming = true
      let confirmed: boolean
      try {
        confirmed = (await this.deps.confirm(displayFileName(entry.savePath))) === true
      } finally {
        this.confirming = false
      }
      if (!confirmed) {
        return false
      }
      const after = this.look(inspect, entry.savePath)
      if (after.identity !== facts.identity || after.realPath !== facts.realPath) {
        throw new Error('The file changed while waiting for confirmation.')
      }
    }

    const error = await this.deps.open(entry.savePath)
    if (error) {
      throw new Error(error)
    }
    return true
  }

  private look(inspect: (path: string) => FileFacts, path: string): FileFacts {
    try {
      return inspect(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error('That downloaded file is no longer on this computer.', { cause: error })
      }
      throw error
    }
  }
}
