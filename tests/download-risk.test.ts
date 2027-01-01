import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DownloadOpener, inspectFile, type FileFacts } from '../src/main/downloads/opener'
import { displayFileName, hasExecutableContent, isRiskyFileName } from '../src/main/downloads/risk'
import type { DownloadEntry } from '../src/shared/downloads'

const WINDOWS = 'exe msi msix bat cmd com scr pif cpl dll ps1 psm1 vbs vbe js jse wsf wsh hta lnk url reg inf jar appx appinstaller msc chm iso'.split(' ')
const UNIX = 'sh bash zsh csh ksh fish run bin appimage deb rpm snap flatpak desktop py pl rb command tool app dmg pkg scpt applescript workflow'.split(' ')

describe('risky file names', () => {
  it.each([...WINDOWS, ...UNIX])('flags .%s in any case', (extension) => {
    expect(isRiskyFileName(`file.${extension}`)).toBe(true)
    expect(isRiskyFileName(`FILE.${extension.toUpperCase()}`)).toBe(true)
  })

  it.each([
    'setup.ExE',
    'setup.exe.',
    'setup.exe...',
    'setup.exe ',
    'setup.exe . . ',
    'setup.exe\u00a0',
    'setup. exe',
    'invoice.pdf.exe',
    'photo.jpg.scr',
    'notes.txt.sh',
    'archive.tar.gz.bat',
    '.bashrc.sh',
    'C:\\Users\\me\\Downloads\\tool.exe',
    '/home/me/Downloads/tool.sh',
    'tool.exe::$DATA',
    'readme.txt:hidden.exe',
    'invoice\u202efdp.exe',
    'invoice\u202eexe.pdf',
    'tool.e\u200bxe',
    'tool.ｅｘｅ',
    'LONGNA~1.APP'
  ])('flags the disguised name %j', (name) => {
    expect(isRiskyFileName(name)).toBe(true)
  })

  it.each(['report.txt', 'photo.PNG', 'paper.pdf', 'data.json', 'archive.tar.gz', 'setup.exe.txt', 'exe', 'README', 'C:\\tools.exe\\readme.md', '/opt/bin.sh/notes.txt'])(
    'allows %s',
    (name) => {
      expect(isRiskyFileName(name)).toBe(false)
    }
  )

  it('strips direction overrides from the name shown to the user', () => {
    expect(displayFileName('/tmp/invoice\u202efdp.exe')).toBe('invoicefdp.exe')
  })
})

describe('executable content', () => {
  it.each([
    ['PE', [0x4d, 0x5a, 0x90]],
    ['ELF', [0x7f, 0x45, 0x4c, 0x46]],
    ['script', [0x23, 0x21, 0x2f]],
    ['Mach-O', [0xcf, 0xfa, 0xed, 0xfe]],
    ['Java class', [0xca, 0xfe, 0xba, 0xbe]]
  ])('detects %s', (_name, bytes) => {
    expect(hasExecutableContent(Uint8Array.from(bytes))).toBe(true)
  })

  it('ignores ordinary, short, and empty content', () => {
    expect(hasExecutableContent(Buffer.from('hello'))).toBe(false)
    expect(hasExecutableContent(Buffer.from('M'))).toBe(false)
    expect(hasExecutableContent(new Uint8Array())).toBe(false)
  })
})

describe('download opener', () => {
  function setup(name: string, content: string | Buffer = 'harmless test bytes', answer = false) {
    const directory = mkdtempSync(join(tmpdir(), 'lightspeed-risk-'))
    const savePath = join(directory, name)
    writeFileSync(savePath, content)
    const entry: DownloadEntry = {
      id: '1',
      filename: name,
      url: 'https://example.com/file',
      savePath,
      receivedBytes: 1,
      totalBytes: 1,
      state: 'completed',
      startedAt: 1,
      finishedAt: 2
    }
    const confirm = vi.fn(async (_fileName: string) => answer)
    const open = vi.fn(async (_path: string) => '')
    return { directory, entry, confirm, open, opener: new DownloadOpener({ directory, confirm, open }) }
  }

  const facts = (overrides: Partial<FileFacts>): FileFacts => ({
    realPath: '/d/file.txt',
    executableBit: false,
    header: new Uint8Array(),
    identity: 'a',
    ...overrides
  })

  it('opens an ordinary file without asking', async () => {
    const { opener, entry, confirm, open } = setup('report.txt')
    await expect(opener.open(entry)).resolves.toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(entry.savePath)
  })

  it('does not open a risky file when declined', async () => {
    const { opener, entry, confirm, open } = setup('invoice.pdf.EXE')
    await expect(opener.open(entry)).resolves.toBe(false)
    expect(confirm).toHaveBeenCalledWith('invoice.pdf.EXE')
    expect(open).not.toHaveBeenCalled()
  })

  it('opens a risky file after confirmation, asking every time', async () => {
    const { opener, entry, confirm, open } = setup('install.sh', 'echo hi', true)
    await expect(opener.open(entry)).resolves.toBe(true)
    await opener.open(entry)
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('treats only an explicit true as confirmation', async () => {
    const { directory, entry, open } = setup('tool.exe')
    const opener = new DownloadOpener({ directory, open, confirm: async () => 'yes' as unknown as boolean })
    await expect(opener.open(entry)).resolves.toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  it('does not open when the confirmation fails, and recovers afterwards', async () => {
    const { opener, entry, confirm, open } = setup('tool.exe')
    confirm.mockRejectedValueOnce(new Error('no dialog'))
    await expect(opener.open(entry)).rejects.toThrow('no dialog')
    await expect(opener.open(entry)).resolves.toBe(false)
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(open).not.toHaveBeenCalled()
  })

  it('shows one confirmation at a time', async () => {
    const { opener, entry, confirm } = setup('tool.exe')
    let answer: (value: boolean) => void = () => undefined
    confirm.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const first = opener.open(entry)
    await expect(opener.open(entry)).resolves.toBe(false)
    answer(true)
    await expect(first).resolves.toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('refuses a file that changed during confirmation', async () => {
    const { opener, entry, confirm, open } = setup('tool.exe')
    confirm.mockImplementationOnce(async () => {
      writeFileSync(entry.savePath, 'different and longer content')
      return true
    })
    await expect(opener.open(entry)).rejects.toThrow(/changed/)
    expect(open).not.toHaveBeenCalled()
  })

  it('checks the path on disk even if the listed name looks safe', async () => {
    const { opener, entry, confirm } = setup('tool.exe')
    await opener.open({ ...entry, filename: 'notes.txt' })
    expect(confirm).toHaveBeenCalled()
  })

  it('asks for executable content under a harmless name', async () => {
    const { opener, entry, confirm } = setup('notes.txt', '#!/bin/sh\n')
    await opener.open(entry)
    expect(confirm).toHaveBeenCalled()
  })

  it('asks for executable permissions on Unix only', async () => {
    const { directory, entry, confirm, open } = setup('notes.txt')
    const inspect = () => facts({ executableBit: true })
    await new DownloadOpener({ directory, confirm, open, inspect, platform: 'win32' }).open(entry)
    expect(confirm).not.toHaveBeenCalled()
    await new DownloadOpener({ directory, confirm, open, inspect, platform: 'linux' }).open(entry)
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('rejects missing, unfinished, outside, deleted, and non-file entries', async () => {
    const { opener, entry, directory, open } = setup('report.txt')
    await expect(opener.open(null)).rejects.toThrow(/not ready/)
    await expect(opener.open({ ...entry, state: 'progressing' })).rejects.toThrow(/not ready/)
    await expect(opener.open({ ...entry, savePath: join(directory, '..', 'x.txt') })).rejects.toThrow(/not ready/)
    await expect(opener.open({ ...entry, savePath: join(directory, 'gone.txt') })).rejects.toThrow(/no longer/)
    mkdirSync(join(directory, 'folder'))
    expect(() => inspectFile(join(directory, 'folder'))).toThrow(/regular file/)
    expect(open).not.toHaveBeenCalled()
  })

  it('reports errors from the system opener', async () => {
    const { opener, entry, open } = setup('report.txt')
    open.mockResolvedValueOnce('No app for this file')
    await expect(opener.open(entry)).rejects.toThrow('No app for this file')
  })
})
