export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
