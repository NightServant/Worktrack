/**
 * Where "OpenAI-compatible" providers stop agreeing with each other.
 *
 * Every client in this directory sends the same request to whichever host the
 * environment names, and that works until a provider spells one field its own
 * way. Those differences live here, so the three callers cannot drift.
 */

export type ReasoningEffort = 'low' | 'medium' | 'high'

function isHost(baseUrl: string, domain: string): boolean {
  try {
    const host = new URL(baseUrl).hostname
    return host === domain || host.endsWith(`.${domain}`)
  } catch {
    return false
  }
}

/**
 * The `reasoning_effort` field for this provider and model, or nothing.
 *
 * MISTRAL TAKES DIFFERENT VALUES PER MODEL (docs.mistral.ai, 2026-12-30).
 * Medium and Small document `high` and `none` only. Large 4 documents `low`,
 * `medium` and `high`, refuses `none`, and defaults to `high` when the field
 * is absent. So `low`, which every caller here asks for, means `none` on the
 * first two and stays `low` on the third.
 *
 * ANY OTHER MISTRAL MODEL GETS NO FIELD: nothing documents that it accepts
 * one, and a rejected field costs the whole answer.
 *
 * Every other provider gets exactly what it got before.
 */
export function reasoningParams(
  baseUrl: string,
  model: string,
  effort: ReasoningEffort | undefined
): { reasoning_effort?: ReasoningEffort | 'none' } {
  if (!effort) return {}
  if (!isHost(baseUrl, 'mistral.ai')) return { reasoning_effort: effort }
  if (/^mistral-large/i.test(model)) return { reasoning_effort: effort }
  if (/^mistral-(medium|small)/i.test(model)) {
    return { reasoning_effort: effort === 'high' ? 'high' : 'none' }
  }
  return {}
}

export interface CallLimits {
  timeoutMs: number
  maxReplyTokens: number
  /** How long to pause before each new try when a shared free host is full. */
  busyWaitsMs: readonly number[]
}

/**
 * How long to wait and how much to accept, for this provider and model.
 *
 * TWO EXCEPTIONS, EACH ONE MODEL ON ONE HOST, NOT A NEW DEFAULT. The caller's
 * own limits are deliberate and short; these two cannot meet them.
 *
 * FREE GLM 5.3 (Gabe, 2026-12-30: "give me the glm 5.3 free"). OpenRouter publishes about 44 tokens a
 * second for it and 3.5 seconds to the first one, so a full answer of 1,200
 * tokens lands around the thirty-second mark before any thinking is counted.
 *
 * IT ALWAYS THINKS, even at `low`, and the thinking spends the same ceiling as
 * the answer. A ceiling sized for the answer alone cuts the JSON short, which
 * costs the whole run. 4,000 is about what 90 seconds can produce.
 *
 * IT IS ALSO REFUSED MORE OFTEN. One host serves the free version to everybody,
 * so a 429 usually means that host is full, not that this account did anything.
 * Two more tries, because every refusal still counts against the fifty a day.
 *
 * Only the free version: nothing here has been measured against the paid one.
 *
 * GPT-OSS 120B ON CLOUDFLARE ran past thirty seconds in production the same
 * day. The model is quick elsewhere, so this is the host: published reports run
 * from about 60 tokens a second to single calls of over a minute. Only the wait
 * changes. The reply ceiling was sized for this very model and still fits.
 */
export function callLimits(baseUrl: string, model: string, usual: CallLimits): CallLimits {
  if (isHost(baseUrl, 'openrouter.ai') && /^z-ai\/glm-5\.3:free$/i.test(model)) {
    return { timeoutMs: 90_000, maxReplyTokens: 4_000, busyWaitsMs: [5_000, 15_000] }
  }
  if (isHost(baseUrl, 'api.cloudflare.com') && /^@cf\/openai\/gpt-oss-120b$/i.test(model)) {
    return { ...usual, timeoutMs: 90_000 }
  }
  return usual
}

/**
 * When this account's own free quota comes back, or null if a 429 was not that.
 *
 * OpenRouter sends `X-RateLimit-Reset`, in milliseconds since the epoch, on its
 * own per-minute and per-day limits and never for a provider that is full
 * (openrouter.ai/docs/api_reference/errors-and-debugging, 2026-12-30). So the
 * header alone says whether trying again can help.
 */
export function quotaResetsAt(headers: Headers): number | null {
  const at = Number(headers.get('x-ratelimit-reset'))
  return Number.isFinite(at) && at > 0 ? at : null
}

/**
 * The answer in a reply, or null when there is none.
 *
 * Usually `content` is a string. Mistral sends a LIST when a model reasoned:
 * a `thinking` part followed by `text` parts. Only the text is the answer; the
 * thinking can contain braces of its own and would corrupt the JSON.
 */
export function messageText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  const text = content
    .map((part: unknown) => {
      if (typeof part !== 'object' || part === null) return ''
      const { type, text } = part as { type?: unknown; text?: unknown }
      return type === 'text' && typeof text === 'string' ? text : ''
    })
    .join('')
  return text || null
}
