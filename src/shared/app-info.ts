export const APP_ID = 'com.jaysonedu.lightspeed'
export const APP_NAME = 'Lightspeed'
export const APP_VERSION = '0.1.0'

export type AppInfo = {
  id: string
  name: string
  version: string
}

export function getAppInfo(): AppInfo {
  return {
    id: APP_ID,
    name: APP_NAME,
    version: APP_VERSION
  }
}
