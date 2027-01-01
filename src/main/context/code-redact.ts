import { REDACTED } from '../../shared/context'

const STRONG_NAME =
  /pass(?:word|wd|phrase)|pwd|secret|token|credential|apikey|accesskey|privatekey|signingkey|encryptionkey|masterkey|authkey|clientkey|appkey|sessionkey|sessionid|licensekey|connectionstring|authorization|cookie/

// Names that describe a secret without holding one.
const DESCRIPTIVE_SUFFIX = /(?:url|uri|endpoint|path|file|filename|name|type|length|len|count|expiry|expires|expiresin|expiration|ttl|timeout|field|header|label|placeholder|enabled|required|policy|hint|limit|usage|provider|manager|store|storage|service|handler|regex|pattern)$/

const HARMLESS_VALUE = /^(?:null|nil|none|undefined|true|false|string|str|number|int|bool|boolean|any|unknown|bytes|required|optional)$/i

export function isSecretName(name: string): boolean {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  const joined = words.join('')
  if (!joined || DESCRIPTIVE_SUFFIX.test(joined)) {
    return false
  }
  if (STRONG_NAME.test(joined)) {
    return true
  }
  const last = words.at(-1) ?? ''
  return ['pass', 'auth', 'creds', 'dsn', 'jwt', 'bearer', 'salt'].includes(last) || (last === 'key' && words.length > 1 && !['primary', 'foreign', 'sort', 'cache', 'partition', 'row', 'public', 'i18n', 'storage', 'query'].includes(words.at(-2) ?? ''))
}

function redactKeyBlocks(text: string): string {
  return (
    text
      // A block cut off by the selection runs to the end of the text.
      .replace(/-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/gi, REDACTED)
      .replace(/---- BEGIN SSH2 ENCRYPTED PRIVATE KEY ----[\s\S]*?(?:---- END SSH2 ENCRYPTED PRIVATE KEY ----|$)/gi, REDACTED)
      .replace(/PuTTY-User-Key-File-\d+:[\s\S]*?(?:Private-MAC:[^\n]*|$)/gi, REDACTED)
      // A selection that starts inside a block.
      .replace(/(?:^|\n)(?:[A-Za-z0-9+/=]{16,}\s*\n)*\s*-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/gi, `\n${REDACTED}`)
  )
}

const KNOWN_TOKENS = [
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}/g,
  /\bwhsec_[A-Za-z0-9]{8,}/g,
  /\b(?:sk|rk|api)[-_][A-Za-z0-9_-]{8,}/gi,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bglpat-[A-Za-z0-9_-]{12,}/g,
  /\bxox[abposre]-[A-Za-z0-9-]{8,}/g,
  /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[A-Z0-9]{16}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\bnpm_[A-Za-z0-9]{20,}/g,
  /\bhf_[A-Za-z0-9]{20,}/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g,
  /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g
]

function redactKnownTokens(text: string): string {
  let result = text
  for (const pattern of KNOWN_TOKENS) {
    result = result.replace(pattern, REDACTED)
  }
  return result
    .replace(/\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@'"]{0,100}:)[^\s/@'"]+@/gi, `$1${REDACTED}@`)
    .replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, `$1${REDACTED}`)
    .replace(/\b(basic\s+)[A-Za-z0-9+/]{8,}={0,2}(?![A-Za-z])/gi, (match, scheme: string) =>
      /[0-9+/=]|[a-z][A-Z]/.test(match.slice(scheme.length)) ? `${scheme}${REDACTED}` : match
    )
}

const QUOTED = String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*(?:"|(?=\n)|$)|'(?:\\.|[^'\\\n])*(?:'|(?=\n)|$)|\x60(?:\\.|[^\x60\\])*(?:\x60|$)`

// name, optional closing quote or bracket, optional type annotation, operator.
const ASSIGNMENT = new RegExp(
  String.raw`(?<![A-Za-z0-9_$.-])-*([A-Za-z_$][A-Za-z0-9_$.-]{0,80})((?:\\?["'\x60])?\]?\)?\??[ \t]*(?::[ \t]*[A-Za-z_][\w.<>[\]| ]{0,40}?(?=[ \t]*=))?` +
    String.raw`[ \t]*(?::=|=>|\|\|=|\?\?=|=(?!=)|:(?!:))[ \t]*)`,
  'g'
)
const QUOTED_AT = new RegExp(String.raw`(?:[rbfu]|@|\$)?(${QUOTED})`, 'iy')
const ESCAPED_AT = /\\"((?:[^\\\n]|\\[^"\n])*)\\"/y
const BARE_AT = /[^\s,;)}\]&'"\x60<>]+/y

function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index
  return pattern.exec(text)
}

function maskQuoted(quoted: string): string {
  const quote = quoted.startsWith('"""') || quoted.startsWith("'''") ? quoted.slice(0, 3) : quoted[0]!
  const closed = quoted.length >= quote.length * 2 && quoted.endsWith(quote)
  const inner = quoted.slice(quote.length, closed ? -quote.length : undefined)
  if (!inner) {
    return quoted
  }
  return `${quote}${REDACTED}${closed ? quote : ''}`
}

function redactAssignments(text: string): string {
  let result = ''
  let copied = 0
  ASSIGNMENT.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ASSIGNMENT.exec(text))) {
    const [whole, name = '', operator = ''] = match
    if (!isSecretName(name)) {
      continue
    }
    let start = match.index + whole.length
    const colon = operator.trimEnd().endsWith(':')
    const rest = text.slice(start, start + 200)

    // Value on the following line, or a YAML block scalar.
    const nextLine = /^[|>]?[-+]?[ \t]*\n([ \t]+)/.exec(rest)
    if (nextLine) {
      const indent = nextLine[1]!
      const bodyStart = start + nextLine[0].length
      if (/^[|>]/.test(rest)) {
        let end = bodyStart
        while (end < text.length) {
          const lineEnd = text.indexOf('\n', end)
          const stop = lineEnd < 0 ? text.length : lineEnd
          if (end > bodyStart && !text.startsWith(indent, end)) break
          end = stop + 1
        }
        end = Math.min(end, text.length)
        const trailing = text[end - 1] === '\n' ? '\n' : ''
        result += text.slice(copied, bodyStart) + REDACTED + trailing
        copied = end
        ASSIGNMENT.lastIndex = end
        continue
      }
      if (colon && /^[\w"'-]+[ \t]*["']?:/.test(text.slice(bodyStart, bodyStart + 100))) {
        continue
      }
      start = bodyStart
    }

    // Fallback values such as process.env.X || "literal".
    const fallback = /^[A-Za-z_$][\w$.[\]'"()]{0,100}[ \t]*(?:\|\||\?\?|or)[ \t]*/.exec(text.slice(start, start + 120))
    if (fallback && matchAt(QUOTED_AT, text, start + fallback[0].length)) {
      start += fallback[0].length
    }

    const escaped = matchAt(ESCAPED_AT, text, start)
    if (escaped) {
      result += `${text.slice(copied, start)}\\"${REDACTED}\\"`
      copied = start + escaped[0].length
      ASSIGNMENT.lastIndex = copied
      continue
    }
    const quoted = matchAt(QUOTED_AT, text, start)
    if (quoted) {
      const literal = quoted[1]!
      result += text.slice(copied, start) + quoted[0].slice(0, quoted[0].length - literal.length) + maskQuoted(literal)
      copied = start + quoted[0].length
      ASSIGNMENT.lastIndex = copied
      continue
    }

    const scheme = /^(?:bearer|basic|token|digest|bot)[ \t]+/i.exec(text.slice(start, start + 12))
    const valueStart = start + (scheme?.[0].length ?? 0)
    if (text.startsWith(REDACTED, valueStart)) {
      continue
    }
    const bare = matchAt(BARE_AT, text, valueStart)
    if (!bare || HARMLESS_VALUE.test(bare[0])) {
      continue
    }
    // Leave references to the environment and calls readable.
    if (/^(?:process\.env|os\.environ|os\.getenv|import\.meta\.env|ENV\[)/.test(bare[0])) {
      continue
    }
    result += text.slice(copied, valueStart) + REDACTED
    copied = valueStart + bare[0].length
    ASSIGNMENT.lastIndex = copied
  }
  return result + text.slice(copied)
}

function redactOtherForms(text: string): string {
  return (
    text
      // <password>value</password>
      .replace(/<([A-Za-z_][\w.-]{0,60})>([^<\n]{1,2000})<\/\1>/g, (all, name: string) =>
        isSecretName(name) ? `<${name}>${REDACTED}</${name}>` : all
      )
      // --password value
      .replace(/(?<![\w-])(--?[A-Za-z][\w-]{1,60})([ \t]+)("[^"\n]*"|'[^'\n]*'|[^\s-][^\s]*)/g, (all, flag: string, gap: string, value: string) =>
        isSecretName(flag) ? `${flag}${gap}${/^["']/.test(value) ? maskQuoted(value) : REDACTED}` : all
      )
      // set("password", "value") and os.getenv("API_KEY", "value")
      .replace(/(["'])([A-Za-z_][\w.-]{1,60})\1([ \t]*,[ \t]*)("[^"\n]+"|'[^'\n]+')/g, (all, quote: string, name: string, gap: string, value: string) =>
        isSecretName(name) && !isSecretName(value.slice(1, -1)) ? `${quote}${name}${quote}${gap}${maskQuoted(value)}` : all
      )
      // ENV DB_PASSWORD value
      .replace(/^([ \t]*(?:ENV|setenv)[ \t]+)([A-Za-z_]\w*)([ \t]+)(\S.*)$/gm, (all, lead: string, name: string, gap: string) =>
        isSecretName(name) ? `${lead}${name}${gap}${REDACTED}` : all
      )
  )
}

export function redactCodeSecrets(text: string): string {
  return redactOtherForms(redactAssignments(redactKnownTokens(redactKeyBlocks(text))))
}

function fileName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? '').toLowerCase()
}

// Files whose whole content is key material.
export function isKeyFile(path: string): boolean {
  const name = fileName(path)
  return /\.(?:pem|key|p8|p12|pfx|jks|keystore|ppk|kdbx)$/.test(name) || /^(?:id_(?:rsa|dsa|ecdsa|ed25519)|\.netrc|_netrc|\.pgpass|\.git-credentials|\.htpasswd)$/.test(name)
}

export function isEnvFile(path: string): boolean {
  const name = fileName(path)
  return /^\.env(?:\.|$)/.test(name) || /\.env$/.test(name) || name === '.envrc' || name === '.dev.vars' || name === '.npmrc' || name === '.pypirc'
}

// In an env file every value is treated as secret.
export function redactEnvValues(text: string): string {
  return text.replace(/^([ \t]*(?:export[ \t]+)?[A-Za-z_/@][\w./:@-]*[ \t]*=[ \t]*)\S.*$/gm, `$1${REDACTED}`)
}
