import { ZodError } from 'zod'

/**
 * `service` means the model could not be used at all, so nothing else that
 * needs it will work either; `answer` means it replied with something unusable;
 * `refused` means it would not take this particular input.
 */
export type ProblemKind = 'service' | 'answer' | 'refused'

/** A model failure whose message is already fit to show the cook. */
export class ModelProblem extends Error {
  constructor(
    readonly kind: ProblemKind,
    message: string,
    /** Whether another model on the same key might still answer. */
    readonly canSwitch = false,
    /** Whether it kept us waiting rather than saying no. */
    readonly stalled = false,
  ) {
    super(message)
    this.name = 'ModelProblem'
  }
}

function statusOf(error: Error): number | null {
  if ('status' in error && typeof error.status === 'number') return error.status
  const found = /(?:request failed: |"code":\s*)(\d{3})\b/.exec(error.message)
  return found ? Number(found[1]) : null
}

/** Turns whatever a provider threw into something that says what to do next. */
export function explainModelError(error: unknown): ModelProblem {
  if (error instanceof ModelProblem) return error
  if (error instanceof ZodError || error instanceof SyntaxError) {
    return new ModelProblem(
      'answer',
      'The AI model sent back an answer Mangia couldn’t read. Trying again often fixes it.',
    )
  }

  const raw = error instanceof Error ? error : new Error(String(error))
  const status = statusOf(raw)

  if (status === 401 || /api[ _]key[ _](?:not valid|invalid|expired)|(?:invalid|incorrect) api key/i.test(raw.message)) {
    return new ModelProblem('service', 'The AI service didn’t accept your API key. Check it under Settings.')
  }
  if (status === 429) {
    // Google reports a model the plan leaves out as a quota of zero.
    const message = /limit: 0\b/.test(raw.message)
      ? 'Your API key’s plan doesn’t include this AI model. Choose another one under Settings.'
      : /per ?day/i.test(raw.message)
        ? 'You’ve used up today’s free requests for this AI model. Try again tomorrow, or choose another one under Settings.'
        : 'You’ve reached the AI model’s usage limit. Wait a minute and try again.'
    return new ModelProblem('service', message, true)
  }
  if (status === 404) {
    return new ModelProblem('service', 'The AI model set under Settings isn’t available. Choose another one there.', true)
  }
  if (status !== null && status >= 500) {
    return new ModelProblem('service', 'The AI model is overloaded right now. Try again in a few minutes.', true)
  }
  if (status === 400 || status === 403 || status === 413) {
    return new ModelProblem('refused', 'the AI model couldn’t open it, so it may be private or deleted')
  }
  if (/abort|timed? ?out/i.test(`${raw.name} ${raw.message}`)) {
    return new ModelProblem('service', 'The AI model took too long to answer. Try again in a few minutes.', true, true)
  }
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(raw.message)) {
    return new ModelProblem('service', 'The AI service couldn’t be reached. Check the server’s internet connection and try again.')
  }
  return new ModelProblem('refused', raw.message)
}
