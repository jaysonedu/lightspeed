import type { LightspeedApi } from '../../shared/api'

declare global {
  interface Window {
    lightspeed?: LightspeedApi
  }
}

export {}
