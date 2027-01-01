const RISKY_EXTENSIONS = new Set(
  [
    // Windows executables, installers, and libraries
    'exe com scr pif cpl dll ocx sys drv msi msp mst msix msixbundle appx appxbundle appinstaller application appref-ms xbap gadget diagcab',
    // Windows scripts and shell handlers
    'bat cmd ps1 ps1xml ps2 ps2xml psc1 psc2 psd1 psm1 msh msh1 msh2 mshxml msh1xml msh2xml vb vbs vbe js jse wsf wsh wsc ws hta sct inf ins isp reg scf lnk url website settingcontent-ms library-ms search-ms searchconnector-ms chm hlp msc xll theme themepack',
    // Disk images and macro-enabled documents
    'iso img vhd vhdx docm dotm xlsm xltm xlam xla ppam pptm potm ppsm sldm one accde mde',
    // Cross-platform runtimes
    'jar jnlp class py pyw pyc pyo pyz pyzw pl rb php lua tcl ahk au3',
    // Unix and macOS
    'sh bash zsh csh ksh fish command tool run bin out elf so dylib app dmg pkg mpkg deb rpm snap flatpak flatpakref appimage desktop action workflow scpt scptd applescript terminal osax prefpane kext mobileconfig webloc inetloc fileloc'
  ]
    .join(' ')
    .split(' ')
)

// Control, zero-width, and bidirectional characters can disguise a file name.
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029]/u

function trimTail(name: string): string {
  return name.replace(/[.\s\u3000]+$/u, '')
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).trim()
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? ''
}

export function displayFileName(path: string): string {
  return baseName(path).replace(new RegExp(HIDDEN_CHARACTERS.source, 'gu'), '')
}

export function isRiskyFileName(path: string): boolean {
  const name = baseName(path)
  if (HIDDEN_CHARACTERS.test(name)) {
    return true
  }
  const normalized = trimTail(name.normalize('NFKC').toLowerCase())
  // An NTFS alternate data stream can hide the real type.
  if (normalized.includes(':')) {
    return true
  }
  const extension = extensionOf(normalized)
  // Windows 8.3 short names can map to a longer risky extension.
  if (extension && /~\d+$/.test(normalized.slice(0, normalized.lastIndexOf('.')))) {
    return true
  }
  // Only the final extension decides what the system runs, so "invoice.pdf.exe" is caught here.
  return RISKY_EXTENSIONS.has(extension)
}

const EXECUTABLE_SIGNATURES = [
  [0x4d, 0x5a], // Windows PE
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0x23, 0x21], // #! script
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xca, 0xfe, 0xba, 0xbe] // Mach-O universal or Java class
]

export function hasExecutableContent(header: Uint8Array): boolean {
  return EXECUTABLE_SIGNATURES.some((signature) => signature.every((byte, index) => header[index] === byte))
}
