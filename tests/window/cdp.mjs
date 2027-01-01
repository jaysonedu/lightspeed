export async function waitFor(check, timeoutMs = 15000, label = 'condition') {
  const started = Date.now()
  let lastError = null
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check()
      if (value) {
        return value
      }
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const detail = lastError instanceof Error ? ` ${lastError.message}` : ''
  throw new Error(`Timed out waiting for ${label}.${detail}`)
}

export async function listTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(2000)
  })
  if (!response.ok) {
    throw new Error(`Chrome DevTools returned ${response.status}.`)
  }
  return response.json()
}

export async function connectTarget(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close()
      reject(new Error('Timed out opening the DevTools socket.'))
    }, 5000)
    socket.addEventListener('open', () => {
      clearTimeout(timer)
      resolve()
    })
    socket.addEventListener('error', () => {
      clearTimeout(timer)
      reject(new Error('Could not open the DevTools socket.'))
    })
  })

  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    if (message.id && pending.has(message.id)) {
      const { resolve, reject, timer } = pending.get(message.id)
      pending.delete(message.id)
      clearTimeout(timer)
      if (message.error) {
        reject(new Error(message.error.message || 'DevTools command failed.'))
        return
      }
      resolve(message.result)
    }
  })
  socket.addEventListener('close', () => {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('The DevTools socket closed.'))
    }
    pending.clear()
  })

  return {
    send(method, params = {}) {
      const id = ++nextId
      socket.send(JSON.stringify({ id, method, params }))
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`DevTools command ${method} timed out.`))
        }, 10000)
        pending.set(id, { resolve, reject, timer })
      })
    },
    close() {
      socket.close()
    }
  }
}

export async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  })
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.exception?.description || result.exceptionDetails.text
    throw new Error(text || 'Renderer evaluation failed.')
  }
  return result.result?.value
}
