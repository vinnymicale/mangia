import { parseIngredientLine } from '@/lib/parsing/parseIngredient'
import type { ParsedIngredient } from '@/lib/parsing/types'
import {
  EXTRACT_RECIPE_PROMPT,
  EXTRACT_RECIPE_FROM_IMAGE_PROMPT,
  PARSE_LINES_PROMPT,
  type LlmProvider,
  type RecipeDraft,
  type VideoSource,
} from './types'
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

/** Works against OpenAI, Ollama, and LM Studio via a chat-completions endpoint. */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name = 'openai-compatible'

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model: string,
  ) {}

  private async generate(system: string, user: string): Promise<string> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
      }),
    })
    if (!response.ok) {
      throw new Error(
        `LLM request failed: ${response.status} ${await response.text()}`,
      )
    }
    const body = await response.json()
    return body.choices?.[0]?.message?.content ?? ''
  }

  async extractRecipe(text: string): Promise<RecipeDraft> {
    const raw = await this.generate(EXTRACT_RECIPE_PROMPT, text)
    return parseDraft(raw)
  }

  /**
   * The `image_url` content part with a data URI is the shape OpenAI, Ollama
   * and LM Studio all accept, so one request body covers every backend the
   * settings page can point at.
   */
  async extractRecipeFromImage(image: Buffer, mimeType: string): Promise<RecipeDraft> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: 'system', content: EXTRACT_RECIPE_FROM_IMAGE_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Transcribe this recipe.' },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${image.toString('base64')}` },
              },
            ],
          },
        ],
        response_format: { type: 'json_object' },
      }),
    })
    // A text-only model rejects this request. The photo import path treats that
    // as its signal to fall back to OCR rather than as a failure.
    if (!response.ok) {
      throw new Error(
        `LLM request failed: ${response.status} ${await response.text()}`,
      )
    }
    const body = await response.json()
    const raw = body.choices?.[0]?.message?.content ?? ''
    return parseDraft(raw)
  }

  /**
   * Always throws. The chat-completions API has no video content part, and no
   * backend behind this provider accepts one; pretending otherwise would send
   * a request that can only fail slowly and expensively.
   */
  async extractRecipeFromVideo(_source: VideoSource, _caption?: string): Promise<RecipeDraft> {
    throw new Error(
      'This model cannot watch video. Configure Gemini to import from a video URL.',
    )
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
