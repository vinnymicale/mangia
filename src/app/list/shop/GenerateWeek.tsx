'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { button } from '@/components/ui'

/** Chooses the week's recipes and puts them on its days. Each can be swapped afterwards. */
export default function GenerateWeek({
  week,
  left,
  replaceable,
  started,
}: {
  week: string
  /** Places with nothing in them yet. */
  left: number
  /** Picks that starting over would take out. */
  replaceable: number
  /** Something is picked already. */
  started: boolean
}) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, startTransition] = useTransition()

  function generate(mode: 'fill' | 'replace') {
    setConfirming(false)
    setMessage(null)
    setDone(null)
    startTransition(async () => {
      const response = await fetch(`/api/plan/weeks/${week}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode }),
      }).catch(() => null)
      if (!response?.ok) {
        setMessage('Could not generate the week.')
        return
      }
      const { added, meals, sides } = (await response.json()) as {
        added: number
        meals: number
        sides: number
      }
      if (added === 0) setMessage('There are no other recipes to choose from.')
      else if (meals === 0) setDone('This week has no empty meals left, so they are on no day yet.')
      else {
        setDone(
          `Planned ${meals} ${meals === 1 ? 'meal' : 'meals'}` +
            (sides === 0 ? '.' : `, with ${sides} quick ${sides === 1 ? 'add' : 'adds'} to reach your goals.`),
        )
      }
      router.refresh()
    })
  }

  const recipes = (count: number) => `${count} ${count === 1 ? 'recipe' : 'recipes'}`

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        {left > 0 && (
          <button type="button" className={button({ size: 'sm' })} disabled={busy} onClick={() => generate('fill')}>
            {busy ? 'Choosing…' : started ? `Choose the other ${left}` : 'Generate the week'}
          </button>
        )}
        {replaceable > 0 &&
          (confirming ? (
            <>
              <button
                type="button"
                className={button({ variant: 'secondary', size: 'sm' })}
                disabled={busy}
                onClick={() => generate('replace')}
              >
                Replace {recipes(replaceable)}
              </button>
              <button
                type="button"
                className={button({ variant: 'ghost', size: 'sm' })}
                onClick={() => setConfirming(false)}
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              className={button({ variant: left > 0 ? 'ghost' : 'secondary', size: 'sm' })}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Generate a different week
            </button>
          ))}
      </div>
      {confirming && (
        <p className="mt-2 text-[13px] text-(--color-ink-2)">
          Anything on the shopping list, or that you put on a day yourself, stays.
        </p>
      )}
      {done !== null && (
        <p className="mt-2 text-[13px]" role="status">
          {done}{' '}
          <Link className="underline underline-offset-2" href={`/plan?from=${week}`}>
            See the days
          </Link>
        </p>
      )}
      {message !== null && (
        <p className="mt-2 text-[13px] text-(--color-alert)" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}
