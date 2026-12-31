import type { AppInfo } from './app-info'

export type LightspeedApi = {
  getAppInfo: () => Promise<AppInfo>
}
