import { APP_NAME, APP_VERSION } from '../../shared/app-info'
import './styles.css'

async function hydrateStatusBar(): Promise<void> {
  const nameEl = document.getElementById('status-app')
  const versionEl = document.getElementById('status-version')

  let name = APP_NAME
  let version = APP_VERSION

  if (window.lightspeed) {
    const info = await window.lightspeed.getAppInfo()
    name = info.name
    version = info.version
  }

  if (nameEl) {
    nameEl.textContent = name
  }
  if (versionEl) {
    versionEl.textContent = version
  }
}

void hydrateStatusBar()
