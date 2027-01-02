'use client'

import { Fragment, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { button, card } from '@/components/ui'
import { cn } from '@/lib/utils'

/** A button and the dialog it opens. */
export default function Dialog({
  trigger,
  triggerLabel,
  title,
  disabled,
  children,
}: {
  trigger: string
  /** Says which recipe the button is for, since every row has one. */
  triggerLabel: string
  title: string
  disabled?: boolean
  children: (close: () => void) => ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  // Counts closings: a new key drops whatever was typed, ready for next time.
  const [opening, setOpening] = useState(0)
  const close = () => dialog.current?.close()

  return (
    <>
      <button
        type="button"
        className={button({ variant: 'ghost', size: 'sm' })}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        {trigger}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onClose={() => setOpening((count) => count + 1)}
        // A click that lands on the dialog itself, not its content, is a click
        // on the backdrop.
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
        className={cn(
          card,
          'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto p-0 text-(--color-ink)',
          'backdrop:bg-(--color-ink)/40',
        )}
      >
        <div className="pt-5">
          <div className="flex items-start gap-3 pr-4 pb-4 pl-6">
            <h2 id={headingId} className="min-w-0 flex-1 text-xl font-bold">
              {title}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <Fragment key={opening}>{children(close)}</Fragment>
        </div>
      </dialog>
    </>
  )
}

/** One recipe to choose in a dialog. */
export function RecipeChoice({
  recipe,
  action,
  onChoose,
}: {
  recipe: { id: string; title: string; facts: string }
  action: string
  onChoose: () => void
}) {
  return (
    <li className="flex items-center gap-3 py-2.5 pr-4 pl-6">
      <div className="min-w-0 flex-1">
        {/* In a new tab, so a look at the recipe does not lose the choice. */}
        <a
          href={`/recipes/${recipe.id}`}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium hover:text-(--color-accent)"
        >
          {recipe.title}
        </a>
        {recipe.facts !== '' && (
          <p className="tnum text-[12px] text-(--color-ink-2)">{recipe.facts}</p>
        )}
      </div>
      <button
        type="button"
        className={button({ variant: 'secondary', size: 'sm' })}
        aria-label={`${action} ${recipe.title}`}
        onClick={onChoose}
      >
        {action}
      </button>
    </li>
  )
}
