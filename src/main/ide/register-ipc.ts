import { ipcMain, type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import { sessionFor } from '../browser/register-ipc'
import { collectAssistantContext } from '../context/collect'
import type { IdeSource } from '../context/ide-context'
import { getAssistantSession } from '../assistant/register-ipc'
import { IdeBridge } from './bridge'
import { IdeProtocolError } from './session'

let bridge: IdeBridge | null = null

function requireBridge(): IdeBridge {
  if (!bridge) {
    throw new Error('The IDE bridge is not ready.')
  }
  return bridge
}

export function createIdeBridge(): IdeBridge {
  const port = Number(process.env.LIGHTSPEED_IDE_PORT ?? '0')
  bridge = new IdeBridge({
    port: Number.isInteger(port) && port > 0 ? port : 0,
    secrets: () => getAssistantSession().getSecrets()
  })
  return bridge
}

export function getIdeSource(): IdeSource | null {
  return bridge?.session.getAssistantSource() ?? null
}

export function publishIde(window: BrowserWindow, state: unknown): void {
  if (!window.isDestroyed()) {
    window.webContents.send(IPC_CHANNELS.ideState, state)
  }
}

export function registerIdeIpc(getWindows: () => BrowserWindow[]): void {
  const ide = requireBridge()

  ipcMain.handle(IPC_CHANNELS.getIdeState, () => ide.getPublicState())

  ipcMain.handle(IPC_CHANNELS.connectIde, async () => {
    try {
      return await ide.start()
    } catch (error) {
      throw error instanceof Error ? error : new Error('The IDE bridge could not start.', { cause: error })
    }
  })

  ipcMain.handle(IPC_CHANNELS.disconnectIde, () => ide.session.disconnect())

  ipcMain.handle(IPC_CHANNELS.sendIdeContext, async (event) => {
    const context = await collectAssistantContext(
      sessionFor(event.sender).manager,
      { includePage: true },
      getAssistantSession().getSecrets()
    )
    try {
      return ide.session.publishBrowserPayload({
        page: context.page,
        chrome: context.chrome,
        preview: context.preview,
        assistantReply: getAssistantSession().getLastAssistantReply(),
        sentAt: Date.now()
      })
    } catch (error) {
      if (error instanceof IdeProtocolError) {
        throw new Error(error.message, { cause: error })
      }
      throw error
    }
  })

  ide.session.onChange((state) => {
    for (const window of getWindows()) {
      publishIde(window, state)
    }
  })
}

export async function stopIdeBridge(): Promise<void> {
  if (bridge) {
    await bridge.stop()
  }
}
