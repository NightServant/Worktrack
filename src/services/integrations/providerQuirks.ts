/**
 * Where "OpenAI-compatible" providers stop agreeing with each other.
 *
 * Every client in this directory sends the same request to whichever host the
 * environment names, and that works until a provider spells one field its own
 * way. Those differences live here, so the three callers cannot drift.
 */

export type ReasoningEffort = 'low' | 'medium' | 'high'

function isMistral(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname
    return host === 'mistral.ai' || host.endsWith('.mistral.ai')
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
  if (!isMistral(baseUrl)) return { reasoning_effort: effort }
  if (/^mistral-large/i.test(model)) return { reasoning_effort: effort }
  if (/^mistral-(medium|small)/i.test(model)) {
    return { reasoning_effort: effort === 'high' ? 'high' : 'none' }
  }
  return {}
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
