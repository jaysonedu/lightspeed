import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
// @ts-expect-error The live check helpers are plain JavaScript.
import * as checks from './window/live-model-checks.mjs'

const { SESSION_CASES, decide, GROUNDED_CASES, groundedProblem, pickModel, probeModels, readLiveConfig, streamProblem } = checks
const optional = readLiveConfig({})
const required = readLiveConfig({ LIGHTSPEED_REQUIRE_LIVE_MODEL: '1', LIGHTSPEED_LOCAL_MODEL: 'qwen2.5:1.5b' })

describe('live model check', () => {
  it('reads its configuration', () => {
    expect(optional).toEqual({ endpoint: 'http://127.0.0.1:11434/v1', model: '', required: false, timeoutMs: 90000 })
    expect(required.required).toBe(true)
    expect(readLiveConfig({ LIGHTSPEED_LOCAL_BASE_URL: 'http://x/v1/', LIGHTSPEED_LIVE_MODEL_TIMEOUT_MS: '500' })).toMatchObject({
      endpoint: 'http://x/v1',
      timeoutMs: 500
    })
  })

  it('picks the requested model', () => {
    expect(pickModel(['a', 'b'], '')).toBe('a')
    expect(pickModel(['a', 'b:latest'], 'b')).toBe('b:latest')
    expect(pickModel(['a'], 'b')).toBe('')
  })

  it('skips by default and fails when required', () => {
    const missing = { models: [], problem: 'down' }
    expect(decide(optional, missing).action).toBe('skip')
    expect(decide(required, missing).action).toBe('fail')
    expect(decide(required, { models: ['other'], problem: '' })).toMatchObject({ action: 'fail' })
    expect(decide(required, { models: ['qwen2.5:1.5b'], problem: '' })).toEqual({ action: 'run', model: 'qwen2.5:1.5b' })
  })

  it('reports probe problems', async () => {
    const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })
    expect(await probeModels('http://x', 100, reply({ data: [{ id: 'm' }] }))).toEqual({ models: ['m'], problem: '' })
    expect((await probeModels('http://x', 100, reply({ data: null }))).problem).toContain('no models')
    expect((await probeModels('http://x', 100, reply({}, 500))).problem).toContain('500')
    expect((await probeModels('http://x', 100, () => Promise.reject(new Error('no')))).problem).toContain('No local')
  })

  it('exits nonzero when a required model is missing', () => {
    const run = (flag: string) =>
      spawnSync(process.execPath, ['tests/window/live-model.mjs'], {
        encoding: 'utf8',
        env: { ...process.env, LIGHTSPEED_LOCAL_BASE_URL: 'http://127.0.0.1:9/v1', LIGHTSPEED_REQUIRE_LIVE_MODEL: flag }
      })
    expect(run('').status).toBe(0)
    const failed = run('1')
    expect(failed.status).toBe(1)
    expect(failed.stderr).toContain('Live model check failed')
  })

  it('judges streaming', () => {
    const ok = { chunks: ['one', ', two'], reply: 'one, two', status: 'idle', error: null }
    expect(streamProblem(ok)).toBe('')
    expect(streamProblem({ ...ok, chunks: ['one, two'] })).toContain('several')
    expect(streamProblem({ ...ok, reply: 'other' })).toContain('add up')
    expect(streamProblem({ ...ok, reply: ' ' })).toContain('empty')
    expect(streamProblem({ ...ok, status: 'error', error: 'boom' })).toContain('boom')
  })

  it('has session cases grounded in the pages', () => {
    expect(SESSION_CASES[0].expected.test(GROUNDED_CASES[2].title)).toBe(true)
    expect(SESSION_CASES[1].expected.test(GROUNDED_CASES[0].text)).toBe(true)
    expect(SESSION_CASES[0].expected.test('You are on 127.0.0.1:34181.')).toBe(true)
    expect(SESSION_CASES[0].sent).toContain(GROUNDED_CASES[2].title)
    expect(GROUNDED_CASES[0].text).toContain(SESSION_CASES[1].sent)
    for (const item of SESSION_CASES) expect(item.expected.test(item.question)).toBe(false)
  })

  it('judges grounding loosely', () => {
    const [first] = GROUNDED_CASES
    const ok = { prompt: `Visible text: ${first.text}`, reply: 'It is in QUILLMERE.', status: 'idle', error: null }
    expect(groundedProblem(first, ok)).toBe('')
    expect(groundedProblem(first, { ...ok, reply: 'Paris' })).toContain('does not use')
    expect(groundedProblem(first, { ...ok, prompt: first.question })).toContain('not sent')
    for (const item of GROUNDED_CASES) {
      expect(item.expected.test(item.text)).toBe(true)
      expect(item.expected.test(item.question)).toBe(false)
    }
  })
})
