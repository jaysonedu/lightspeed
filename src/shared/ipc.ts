export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info',
  getBrowserState: 'browser:get-state',
  createTab: 'browser:create-tab',
  closeTab: 'browser:close-tab',
  activateTab: 'browser:activate-tab',
  navigate: 'browser:navigate',
  goBack: 'browser:go-back',
  goForward: 'browser:go-forward',
  reload: 'browser:reload',
  setViewport: 'browser:set-viewport',
  browserState: 'browser:state',
  getAssistantState: 'assistant:get-state',
  updateAssistantSettings: 'assistant:update-settings',
  sendAssistantMessage: 'assistant:send',
  cancelAssistant: 'assistant:cancel',
  assistantEvent: 'assistant:event',
  previewAssistantContext: 'assistant:preview-context',
  getIdeState: 'ide:get-state',
  connectIde: 'ide:connect',
  disconnectIde: 'ide:disconnect',
  sendIdeContext: 'ide:send-context',
  ideState: 'ide:state'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
