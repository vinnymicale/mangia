import { z } from 'zod'
import type { ParsedIngredient } from '@/lib/parsing/types'
import { NutrientsSchema, type Nutrients } from '@/lib/nutrition/types'
import type { FoodMatchItem, UnitWeightItem } from './nutrition'
import type { FlyerPair } from './flyer'

export const DraftIngredientSchema = z.object({
  quantity: z.number().nullable().default(null),
  unit: z.string().nullable().default(null),
  ingredient: z.string(),
  note: z.string().nullable().default(null),
})

export type DraftIngredient = z.infer<typeof DraftIngredientSchema>

export const RecipeDraftSchema = z.object({
  /** Empty when the source never names the dish; the form asks for one. */
  title: z.string(),
  description: z.string().nullable().default(null),
  instructions: z.string().default(''),
  servings: z.number().int().positive().nullable().default(null),
  prepMinutes: z.number().int().nonnegative().nullable().default(null),
  cookMinutes: z.number().int().nonnegative().nullable().default(null),
  ingredients: z.array(DraftIngredientSchema).default([]),
  tags: z.array(z.string()).default([]),
  /**
   * Per-serving values the source page printed, when it did. Only the web
   * importer fills this; it becomes the recipe's override, not an estimate.
   */
  nutrition: NutrientsSchema.nullable().optional(),
})

export type RecipeDraft = z.infer<typeof RecipeDraftSchema>

/**
 * A video to read, either as a URL the model fetches itself or as bytes.
 *
 * Both shapes exist because only YouTube can be handed over as a URL: Gemini
 * ingests one natively, while an Instagram or TikTok video has to be pulled
 * down first and passed inline.
 */
export type VideoSource =
  | { kind: 'url'; url: string }
  | { kind: 'bytes'; data: Buffer; mimeType: string }

export interface LlmProvider {
  /** The model behind the latest answer, where more than one may be asked. */
  answeredBy?: string | null
  readonly name: string
  /** Extracts a structured recipe from freeform page or note text. */
  extractRecipe(text: string): Promise<RecipeDraft>
  /** Structures ingredient lines the deterministic parser could not handle. */
  parseIngredientLines(lines: string[]): Promise<ParsedIngredient[]>
  /**
   * Extracts a structured recipe from a photo, typically a handwritten card.
   *
   * Throws when the configured model cannot see images. That is expected rather
   * than exceptional -- the photo import path catches it and falls back to OCR.
   */
  extractRecipeFromImage(image: Buffer, mimeType: string): Promise<RecipeDraft>
  /**
   * Extracts a structured recipe from a cooking video.
   *
   * Throws when the configured model cannot watch video, which is most of
   * them. Like the image method, that is expected rather than exceptional --
   * the video import path catches it and falls back to whatever the caption
   * gave it. `caption` is the text posted with the video, which often has the
   * amounts the cook never says aloud.
   */
  extractRecipeFromVideo(source: VideoSource, caption?: string): Promise<RecipeDraft>
  /**
   * Picks, for each ingredient, the USDA candidate that is the same food, or
   * null. One call covers a whole recipe. The result lines up with `items`.
   */
  matchFoods(items: FoodMatchItem[]): Promise<(number | null)[]>
  /** Grams in one of each unit ("cup" of flour, a bare-count onion), or null. */
  estimateUnitWeights(items: UnitWeightItem[]): Promise<(number | null)[]>
  /** A per-100 g estimate to pre-fill the manual form; never stored unsaved. */
  estimateNutrition(name: string): Promise<Nutrients>
  /**
   * Whether each store product is what the ingredient means, or null when the
   * model is not sure. One call covers a whole flyer.
   */
  judgeFlyerPairs(pairs: FlyerPair[]): Promise<(boolean | null)[]>
}

/** How to fill one ingredient. Every prompt that returns them uses this. */
const INGREDIENT_RULES = `Each ingredient has four separate fields. Never repeat one field's content in another:
- "quantity": the amount, as a plain number. Convert fractions to decimals (1/2 becomes 0.5, 1 1/2 becomes 1.5). For a range, use the lower bound. Use null when no amount is given.
- "unit": the measure only, singular and spelled out: "cup", "tablespoon", "teaspoon", "gram", "ounce", "pound", "clove", "can", "pinch". Use null for things that are simply counted (2 eggs).
- "ingredient": the name of the food and nothing else, the way it would be written on a shopping list. It must not contain a number, a measure, a size of package, or how it is prepared. Keep words that change what you would buy ("smoked paprika", "low-sodium soy sauce", "boneless chicken thighs").
- "note": everything else: preparation, package size, alternatives, "to taste", "divided", "optional". Use null when there is nothing.
Write one entry per food. When a line names two foods bought separately ("salt and pepper"), return two entries.

Examples:
"2 1/2 cups all-purpose flour, sifted" -> {"quantity":2.5,"unit":"cup","ingredient":"all-purpose flour","note":"sifted"}
"3 cloves garlic, minced" -> {"quantity":3,"unit":"clove","ingredient":"garlic","note":"minced"}
"1 (15 oz) can chickpeas, drained" -> {"quantity":1,"unit":"can","ingredient":"chickpeas","note":"15 oz, drained"}
"2 large eggs" -> {"quantity":2,"unit":null,"ingredient":"eggs","note":"large"}
"200g/7oz feta" -> {"quantity":200,"unit":"gram","ingredient":"feta","note":null}
"salt and pepper to taste" -> {"quantity":null,"unit":null,"ingredient":"salt","note":"to taste"}, {"quantity":null,"unit":null,"ingredient":"black pepper","note":"to taste"}`

const RECIPE_SHAPE = `Return ONLY valid JSON, one object matching this shape:
{"title":string,"description":string|null,"instructions":string,
 "servings":number|null,"prepMinutes":number|null,"cookMinutes":number|null,
 "ingredients":[{"quantity":number|null,"unit":string|null,"ingredient":string,"note":string|null}],
 "tags":string[]}`

export const EXTRACT_RECIPE_PROMPT = `You extract structured recipes from text.
${RECIPE_SHAPE}

Rules:
- "title" is the name of the dish. When the text never names it, write a short plain name from what is cooked. Leave out hashtags, emoji and phrases like "the best ever".
- "instructions" is markdown, one numbered step per line. Leave it empty when the text gives no method; never make one up.
- Use null, never a guess, when a value is absent.
- Ignore links, hashtags, sponsors and anything that is not the recipe.
- When the text holds no recipe, return empty "ingredients" and "instructions".

${INGREDIENT_RULES}`

export const EXTRACT_RECIPE_FROM_IMAGE_PROMPT = `You transcribe recipes from photographs, usually handwritten cards.
${RECIPE_SHAPE}

Rules:
- Transcribe what is written. Do not normalise wording, correct a recipe you
  think is wrong, or add a step the card does not have.
- When handwriting is illegible, use null rather than guessing. A missing
  quantity is recoverable; a wrong one is not.
- Keep the card's own words for "ingredient" and "note".
- "instructions" is markdown, one numbered step per line.

${INGREDIENT_RULES}`

export const EXTRACT_RECIPE_FROM_VIDEO_PROMPT = `You extract recipes from cooking videos.
${RECIPE_SHAPE}

Rules:
- "title" is the name of the dish. When the video never names it, write a short plain name from what is cooked. Leave out hashtags, emoji and phrases like "the best ever".
- Use what is said and what is shown, including on-screen text and any
  ingredient list the video displays.
- The post's caption may be given after these rules. It is part of the source:
  where it lists ingredients or amounts, trust it over what you hear, and take
  anything it leaves out from the video.
- Ignore the intro, the sign-off, sponsor reads, and anything about a
  different dish.
- Cooks often say "a splash", "a good glug", or nothing at all. Use null for
  that quantity and put their words in "note". Never invent a number.
- Give every step the video performs, in order, even one mentioned only in
  passing.
- "instructions" is markdown, one numbered step per line.
- When there is no recipe in it, return empty "ingredients" and "instructions".

${INGREDIENT_RULES}`

export const PARSE_LINES_PROMPT = `You structure recipe ingredient lines.
Return ONLY a JSON array with exactly one object per input line, in the same order:
[{"quantity":number|null,"unit":string|null,"ingredient":string,"note":string|null}]

${INGREDIENT_RULES}

One exception here: a line that names two foods still gets one object, with both names in "ingredient" ("salt and pepper").`
