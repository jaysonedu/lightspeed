import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const installer = `Lightspeed-Setup-${version}.exe`
const blockmap = `${installer}.blockmap`

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: false
  })
  if (result.error) {
    console.error(result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

function canReplace(directory) {
  if (!existsSync(directory)) {
    return true
  }
  try {
    rmSync(directory, { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}

run(process.execPath, [join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'), 'build'])

const preferred = join(root, 'release')
mkdirSync(preferred, { recursive: true })
const output = canReplace(join(preferred, 'win-unpacked'))
  ? preferred
  : join(preferred, `build-${Date.now()}`)

const builderArgs = [
  join(root, 'node_modules', 'electron-builder', 'cli.js'),
  '--win',
  '--x64',
  '--publish',
  'never',
  `-c.directories.output=${output}`
]
const localElectron = join(root, 'node_modules', 'electron', 'dist')
if (existsSync(join(localElectron, process.platform === 'win32' ? 'electron.exe' : 'electron'))) {
  builderArgs.push(`-c.electronDist=${localElectron}`)
}
run(process.execPath, builderArgs)

if (output !== preferred) {
  cpSync(join(output, installer), join(preferred, installer))
  if (existsSync(join(output, blockmap))) {
    cpSync(join(output, blockmap), join(preferred, blockmap))
  }
  console.log(`Previous unpacked app was locked, so this package was written to ${output}.`)
}

console.log(`Windows package: ${join(preferred, installer)}`)
