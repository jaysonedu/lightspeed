import { createServer } from 'node:http'

export function listen(server) {
  return new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('The test server did not bind a port.'))
        return
      }
      resolve(address.port)
    })
  })
}

export function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.closeAllConnections?.()
    server.close((error) => (error ? reject(error) : resolve()))
  })
}

export async function startPageServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/second') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(`<!doctype html><html><head><title>Second Page</title></head><body><p>Second page body</p></body></html>`)
      return
    }
    if (url.pathname === '/files/report.txt') {
      const body = 'Lightspeed download report\n'
      response.writeHead(200, {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': 'attachment; filename="report.txt"',
        'content-length': Buffer.byteLength(body)
      })
      response.end(body)
      return
    }
    if (url.pathname === '/files/slow.bin') {
      const chunks = 12
      const chunk = Buffer.alloc(2048, 7)
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment; filename="slow.bin"',
        'content-length': chunks * chunk.length
      })
      let sent = 0
      const timer = setInterval(() => {
        if (response.destroyed) {
          clearInterval(timer)
          return
        }
        response.write(chunk)
        sent += 1
        if (sent >= chunks) {
          clearInterval(timer)
          response.end()
        }
      }, 180)
      request.on('close', () => clearInterval(timer))
      return
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(`<!doctype html>
<html>
  <head><title>Context Page</title></head>
  <body>
    <h1>Visible heading for Lightspeed</h1>
    <p id="copy">Selectable sentence on the page.</p>
    <form>
      <label>Password <input id="password" name="password" type="password" value="hunter2" autocomplete="current-password" /></label>
    </form>
    <script>
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('copy'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    </script>
  </body>
</html>`)
  })
  const port = await listen(server)
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => closeServer(server)
  }
}

export async function startFakeModelServer() {
  const requests = []
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      requests.push({ url: request.url ?? '', body })
      if ((request.url ?? '').endsWith('/models')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ data: [{ id: 'llama3.2' }] }))
        return
      }
      if ((request.url ?? '').endsWith('/chat/completions')) {
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache'
        })
        response.write('data: {"choices":[{"delta":{"content":"Window"}}]}\n\n')
        response.write('data: {"choices":[{"delta":{"content":" reply"}}]}\n\n')
        response.write('data: [DONE]\n\n')
        response.end()
        return
      }
      response.writeHead(404)
      response.end('not found')
    })
  })
  const port = await listen(server)
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => closeServer(server)
  }
}

export async function freePort() {
  const server = createServer()
  const port = await listen(server)
  await closeServer(server)
  return port
}
