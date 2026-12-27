'use client'

import { useState } from 'react'
import { RecipeForm, EMPTY_RECIPE, type RecipeFormValue } from '@/components/RecipeForm'
import { findLink } from '@/lib/import/pastedRecipe'
import { classifyUrl } from '@/lib/import/videoUrl'
import type { RecipeDraft } from '@/lib/llm/types'
import { PhotoImportTab, toFormValue, type PhotoImportOutcome } from '@/components/PhotoImportTab'
import { PageTitle, button, field } from '@/components/ui'
import { cn } from '@/lib/utils'

type Door = 'choose' | 'form'

function draftToForm(draft: RecipeDraft, sourceUrl: string | null): RecipeFormValue {
  return {
    ...EMPTY_RECIPE,
    title: draft.title,
    description: draft.description,
    instructions: draft.instructions,
    servings: draft.servings,
    prepMinutes: draft.prepMinutes,
    cookMinutes: draft.cookMinutes,
    sourceUrl,
    tags: draft.tags,
    ingredients: draft.ingredients.map((row) => ({
      ...row,
      rawText: [row.quantity ?? '', row.unit ?? '', row.ingredient].join(' ').trim(),
      confidence: 'high' as const,
    })),
    nutritionOverride: draft.nutrition ? { ...draft.nutrition, note: 'From source page' } : null,
  }
}

/**
 * The card the recipe was read from, kept beside the parse so the two can be
 * compared without leaving the page. Open to start, because the first thing a
 * cook does is check the reading against the card; collapsible because once it
 * is checked it is only in the way.
 */
function PhotoSource({ outcome }: { outcome: PhotoImportOutcome }) {
  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-(--color-surface-2) px-4 py-3 text-sm text-(--color-ink-2)">
        {outcome.method === 'vision'
          ? 'Read by your configured model. Check it over before saving.'
          : 'Read with on-device text recognition, which is rougher than a model. Expect to correct it.'}
      </p>

      <details open className="rounded-lg border border-(--color-border) px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold">The photo</summary>
        {/* eslint-disable-next-line @next/next/no-img-element -- an object URL
            for a local file, which the image optimiser cannot fetch. */}
        <img
          src={outcome.previewUrl}
          alt="The recipe photo this was read from"
          className="mt-3 max-h-[28rem] rounded-md"
        />
        {outcome.rawText && (
          <>
            <p className="mt-4 text-[13px] font-semibold">What was read</p>
            <pre className="mt-1.5 max-h-56 overflow-auto rounded-md bg-(--color-surface-2) p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {outcome.rawText}
            </pre>
          </>
        )}
      </details>
    </div>
  )
}

/** How a video import went, so the form can set expectations before saving. */
type VideoMethod = 'video-caption' | 'video-model'

/**
 * The two video rungs produce drafts of quite different character: a caption
 * the poster wrote is exact but often partial, while a watched video covers
 * every step and guesses at amounts the cook never said aloud. Naming which
 * one ran tells the cook where to look first.
 */
function VideoSource({ method }: { method: VideoMethod }) {
  return (
    <p className="rounded-lg bg-(--color-surface-2) px-4 py-3 text-sm text-(--color-ink-2)">
      {method === 'video-caption'
        ? 'Read from the post’s caption. Anything the caption left out will be missing.'
        : 'Read from the video and its caption. Amounts the cook never said aloud are estimates — check them.'}
    </p>
  )
}

export default function NewRecipePage() {
  const [door, setDoor] = useState<Door>('choose')
  const [initial, setInitial] = useState<RecipeFormValue>(EMPTY_RECIPE)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Set only on the photo route; it is what the form shows above itself. */
  const [photo, setPhoto] = useState<PhotoImportOutcome | null>(null)
  /** Set only when the imported URL turned out to be a video. */
  const [videoMethod, setVideoMethod] = useState<VideoMethod | null>(null)

  const link = findLink(text)

  async function post(path: string, payload: object) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? 'That could not be read.')
    return body
  }

  /** A link is fetched and read; anything else is the recipe itself. */
  async function read() {
    setBusy(true)
    setError(null)
    try {
      if (link !== null) {
        const body = await post('/api/import', { url: link })
        const method = body.method as string
        setVideoMethod(method === 'video-caption' || method === 'video-model' ? method : null)
        setInitial(draftToForm(body.draft as RecipeDraft, body.sourceUrl))
      } else {
        setInitial(toFormValue((await post('/api/parse-recipe', { text })).draft, null))
      }
      setDoor('form')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  if (door === 'form') {
    return (
      <>
        <PageTitle>New recipe</PageTitle>
        <RecipeForm
          initial={initial}
          above={
            photo ? (
              <PhotoSource outcome={photo} />
            ) : videoMethod ? (
              <VideoSource method={videoMethod} />
            ) : null
          }
        />
      </>
    )
  }

  return (
    <div className="mx-auto max-w-[640px]">
      <PageTitle lede="Paste a link or a recipe. You can correct everything before it is saved.">
        New recipe
      </PageTitle>

      <section aria-label="Paste a recipe">
        <textarea
          aria-label="Link or recipe"
          rows={9}
          className={cn(field, 'leading-relaxed')}
          placeholder={'https://…\n\nor the recipe itself: its title, ingredients and steps, or only the ingredients'}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p className="mt-2.5 text-[13px] leading-[1.55] text-(--color-ink-2)">
          Links to YouTube, Instagram, TikTok and Facebook videos work too. A pasted recipe is sorted out on your own
          server, without AI.
        </p>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-(--color-alert-soft) px-4 py-3 text-sm text-(--color-alert)"
          >
            {error}
          </p>
        )}
        {busy && link !== null && classifyUrl(link).kind === 'video' && (
          <p role="status" className="mt-4 text-sm text-(--color-ink-2)">
            Reading the caption, then the video if it’s needed. This can take a minute or two.
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy || text.trim() === ''}
            onClick={() => void read()}
            className={button()}
          >
            {busy ? 'Reading…' : link !== null ? 'Import from link' : 'Continue'}
          </button>
          <button
            type="button"
            onClick={() => setDoor('form')}
            className={button({ variant: 'ghost' })}
          >
            Type it out instead
          </button>
        </div>
      </section>

      <section aria-labelledby="from-photo" className="mt-10 border-t border-(--color-border) pt-8">
        <h2 id="from-photo" className="mb-3 text-xl font-bold">
          Or use a photo
        </h2>
        <PhotoImportTab
          onParsed={(outcome) => {
            setPhoto(outcome)
            setInitial(outcome.value)
            setDoor('form')
          }}
        />
      </section>
    </div>
  )
}
