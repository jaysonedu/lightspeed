const endpoint = process.env.LIGHTSPEED_LOCAL_BASE_URL || 'http://127.0.0.1:11434/v1'

async function probe() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2000)
  try {
    const response = await fetch(`${endpoint.replace(/\/+$/, '')}/models`, { signal: controller.signal })
    if (!response.ok) {
      return { ran: false, detail: `The local model endpoint returned ${response.status}.` }
    }
    const payload = await response.json()
    const models = Array.isArray(payload.data) ? payload.data.map((item) => item.id).filter(Boolean) : []
    return { ran: true, models }
  } catch {
    return { ran: false, detail: 'No local open-source model is running on this machine.' }
  } finally {
    clearTimeout(timer)
  }
}

const result = await probe()
if (!result.ran) {
  console.log(`Live model check skipped. ${result.detail}`)
  process.exit(0)
}

const model = result.models[0] || process.env.LIGHTSPEED_LOCAL_MODEL || 'llama3.2'
const chat = await fetch(`${endpoint.replace(/\/+$/, '')}/chat/completions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    model,
    stream: false,
    messages: [{ role: 'user', content: 'Reply with the single word pong.' }]
  })
})

if (!chat.ok) {
  console.log(`Live model check ran and the endpoint returned ${chat.status}.`)
  process.exit(0)
}

const payload = await chat.json()
const text = payload.choices?.[0]?.message?.content ?? ''
console.log(`Live model check ran against ${model}. Reply: ${String(text).slice(0, 200)}`)
