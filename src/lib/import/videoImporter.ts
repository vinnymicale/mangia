import { getProvider } from '@/lib/llm'
import { explainModelError } from '@/lib/llm/errors'
import { classifyUrl, type VideoPlatform } from './videoUrl'
import { fetchVideoMetadata, type VideoMetadata } from './videoMetadata'
import { downloadVideo as defaultDownloadVideo, type DownloadOutcome } from './videoDownload'
import { isEmptyDraft } from './emptyDraft'
import type { LlmProvider, RecipeDraft, VideoSource } from '@/lib/llm/types'

export interface VideoImportResult {
  draft: RecipeDraft
  /** Which rung of the ladder produced the draft, so the form can say so. */
  method: 'video-caption' | 'video-model'
  sourceUrl: string
}

export interface VideoImportDeps {
  /** `null` means "no provider configured"; omitted means "resolve one". */
  provider?: LlmProvider | null
  fetchMetadata?: (url: string, platform: VideoPlatform) => Promise<VideoMetadata>
  downloadVideo?: (url: string) => Promise<DownloadOutcome>
}

/**
 * Below this, a caption is a teaser rather than a recipe -- a title and a
 * couple of hashtags. A caption that names three ingredients with amounts and
 * sketches the method clears it, which is the shortest thing worth parsing.
 */
const MIN_CAPTION_CHARS = 120

/**
 * A caption worth parsing names amounts. "Best carbonara ever, recipe below!"
 * is long enough to pass a length test and contains nothing to extract, so a
 * number somewhere is required too, or an ingredients heading.
 */
function isSubstantialCaption(caption: string): boolean {
  return caption.length >= MIN_CAPTION_CHARS && /[\d¼-¾⅐-⅞]|\bingredients\b/i.test(caption)
}

/** Ingredients and a method. Captions often give one and leave the other to the video. */
function isWholeRecipe(draft: RecipeDraft): boolean {
  return draft.ingredients.length > 0 && draft.instructions.trim() !== ''
}

const MAX_TITLE_CHARS = 80

/** Names a nameless draft after the post: its first line, without the hashtags. */
function withTitle(draft: RecipeDraft, meta: VideoMetadata): RecipeDraft {
  if (draft.title.trim() !== '') return draft
  const line = (meta.title ?? '').split('\n')[0].replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim()
  return { ...draft, title: line.length > MAX_TITLE_CHARS ? `${line.slice(0, MAX_TITLE_CHARS - 1).trim()}…` : line }
}

/** Gives the model the title and author as context around the caption body. */
function captionDocument(meta: VideoMetadata): string {
  return [
    meta.title ? `Title: ${meta.title}` : null,
    meta.author ? `By: ${meta.author}` : null,
    '',
    meta.caption,
  ]
    .filter((line) => line !== null)
    .join('\n')
}

/** See photoImporter: an absent key selects a different path, not an error. */
async function resolveProvider(deps: VideoImportDeps): Promise<LlmProvider | null> {
  if (deps.provider !== undefined) return deps.provider
  try {
    return await getProvider()
  } catch {
    return null
  }
}

/** Each completes "…, and": what stopped the video itself from being read. */
const EMPTY_VIDEO_FAILURE = 'no recipe could be found in the video itself'

const DOWNLOAD_MESSAGES: Record<Exclude<DownloadOutcome, { ok: true }>['reason'], string> = {
  unavailable: 'the video itself couldn’t be read because yt-dlp isn’t installed on the server',
  private: 'the video is private or only shown to people who are logged in',
  gone: 'the video isn’t available, so it may have been deleted',
  failed: 'the video couldn’t be downloaded',
  'too-large': 'the video is too large to send to the AI model',
  timeout: 'the video download timed out',
}

const NEXT_STEP = 'You can paste the recipe’s text here instead, or type it out.'

/**
 * Reads a recipe out of a cooking video, cheapest source first.
 *
 * The ladder is caption, then video. A caption that already lists amounts is
 * both faster and more accurate than any transcription, and most recipe posts
 * have one; watching the video is reserved for the posts that do not, or whose
 * caption gives only half the recipe. The caption goes along with the video, so
 * its amounts are not lost by looking further.
 *
 * YouTube goes to the model as a URL -- Gemini fetches it itself -- while
 * the other platforms' have to be pulled down with yt-dlp and sent as bytes.
 */
export async function importFromVideo(
  url: string,
  deps: VideoImportDeps = {},
): Promise<VideoImportResult> {
  const classified = classifyUrl(url)
  if (classified.kind !== 'video') {
    throw new Error(`That is not a supported video link: ${url}`)
  }
  const { platform } = classified

  const provider = await resolveProvider(deps)
  if (provider === null) {
    throw new Error('Reading a video needs an AI model. Add an API key under Settings first.')
  }

  const fetchMetadata = deps.fetchMetadata ?? fetchVideoMetadata
  const download = deps.downloadVideo ?? defaultDownloadVideo

  // Never throws by contract, but a dependency injected by a caller might.
  const meta = await fetchMetadata(url, platform).catch(
    (): VideoMetadata => ({ title: null, caption: '', author: null }),
  )

  const caption = meta.caption.trim()
  const done = (draft: RecipeDraft, method: VideoImportResult['method']): VideoImportResult => ({
    draft: withTitle(draft, meta), method, sourceUrl: url,
  })

  /** A caption that held some of the recipe, kept in case the video adds nothing. */
  let partial: RecipeDraft | null = null
  /** Set when the model itself is the trouble, which is then the thing to report. */
  let serviceFailure: string | null = null
  let captionRead = false

  async function readCaption(from: LlmProvider): Promise<RecipeDraft | null> {
    try {
      const draft = await from.extractRecipe(captionDocument(meta))
      captionRead = true
      // An empty draft is a rung that did not pay off, exactly like a throw.
      return isEmptyDraft(draft) ? null : draft
    } catch (error) {
      console.error('Reading a video caption failed:', error)
      const problem = explainModelError(error)
      if (problem.kind === 'service') serviceFailure = problem.message
      return null
    }
  }

  if (isSubstantialCaption(caption)) {
    partial = await readCaption(provider)
    if (partial !== null && isWholeRecipe(partial)) return done(partial, 'video-caption')
  }

  let videoFailure: string
  try {
    const outcome =
      platform === 'youtube' ? ({ ok: true, kind: 'url', url } as const) : await download(url)
    if (!outcome.ok) {
      videoFailure = DOWNLOAD_MESSAGES[outcome.reason]
    } else {
      const source: VideoSource =
        'url' in outcome
          ? { kind: 'url', url: outcome.url }
          : { kind: 'bytes', data: outcome.data, mimeType: outcome.mimeType }
      const draft = await provider.extractRecipeFromVideo(source, caption)
      if (!isEmptyDraft(draft)) return done(draft, 'video-model')
      videoFailure = EMPTY_VIDEO_FAILURE
    }
  } catch (error) {
    // The log keeps the original; the cook gets what to do about it.
    console.error('Reading a video failed:', error)
    const problem = explainModelError(error)
    if (problem.kind === 'service') serviceFailure = problem.message
    videoFailure =
      problem.kind === 'answer'
        ? 'the AI model’s answer about the video couldn’t be read'
        : problem.message.replace(/^the AI model couldn’t open it/, 'the AI model couldn’t open the video').replace(/\.$/, '')
  }

  if (partial !== null) return done(partial, 'video-caption')

  // Last resort: a caption too thin to prefer still beats nothing at all.
  if (caption !== '' && !captionRead) {
    const draft = await readCaption(provider)
    if (draft !== null) return done(draft, 'video-caption')
  }

  if (serviceFailure !== null) throw new Error(serviceFailure)

  const captionFailure =
    caption === ''
      ? 'No caption could be read from that post'
      : captionRead
        ? 'The post’s caption has no recipe in it'
        : 'The post’s caption couldn’t be made sense of'
  throw new Error(`${captionFailure}, and ${videoFailure}. ${NEXT_STEP}`)
}
