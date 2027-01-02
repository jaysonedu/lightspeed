import { createServer } from 'node:http'
import { decide, GROUNDED_CASES, groundedProblem, probeModels, readLiveConfig, SESSION_CASES, streamProblem } from './live-model-checks.mjs'

const config = readLiveConfig(process.env)
const decision = decide(config, await probeModels(config.endpoint, config.required ? 10000 : 2000))

if (decision.action === 'skip') {
  console.log(`Live model check skipped. ${decision.detail}`)
  process.exit(0)
}
if (decision.action === 'fail') {
  console.error(`Live model check failed. ${decision.detail}`)
  process.exit(1)
}
const { model } = decision

async function quickCheck() {
  const response = await fetch(`${config.endpoint}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: 'Reply with the single word pong.' }] }),
    signal: AbortSignal.timeout(config.timeoutMs)
  })
  if (!response.ok) {
    throw new Error(`The endpoint returned ${response.status}.`)
  }
  const payload = await response.json()
  const text = String(payload.choices?.[0]?.message?.content ?? '')
  if (!text.trim()) {
    throw new Error('The model returned an empty reply.')
  }
  console.log(`Live model check ran against ${model}. Reply: ${text.slice(0, 200)}`)
}

if (!config.required) {
  try {
    await quickCheck()
    process.exit(0)
  } catch (error) {
    console.error(`Live model check failed against ${model}. ${error.message}`)
    process.exit(1)
  }
}

const { waitFor } = await import('./cdp.mjs')
const { assert, launch, removeDir, runSuite, tempDir } = await import('./security-harness.mjs')
const { closeServer, listen } = await import('./servers.mjs')

const server = createServer((request, response) => {
  const page = GROUNDED_CASES[Number(request.url.slice(1))]
  if (!page) {
    response.writeHead(404)
    response.end()
    return
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  response.end(`<!doctype html><title>${page.title}</title><p>${page.text}</p>`)
})
const origin = `http://127.0.0.1:${await listen(server)}`

await runSuite(
  'Live model check',
  async (check) => {
    const profile = tempDir('live')
    const app = await launch(profile, {
      LIGHTSPEED_PROVIDER: 'local',
      LIGHTSPEED_LOCAL_BASE_URL: config.endpoint,
      LIGHTSPEED_LOCAL_MODEL: model
    })
    await app.run(`window.__chunks = []; window.lightspeed.onAssistantEvent((event) => {
      if (event.type === 'token') window.__chunks.push(event.text)
      else window.__state = event.snapshot
    }); true`)

    const ask = async (question) => {
      const started = Date.now()
      const before = (await app.api('getAssistantState')).messages.length
      await app.run('window.__chunks = []; window.__state = null; true')
      await app.fill('#assistant-input', question)
      await app.run(`document.getElementById('assistant-form').requestSubmit()`)
      const state = await waitFor(
        async () => {
          const snapshot = await app.run(`window.__state ?? null`)
          return snapshot && snapshot.status !== 'streaming' && snapshot.messages.length > before ? snapshot : null
        },
        config.timeoutMs,
        `a reply to "${question}"`
      ).catch(async (error) => {
        await app.api('cancelAssistant')
        throw error
      })
      const chunks = await app.run('window.__chunks')
      const result = {
        chunks,
        prompt: state.messages.at(-2)?.content ?? '',
        context: state.messages.at(-2)?.context ?? '',
        reply: state.messages.at(-1)?.content ?? '',
        status: state.status,
        error: state.error
      }
      console.log(`[${model}] ${question}\n  -> ${JSON.stringify(result.reply)} (${chunks.length} chunks, ${Date.now() - started} ms)`)
      return result
    }

    await check('the app lists the model', async () => {
      const state = await app.api('getAssistantState')
      assert(state.models.includes(model) && state.settings.model === model, `${model} is not selected.`)
    })

    await check('a reply streams in chunks', async () => {
      const problem = streamProblem(await ask('Count from one to ten in words, separated by commas.'))
      assert(!problem, problem)
    })

    await check('a reply uses the page context', async () => {
      // One miss is tolerated because sampling varies.
      const problems = []
      for (const [index, testCase] of GROUNDED_CASES.entries()) {
        await app.navigate(`${origin}/${index}`)
        await waitFor(async () => (await app.text('#status-page')) === testCase.title, 15000, testCase.title)
        await app.click('#ask-page')
        await waitFor(async () => (await app.text('#assistant-context-preview')).includes(testCase.text), 10000, 'the preview')
        const problem = groundedProblem(testCase, await ask(testCase.question))
        if (!problem) {
          return
        }
        problems.push(problem)
        console.log(`  missed: ${problem}`)
        if (problems.length > 1) break
      }
      throw new Error(problems.join(' '))
    })

    for (const index of [0, 2]) {
      await app.navigate(`${origin}/${index}`)
      await waitFor(async () => (await app.text('#status-page')) === GROUNDED_CASES[index].title, 15000, GROUNDED_CASES[index].title)
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
    for (const { question, sent, expected } of SESSION_CASES) {
      await check(`session awareness: ${question}`, async () => {
        let result = await ask(question)
        assert(result.context.includes(sent), `The session context is missing "${sent}": ${result.context}`)
        if (!expected.test(result.reply)) result = await ask(question)
        assert(result.status === 'idle' && expected.test(result.reply), `Unexpected reply: ${result.error || result.reply}`)
      })
    }

    await app.quit()
    removeDir(profile)
    await closeServer(server)
  },
  600000
)
