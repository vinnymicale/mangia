import { GoogleGenAI, type ContentListUnion } from '@google/genai'
import { geminiModelOrder } from '@/lib/config-shared'
import { parseIngredientLine } from '@/lib/parsing/parseIngredient'
import type { ParsedIngredient } from '@/lib/parsing/types'
import {
  EXTRACT_RECIPE_PROMPT,
  EXTRACT_RECIPE_FROM_IMAGE_PROMPT,
  EXTRACT_RECIPE_FROM_VIDEO_PROMPT,
  PARSE_LINES_PROMPT,
  type LlmProvider,
  type RecipeDraft,
  type VideoSource,
} from './types'
import { explainModelError } from './errors'
import { parseDraft, parseLinesAnswer } from './draft'
import {
  ESTIMATE_NUTRITION_PROMPT,
  ESTIMATE_UNIT_WEIGHTS_PROMPT,
  MATCH_FOODS_PROMPT,
  matchFoodsMessage,
  parseMatchFoods,
  parseNutrition,
  parseUnitWeights,
  unitWeightsMessage,
  type FoodMatchItem,
  type UnitWeightItem,
} from './nutrition'
import { FLYER_PAIRS_PROMPT, flyerPairsMessage, parseFlyerPairs, type FlyerPair } from './flyer'
import type { Nutrients } from '@/lib/nutrition/types'

/** How long to wait on one model, retries included, before moving on. */
const TEXT_TIMEOUT_MS = 25_000
const VIDEO_TIMEOUT_MS = 90_000

/** After this many models stall on one request, only the quickest is still tried. */
const MAX_STALLS = 2

/**
 * Models that stalled lately, and when to try them again, so that one slow
 * spell is waited out once and not on every request. Being out of quota is not
 * kept: Google says so at once, and asking is free.
 */
const STALL_REST_MS = 10 * 60_000
const restingUntil = new Map<string, number>()

export function forgetStalls() {
  restingUntil.clear()
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini'
  answeredBy: string | null = null
  private client: GoogleGenAI
  private model: string

  constructor(apiKey: string, model: string) {
    this.client = new GoogleGenAI({
      apiKey,
      // Google answers 503 when a model is busy, usually for a few seconds. A
      // 429 is not retried: asking again only spends more of the limit.
      httpOptions: {
        retryOptions: { attempts: 2, initialDelay: 2, httpStatusCodes: [500, 502, 503, 504] },
      },
    })
    this.model = model
  }

  private async askModel(model: string, contents: ContentListUnion, timeout: number): Promise<string> {
    const response = await this.client.models.generateContent({
      model,
      contents,
      config: { responseMimeType: 'application/json', abortSignal: AbortSignal.timeout(timeout) },
    })
    return response.text ?? ''
  }

  /** Asks the chosen model, then the others in turn while each is out of service. */
  private async ask(contents: ContentListUnion, timeout = TEXT_TIMEOUT_MS): Promise<string> {
    const order = geminiModelOrder(this.model)
    let first: unknown = null
    let stalls = 0
    for (const [index, model] of order.entries()) {
      const last = index === order.length - 1
      if (!last && (stalls >= MAX_STALLS || (restingUntil.get(model) ?? 0) > Date.now())) continue
      try {
        const answer = await this.askModel(model, contents, timeout)
        this.answeredBy = model
        return answer
      } catch (error) {
        const problem = explainModelError(error)
        // A bad key or an unreadable video fails the same way on any model.
        if (index === 0 && !problem.canSwitch) throw error
        console.warn(`${model} could not answer: ${problem.message}`)
        if (problem.stalled) {
          stalls += 1
          restingUntil.set(model, Date.now() + STALL_REST_MS)
        }
        first ??= error
      }
    }
    // The earliest failure is about the model nearest the cook's choice.
    throw first
  }

  private generate(system: string, user: string): Promise<string> {
    return this.ask(`${system}\n\n---\n\n${user}`)
  }

  async extractRecipe(text: string): Promise<RecipeDraft> {
    const raw = await this.generate(EXTRACT_RECIPE_PROMPT, text)
    return parseDraft(raw)
  }

  async extractRecipeFromImage(image: Buffer, mimeType: string): Promise<RecipeDraft> {
    const raw = await this.ask({
      parts: [
        { text: EXTRACT_RECIPE_FROM_IMAGE_PROMPT },
        { inlineData: { mimeType, data: image.toString('base64') } },
      ],
    })
    return parseDraft(raw)
  }

  /**
   * Reads a recipe out of a video.
   *
   * A YouTube URL goes over as a `fileData` part, which Gemini fetches and
   * decodes itself -- no download, no upload, no bytes through this server.
   * Everything else arrives as bytes and goes inline.
   */
  async extractRecipeFromVideo(source: VideoSource, caption = ''): Promise<RecipeDraft> {
    const media =
      source.kind === 'url'
        ? { fileData: { fileUri: source.url, mimeType: 'video/*' } }
        : { inlineData: { mimeType: source.mimeType, data: source.data.toString('base64') } }

    const raw = await this.ask(
      {
        parts: [
          { text: EXTRACT_RECIPE_FROM_VIDEO_PROMPT },
          media,
          ...(caption.trim() === '' ? [] : [{ text: `The post's caption:\n${caption}` }]),
        ],
      },
      VIDEO_TIMEOUT_MS,
    )
    return parseDraft(raw)
  }

  async parseIngredientLines(lines: string[]): Promise<ParsedIngredient[]> {
    const rows = parseLinesAnswer(await this.generate(PARSE_LINES_PROMPT, lines.join('\n')))
    return lines.map((line, i) => {
      const row = rows[i]
      return row
        ? { ...row, rawText: line, confidence: 'high' as const }
        : { ...parseIngredientLine(line), confidence: 'low' as const }
    })
  }

  async matchFoods(items: FoodMatchItem[]): Promise<(number | null)[]> {
    if (items.length === 0) return []
    const raw = await this.generate(MATCH_FOODS_PROMPT, matchFoodsMessage(items))
    return parseMatchFoods(raw, items)
  }

  async estimateUnitWeights(items: UnitWeightItem[]): Promise<(number | null)[]> {
    if (items.length === 0) return []
    const raw = await this.generate(ESTIMATE_UNIT_WEIGHTS_PROMPT, unitWeightsMessage(items))
    return parseUnitWeights(raw, items)
  }

  async estimateNutrition(name: string): Promise<Nutrients> {
    return parseNutrition(await this.generate(ESTIMATE_NUTRITION_PROMPT, name))
  }

  async judgeFlyerPairs(pairs: FlyerPair[]): Promise<(boolean | null)[]> {
    if (pairs.length === 0) return []
    return parseFlyerPairs(await this.generate(FLYER_PAIRS_PROMPT, flyerPairsMessage(pairs)), pairs)
  }
}
