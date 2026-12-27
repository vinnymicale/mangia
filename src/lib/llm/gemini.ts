import { GoogleGenAI, type ContentListUnion } from '@google/genai'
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

/**
 * Stands in when the chosen model cannot answer. The better free models allow
 * as few as 20 requests a day and are often overloaded; this one is quick, and
 * each model has a limit of its own.
 */
const BACKUP_MODEL = 'gemini-3.5-flash-lite'

/** How long to wait on one model, retries included, before moving on. */
const TEXT_TIMEOUT_MS = 25_000
const VIDEO_TIMEOUT_MS = 120_000

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini'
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

  /** Asks the chosen model, then the backup when the first is out of service. */
  private async ask(contents: ContentListUnion, timeout = TEXT_TIMEOUT_MS): Promise<string> {
    try {
      return await this.askModel(this.model, contents, timeout)
    } catch (error) {
      // A bad key fails the same way on any model.
      const { kind, canSwitch } = explainModelError(error)
      if (kind !== 'service' || !canSwitch || this.model === BACKUP_MODEL) throw error
      console.warn(`${this.model} could not answer, so ${BACKUP_MODEL} was asked instead.`)
      try {
        return await this.askModel(BACKUP_MODEL, contents, timeout)
      } catch {
        // The first failure is about the model the cook chose, so it is the one to report.
        throw error
      }
    }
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
