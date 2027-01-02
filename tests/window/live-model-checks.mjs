// Pure helpers for the live model check, kept apart so they can be unit tested.

export function readLiveConfig(env) {
  const timeout = Number(env.LIGHTSPEED_LIVE_MODEL_TIMEOUT_MS)
  return {
    endpoint: (env.LIGHTSPEED_LOCAL_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/+$/, ''),
    model: env.LIGHTSPEED_LOCAL_MODEL?.trim() || '',
    required: ['1', 'true'].includes((env.LIGHTSPEED_REQUIRE_LIVE_MODEL ?? '').toLowerCase()),
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 90000
  }
}

export function pickModel(models, wanted) {
  if (!wanted) {
    return models[0] ?? ''
  }
  return models.find((id) => id === wanted || id === `${wanted}:latest`) ?? ''
}

export async function probeModels(endpoint, timeoutMs, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(`${endpoint}/models`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) {
      return { models: [], problem: `The local model endpoint returned ${response.status}.` }
    }
    const payload = await response.json()
    const models = Array.isArray(payload?.data) ? payload.data.map((item) => item?.id).filter(Boolean) : []
    return { models, problem: models.length ? '' : 'The local model endpoint lists no models.' }
  } catch {
    return { models: [], problem: 'No local open-source model is running on this machine.' }
  }
}

// Decides whether to run, skip, or fail before any model call.
export function decide(config, probe) {
  const model = probe.problem ? '' : pickModel(probe.models, config.model)
  if (model) {
    return { action: 'run', model }
  }
  const detail = probe.problem || `Model ${config.model} is not available. Found: ${probe.models.join(', ')}.`
  return { action: config.required ? 'fail' : 'skip', detail }
}

// Invented facts, so a correct answer can only come from the supplied context.
export const GROUNDED_CASES = [
  {
    title: 'Zorvath Observatory',
    text: 'The Zorvath Observatory is located in the city of Quillmere. It opened in 1987. Its main telescope is called Brindlewick.',
    question: 'According to the page, in which city is the Zorvath Observatory located? Answer in one short sentence.',
    expected: /quill\s*-?\s*mere/i
  },
  {
    title: 'Team handbook',
    text: 'The mascot of the Fennimore Robotics team is a purple giraffe named Tobias. The team meets on Thursdays.',
    question: 'According to the page, what animal is the team mascot? Answer in one short sentence.',
    expected: /giraffe/i
  },
  {
    title: 'Harbor ferry',
    text: 'The ferry from Port Alder to Vessik Island leaves every morning at 7:45. Tickets cost 12 credits. The captain is named Marisol.',
    question: 'According to the page, what is the name of the ferry captain? Answer in one short sentence.',
    expected: /marisol/i
  }
]

export function streamProblem({ chunks, reply, status, error }) {
  if (status !== 'idle' || error) {
    return `The reply failed: ${error || status}`
  }
  if (!reply.trim()) {
    return 'The reply was empty.'
  }
  if (chunks.length < 2) {
    return `Expected several streamed chunks but got ${chunks.length}.`
  }
  if (chunks.join('') !== reply) {
    return 'The streamed chunks do not add up to the final reply.'
  }
  return ''
}

export function groundedProblem(testCase, { prompt, reply, status, error }) {
  if (status !== 'idle' || error) {
    return `The reply failed: ${error || status}`
  }
  if (!prompt.includes(testCase.text)) {
    return 'The page text was not sent to the model.'
  }
  return testCase.expected.test(reply) ? '' : `The reply does not use the page: ${JSON.stringify(reply.slice(0, 200))}`
}

// Asked without attaching any context, after visiting page 0 and then page 2.
export const SESSION_CASES = [
  // Naming the host is as valid as naming the page.
  { question: 'what website am i currently on', sent: 'Title: Harbor ferry', expected: /harbor|ferry|127\.0\.0\.1|localhost|port alder|vessik/i },
  { question: 'On the page I visited earlier, in which city is the Zorvath Observatory located?', sent: 'Quillmere', expected: /quill\s*-?\s*mere/i }
]
