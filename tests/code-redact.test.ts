import { describe, expect, it } from 'vitest'
import { isEnvFile, isKeyFile, isSecretName, redactCodeSecrets, redactEnvValues } from '../src/main/context/code-redact'

const V = 'zq81xv42'
const pem = (kind: string): string => `-----BEGIN ${kind}-----\nMIIE${V}AAAAAAAAAAAA\nBBBBBBBBBBBBBBBBBBBB\n-----END ${kind}-----`

describe('code secret redaction', () => {
  it.each([
    `const password = "${V}"`,
    `let apiKey = '${V}';`,
    `client_secret = "${V} with spaces"`,
    `token = \`${V}\``,
    `{"password": "${V}"}`,
    `{'access_token': '${V}'}`,
    `config = { dbPassword: "${V}", port: 1 }`,
    `const secret: string = "${V}"`,
    `API_KEY: str = "${V}"`,
    `token := "${V}"`,
    `'password' => '${V}'`,
    `os.environ["GITHUB_TOKEN"] = "${V}"`,
    `self.auth_token = r"${V}"`,
    `password = """${V}\nmore"""`,
    `password = "esc\\"${V}"`,
    `password = "${V}`,
    `const password =\n  "${V}"`,
    `const key2 = 1; const apiKey = process.env.API_KEY || "${V}"`,
    `secret = os.getenv("X") or '${V}'`,
    `body = "{\\"password\\":\\"${V}\\"}"`,
    `DB_PASSWORD=${V}`,
    `export STRIPE_SECRET_KEY=${V}`,
    `SERVICE_KEY=${V}`,
    `password: ${V}`,
    `private_key: |\n  ${V}\n  more\nname: ok`,
    `spring.datasource.password=${V}`,
    `Server=db;User Id=sa;Password=${V};`,
    `https://example.com/cb?access_token=${V}&x=1`,
    `postgres://admin:${V}@db.local/app`,
    `redis://:${V}@cache:6379`,
    `Authorization: Bearer ${V}`,
    `headers["Authorization"] = "Basic ${V}"`,
    `curl -H 'Authorization: token ${V}' https://x`,
    `use Bearer ${V} here`,
    `<password>${V}</password>`,
    `mysql --password ${V} db`,
    `tool --api-key=${V}`,
    `define('DB_PASSWORD', '${V}');`,
    `os.getenv("API_KEY", "${V}")`,
    `ENV DB_PASSWORD ${V}`,
    `passwd=${V}`,
    `DB_PASS=${V}`,
    `credentials: "${V}"`,
    `Cookie: sid=${V}`,
    pem('PRIVATE KEY'),
    pem('RSA PRIVATE KEY'),
    pem('OPENSSH PRIVATE KEY'),
    pem('ENCRYPTED PRIVATE KEY'),
    pem('PGP PRIVATE KEY BLOCK'),
    `-----BEGIN EC PRIVATE KEY-----\n${V}`,
    `code\nMIIE${V}AAAAAAAAAAAA\n-----END RSA PRIVATE KEY-----\nafter`,
    `---- BEGIN SSH2 ENCRYPTED PRIVATE KEY ----\n${V}\n---- END SSH2 ENCRYPTED PRIVATE KEY ----`,
    `PuTTY-User-Key-File-3: ssh-rsa\nPrivate-Lines: 1\n${V}\nPrivate-MAC: abc`
  ])('redacts %s', (input) => {
    const output = redactCodeSecrets(input)
    expect(output).not.toContain(V)
    expect(output).toContain('[redacted]')
    expect(redactCodeSecrets(output)).toBe(output)
  })

  const filler = 'a1B2'.repeat(10)
  it.each([
    ['sk', '-', filler],
    ['sk', '_live_', filler],
    ['whsec', '_', filler],
    ['ghp', '_', filler],
    ['github', '_pat_', filler],
    ['glpat', '-', filler],
    ['xoxb', '-', filler],
    ['AKIA', '', 'ABCDEFGHIJ234567'],
    ['AIza', '', filler],
    ['npm', '_', filler],
    ['hf', '_', filler],
    ['SG', '.', `${filler}.${filler}`],
    ['eyJ', 'hbGciOi', `.${filler}.sig`],
    ['https://hooks.slack.com', '/services/', 'T000/B000/XXXX']
  ])('redacts known token format %s%s', (head, middle, tail) => {
    expect(redactCodeSecrets(`value ${head}${middle}${tail} end`)).toBe('value [redacted] end')
  })

  it('keeps the surrounding code', () => {
    expect(redactCodeSecrets(`const password = "${V}"; run()`)).toBe('const password = "[redacted]"; run()')
    expect(redactCodeSecrets(`before\n${pem('RSA PRIVATE KEY')}\nafter`)).toBe('before\n[redacted]\nafter')
    expect(redactCodeSecrets(`secret: |\n  ${V}\nname: ok`)).toBe('secret: |\n  [redacted]\nname: ok')
    expect(redactCodeSecrets(`{"password":"${V}","user":"ada"}`)).toBe('{"password":"[redacted]","user":"ada"}')
  })

  it.each([
    'const value = 1',
    'function add(a: number, b: number) { return a + b }',
    'type User = { name: string; password: string }',
    'const apiKey = process.env.API_KEY',
    'password = ""',
    'token = null',
    'if (password === other) {}',
    'const primaryKey = "id"',
    'tokenUrl = "https://example.com/oauth"',
    'A basic configuration for authors',
    'author = "Ada"',
    'https://example.com:8080/path',
    '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'
  ])('leaves %s alone', (input) => {
    expect(redactCodeSecrets(input)).toBe(input)
  })

  it('classifies names', () => {
    expect(isSecretName('x-api-key')).toBe(true)
    expect(isSecretName('AWS_SECRET_ACCESS_KEY')).toBe(true)
    expect(isSecretName('refreshToken')).toBe(true)
    expect(isSecretName('passenger')).toBe(false)
    expect(isSecretName('key')).toBe(false)
    expect(isSecretName('token_count')).toBe(false)
  })

  it('recognizes env and key files', () => {
    for (const path of ['.env', 'app/.env.local', 'C:\\app\\.ENV', 'prod.env', '.npmrc']) expect(isEnvFile(path)).toBe(true)
    for (const path of ['env.ts', 'environment.md', '.environment']) expect(isEnvFile(path)).toBe(false)
    for (const path of ['server.pem', '~/.ssh/id_ed25519', 'tls.KEY']) expect(isKeyFile(path)).toBe(true)
    expect(isKeyFile('id_rsa.pub')).toBe(false)
  })

  it('redacts every value in an env file', () => {
    expect(redactEnvValues('# comment\nHOST=db\nexport PORT = "5432"\nEMPTY=')).toBe(
      '# comment\nHOST=[redacted]\nexport PORT = [redacted]\nEMPTY='
    )
  })

  it('stays fast on hostile input', () => {
    const started = Date.now()
    for (const input of ['a'.repeat(60000), 'a.'.repeat(30000), 'password="'.repeat(5000), 'token: a '.repeat(6000), 'AAAA'.repeat(4).concat('\n').repeat(3000), 'eyJ'.repeat(20000)]) {
      redactCodeSecrets(input)
    }
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
