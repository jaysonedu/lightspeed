import { describe, expect, it } from 'vitest'
import { IPC_CHANNELS } from '../src/shared/ipc'

describe('ipc channels', () => {
  it('keeps channel names unique', () => {
    const names = Object.values(IPC_CHANNELS)
    expect(new Set(names).size).toBe(names.length)
  })

  it('exposes the app info channel used by the preload bridge', () => {
    expect(IPC_CHANNELS.getAppInfo).toBe('app:get-info')
  })

  it('exposes tab and navigation channels', () => {
    expect(IPC_CHANNELS.createTab).toBe('browser:create-tab')
    expect(IPC_CHANNELS.navigate).toBe('browser:navigate')
    expect(IPC_CHANNELS.goBack).toBe('browser:go-back')
    expect(IPC_CHANNELS.goForward).toBe('browser:go-forward')
    expect(IPC_CHANNELS.reload).toBe('browser:reload')
    expect(IPC_CHANNELS.setViewport).toBe('browser:set-viewport')
    expect(IPC_CHANNELS.browserState).toBe('browser:state')
  })

  it('exposes assistant chat channels', () => {
    expect(IPC_CHANNELS.getAssistantState).toBe('assistant:get-state')
    expect(IPC_CHANNELS.sendAssistantMessage).toBe('assistant:send')
    expect(IPC_CHANNELS.cancelAssistant).toBe('assistant:cancel')
    expect(IPC_CHANNELS.assistantEvent).toBe('assistant:event')
    expect(IPC_CHANNELS.previewAssistantContext).toBe('assistant:preview-context')
  })

  it('exposes history and bookmark channels', () => {
    expect(IPC_CHANNELS.getLibraryState).toBe('library:get-state')
    expect(IPC_CHANNELS.searchHistory).toBe('library:search-history')
    expect(IPC_CHANNELS.clearHistory).toBe('library:clear-history')
    expect(IPC_CHANNELS.addBookmark).toBe('library:add-bookmark')
    expect(IPC_CHANNELS.removeBookmark).toBe('library:remove-bookmark')
    expect(IPC_CHANNELS.libraryState).toBe('library:state')
  })

  it('exposes download channels', () => {
    expect(IPC_CHANNELS.getDownloadState).toBe('downloads:get-state')
    expect(IPC_CHANNELS.cancelDownload).toBe('downloads:cancel')
    expect(IPC_CHANNELS.clearDownloads).toBe('downloads:clear')
    expect(IPC_CHANNELS.openDownload).toBe('downloads:open')
    expect(IPC_CHANNELS.showDownload).toBe('downloads:show')
    expect(IPC_CHANNELS.downloadState).toBe('downloads:state')
  })

  it('exposes IDE bridge channels', () => {
    expect(IPC_CHANNELS.getIdeState).toBe('ide:get-state')
    expect(IPC_CHANNELS.connectIde).toBe('ide:connect')
    expect(IPC_CHANNELS.disconnectIde).toBe('ide:disconnect')
    expect(IPC_CHANNELS.sendIdeContext).toBe('ide:send-context')
    expect(IPC_CHANNELS.ideState).toBe('ide:state')
  })
})
