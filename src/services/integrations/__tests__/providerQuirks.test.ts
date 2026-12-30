import { afterEach, describe, it, expect, vi } from 'vitest'
import { callLimits, messageText, reasoningParams } from '../providerQuirks'
import { tailorCv } from '../tailoring'
import { askForJson } from '../llm'
import { digestPosting } from '../postingDigest'
import type { IntegrationConfig } from '../config'

const MISTRAL = 'https://api.mistral.ai/v1'

const config = (model: string, baseUrl = MISTRAL): IntegrationConfig => ({
  tailoring: { baseUrl, apiKey: 'k', model },
  esco: { baseUrl: 'https://example.test', enabled: false },
})

const answering = (content: unknown) =>
  vi.fn(async (_url: string, _init: RequestInit) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })
  )

const sent = (fetchImpl: ReturnType<typeof answering>) =>
  JSON.parse(fetchImpl.mock.calls[0][1].body as string)

/** What a reasoning Mistral model sends back: a list, thinking first. */
const chunks = (json: string) => [
  { type: 'thinking', thinking: [{ type: 'text', text: 'Maybe {"summary": "no"}?' }] },
  { type: 'text', text: json },
]

describe('reasoning effort, per provider', () => {
  it.each([
    ['mistral-medium-3-5', { reasoning_effort: 'none' }],
    ['mistral-small-2603', { reasoning_effort: 'none' }],
    ['mistral-medium-latest', { reasoning_effort: 'none' }],
    // Large 4 refuses `none`, and defaults to `high` when nothing is sent.
    ['mistral-large-4-0', { reasoning_effort: 'low' }],
    ['ministral-8b-latest', {}],
  ])('asks %s for what it documents', (model, expected) => {
    expect(reasoningParams(MISTRAL, model, 'low')).toEqual(expected)
  })

  it('leaves every other provider exactly as it was', () => {
    expect(reasoningParams('https://api.groq.com/openai/v1', 'openai/gpt-oss-120b', 'low')).toEqual({
      reasoning_effort: 'low',
    })
    // The MODEL is Mistral's but the host is not, and the host reads the field.
    expect(
      reasoningParams('https://openrouter.ai/api/v1', 'mistral-medium-3-5', 'low')
    ).toEqual({ reasoning_effort: 'low' })
    expect(reasoningParams('https://notmistral.ai/v1', 'mistral-medium-3-5', 'low')).toEqual({
      reasoning_effort: 'low',
    })
  })

  it('sends nothing when nothing was asked for', () => {
    expect(reasoningParams(MISTRAL, 'mistral-medium-3-5', undefined)).toEqual({})
  })
})

describe('reading the answer', () => {
  it('takes a string as it is and only the text of a list', () => {
    expect(messageText('{"a":1}')).toBe('{"a":1}')
    expect(messageText(chunks('{"a":1}'))).toBe('{"a":1}')
  })

  it('answers null when there is no text', () => {
    for (const content of [undefined, null, 7, [], [{ type: 'thinking', thinking: [] }], [null]]) {
      expect(messageText(content)).toBeNull()
    }
  })
})

describe('all three clients speak to Mistral', () => {
  it('tailoring', async () => {
    const reply = {
      summary: null,
      suggestions: [{ section: 'Work', before: 'old', after: 'new', reason: 'because' }],
    }
    const fetchImpl = answering(chunks(JSON.stringify(reply)))
    const result = await tailorCv(
      { cvText: 'old', jobDescription: 'jd' },
      { config: config('mistral-medium-3-5'), fetchImpl: fetchImpl as unknown as typeof fetch }
    )
    expect(sent(fetchImpl).reasoning_effort).toBe('none')
    expect(result.ok).toBe(true)
  })

  it('CV writing and the wizard', async () => {
    const fetchImpl = answering(chunks('{"role":"Engineer"}'))
    const result = await askForJson(
      { task: 'cv', system: 's', user: 'u', reasoningEffort: 'low' },
      { config: config('mistral-medium-3-5'), fetchImpl: fetchImpl as unknown as typeof fetch }
    )
    expect(sent(fetchImpl).reasoning_effort).toBe('none')
    expect(result).toEqual({ ok: true, data: { role: 'Engineer' } })
  })

  it('the posting digest', async () => {
    const fetchImpl = answering(chunks('{"role":"Engineer"}'))
    const result = await digestPosting('Engineer wanted in Makati.', {
      config: config('mistral-medium-3-5'),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(sent(fetchImpl).reasoning_effort).toBe('none')
    expect(result.usedModel).toBe(true)
  })
})

describe('the one slow model', () => {
  const OPENROUTER = 'https://openrouter.ai/api/v1'
  const GLM = 'z-ai/glm-5.3:free'
  const GROQ = 'https://api.groq.com/openai/v1'
  const input = { cvText: 'I built sites.', jobDescription: 'Build sites.' }

  /** A provider that never answers, and rejects the way `fetch` does when cut off. */
  const silent = () =>
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal!.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          )
        })
    )

  afterEach(() => vi.useRealTimers())

  it('changes the limits for free GLM 5.3 and for nothing else', () => {
    const usual = { timeoutMs: 1, maxReplyTokens: 2 }
    expect(callLimits(OPENROUTER, GLM, usual)).toEqual({ timeoutMs: 90_000, maxReplyTokens: 4_000 })
    for (const [host, model] of [
      [OPENROUTER, 'z-ai/glm-5.3'],
      [OPENROUTER, 'openai/gpt-oss-120b'],
      [GROQ, 'openai/gpt-oss-120b'],
      ['https://notopenrouter.ai/api/v1', GLM],
      ['not a url', GLM],
    ]) {
      expect(callLimits(host, model, usual)).toBe(usual)
    }
  })

  it.each([
    [GLM, OPENROUTER, 90_000],
    ['openai/gpt-oss-120b', GROQ, 30_000],
  ])('waits for %s as long as it needs and no longer', async (model, host, limit) => {
    vi.useFakeTimers()
    const done = vi.fn()
    const run = tailorCv(input, {
      config: config(model, host),
      fetchImpl: silent() as unknown as typeof fetch,
    }).then((result) => {
      done()
      return result
    })

    await vi.advanceTimersByTimeAsync(limit - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await run).toEqual({
      ok: false,
      reason: 'network',
      message: 'The tailoring provider took too long.',
    })
  })

  it('sends GLM its larger ceiling and the lowest effort it accepts', async () => {
    const fetchImpl = answering('{"summary":"ok","suggestions":[]}')
    const result = await tailorCv(input, {
      config: config(GLM, OPENROUTER),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(result.ok).toBe(true)
    expect(sent(fetchImpl)).toMatchObject({
      model: GLM,
      max_tokens: 4_000,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
    })
  })
})
