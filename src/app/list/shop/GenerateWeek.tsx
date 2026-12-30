'use client'

import { useId, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Minus, Plus, X } from 'lucide-react'
import { button, card } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { PlannedDish } from '@/lib/db/preplan'
import { cellKey, COOKED, fewestRecipes, roomAt, type MealCell } from '@/lib/plan/meals'
import { NOBODY, type Cells, type Preplan, type PreplanRow } from '@/lib/plan/preplan'
import MealGrid, { DAYS, type GridCell } from './MealGrid'
import PreplanRows, { type DraftRow, type PreplanOption, type PreplanPerson } from './PreplanRows'

type Mode = 'fill' | 'replace'

const heading = 'px-6 pt-4 pb-3 text-[15px] font-semibold'

/**
 * Chooses the week's recipes and puts them on its days. First asks what is
 * decided already, and which of the other meals are to have a recipe.
 */
export default function GenerateWeek({
  week,
  replaceable,
  started,
  preplan,
  people,
  options,
  firstDay,
  dishes,
  usual,
  over,
}: {
  week: string
  /** Picks that starting over would take out. */
  replaceable: number
  /** Something is picked already. */
  started: boolean
  /** What is decided for this week so far. */
  preplan: PreplanRow[]
  people: PreplanPerson[]
  /** Quick adds and recipes to choose from. */
  options: PreplanOption[]
  /** The first weekday still to come, 0 for Monday. */
  firstDay: number
  /** Generated dishes the week has on its days. */
  dishes: PlannedDish[]
  /** The meals that were last given recipes. */
  usual: Cells
  /** Meals of this week that have passed, as `cellKey` has them. */
  over: string[]
}) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [mode, setMode] = useState<Mode>('fill')
  const [rows, setRows] = useState<DraftRow[]>([])
  const [wanted, setWanted] = useState<Set<string>>(new Set())
  // Meals to cook for although everybody has a quick add there.
  const [beside, setBeside] = useState<Set<string>>(new Set())
  // Null for as many as there are meals.
  const [count, setCount] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, startTransition] = useTransition()

  function open(next: Mode) {
    setMode(next)
    setMessage(null)
    setDone(null)
    setRows(preplan.map((row, i) => ({ ...row, key: `${i}` })))
    const again = next === 'replace' ? dishes.filter((dish) => dish.replaceable) : []
    // Starting over cooks for the same meals. Usual ones that something is
    // planned for this week stay ticked underneath, for the weeks after.
    const planned = (key: string) =>
      preplan.some((row) =>
        Object.values(row.cells).some((days) => days.some((day) => cellKey({ day, meal: row.meal }) === key)),
      )
    const before = COOKED.flatMap((meal) => (usual[meal] ?? []).map((day) => cellKey({ day, meal })))
    setWanted(new Set(again.length > 0 ? [...again.map(cellKey), ...before.filter(planned)] : before))
    setBeside(new Set())
    setCount(null)
    dialog.current?.showModal()
  }

  const lanes = people.length === 0 ? [NOBODY] : people.map((person) => person.id)
  const staying = dishes.filter((dish) => mode === 'fill' || !dish.replaceable)
  const cells = COOKED.flatMap((meal) =>
    DAYS.map((_, day): GridCell => {
      const there = [
        ...rows
          .filter((row) => row.meal === meal)
          .flatMap((row) =>
            Object.entries(row.cells)
              .filter(([lane, days]) => lanes.includes(lane) && days.includes(day))
              .map(([lane]) => ({ lane, quick: row.quickAddId !== null, name: row.name })),
          ),
        ...staying
          .filter((dish) => dish.meal === meal && dish.day === day)
          .flatMap((dish) => dish.lanes.map((lane) => ({ lane, quick: false, name: dish.name }))),
      ]
      const room = roomAt(lanes, there)
      const key = cellKey({ day, meal })
      const passed = over.includes(key)
      return {
        day, meal, room, over: passed,
        names: [...new Set(there.map(({ name }) => name))],
        on: !passed && room.lanes.length > 0 && (room.beside ? beside : wanted).has(key),
      }
    }),
  )
  const meals: MealCell[] = cells.filter((cell) => cell.on).map(({ day, meal }) => ({ day, meal }))
  const fewest = fewestRecipes(meals)
  const recipes = Math.max(fewest, Math.min(count ?? meals.length, meals.length))
  const leftovers = meals.length - recipes

  function tick(changed: GridCell[], on: boolean) {
    const update = (before: Set<string>, keys: string[]) => {
      const next = new Set(before)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    }
    setWanted((before) => update(before, changed.filter((cell) => !cell.room.beside).map(cellKey)))
    setBeside((before) => update(before, changed.filter((cell) => cell.room.beside).map(cellKey)))
  }

  function generate() {
    setMessage(null)
    const body: { mode: Mode; preplan: Preplan; meals: MealCell[]; recipes: number; usual: MealCell[] } = {
      mode,
      meals,
      recipes,
      usual: COOKED.flatMap((meal) =>
        DAYS.map((_, day) => ({ day, meal })).filter((cell) => wanted.has(cellKey(cell))),
      ),
      preplan: {
        rows: rows.map(({ itemId, quickAddId, recipeId, name, meal, cells }) => ({
          itemId, quickAddId, recipeId, name, meal, cells,
        })),
        removed: preplan.flatMap(({ itemId, was }) =>
          itemId === null ||
          was === null ||
          rows.some((row) => row.itemId === itemId && row.was === was && row.meal === was)
            ? []
            : [{ itemId, meal: was }],
        ),
      },
    }
    startTransition(async () => {
      const response = await fetch(`/api/plan/weeks/${week}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null)
      if (!response?.ok) {
        setMessage('Could not generate the week.')
        return
      }
      const result = (await response.json()) as { meals: number; sides: number; open: number }
      const { sides, open: without } = result
      setDone(
        [
          result.meals > 0
            ? `Planned ${result.meals} ${result.meals === 1 ? 'meal' : 'meals'}` +
              (sides === 0 ? '.' : `, with ${sides} quick ${sides === 1 ? 'add' : 'adds'} to reach your goals.`)
            : 'What you planned is on its days.',
          without > 0
            ? `${without} ${without === 1 ? 'meal has' : 'meals have'} no recipe, as there was nothing left to choose.`
            : '',
        ].join(' ').trim(),
      )
      dialog.current?.close()
      router.refresh()
    })
  }

  // A typed plan is nothing but its days.
  const unfinished = rows.some(
    (row) =>
      row.quickAddId === null &&
      row.recipeId === null &&
      Object.values(row.cells).every((days) => days.length === 0),
  )

  // With no meals there is only a plan to save, and starting over needs some.
  const nothing = meals.length === 0 && (mode === 'replace' || (rows.length === 0 && preplan.length === 0))

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        {over.length < COOKED.length * DAYS.length && (
          <button
            type="button"
            className={button({ variant: started ? 'secondary' : 'primary', size: 'sm' })}
            aria-haspopup="dialog"
            onClick={() => open('fill')}
          >
            {started ? 'Fill more meals' : 'Generate the week'}
          </button>
        )}
        {replaceable > 0 && (
          <button
            type="button"
            className={button({ variant: 'ghost', size: 'sm' })}
            aria-haspopup="dialog"
            onClick={() => open('replace')}
          >
            Generate a different week
          </button>
        )}
      </div>
      {done !== null && (
        <p className="mt-2 text-[13px]" role="status">
          {done}{' '}
          <Link className="underline underline-offset-2" href={`/plan?from=${week}`}>
            See the days
          </Link>
        </p>
      )}

      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        // A click on the dialog itself, not its content, is on the backdrop.
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
        className={cn(
          card,
          'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl p-0 text-(--color-ink)',
          'backdrop:bg-(--color-ink)/40',
        )}
      >
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <div className="flex items-start gap-3 pt-5 pr-4 pb-4 pl-6">
            <div className="min-w-0 flex-1">
              <h2 id={headingId} className="text-xl font-bold">
                Plan the week
              </h2>
              <p className="mt-1 text-[13px] text-(--color-ink-2)">
                Say what is planned, then tick the meals to choose recipes for.
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className={cn(button({ variant: 'ghost', size: 'sm' }), 'px-2')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-(--color-border)">
            <h3 className={heading}>What’s already planned?</h3>
            <PreplanRows rows={rows} onChange={setRows} people={people} options={options} firstDay={firstDay} />
            <h3 className={cn(heading, 'border-t border-(--color-border)')}>Which meals need a recipe?</h3>
            <MealGrid cells={cells} people={people} onChange={tick} />
            {meals.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-(--color-border) px-6 py-4 text-sm">
                <div className="flex items-center gap-2" role="group" aria-label="Different recipes">
                  <span>Cook</span>
                  <button
                    type="button"
                    className={cn(button({ variant: 'secondary', size: 'sm' }), 'px-2')}
                    aria-label="One fewer recipe"
                    disabled={recipes <= fewest}
                    onClick={() => setCount(recipes - 1)}
                  >
                    <Minus className="size-3.5" aria-hidden />
                  </button>
                  <output className="tnum min-w-6 text-center font-bold">{recipes}</output>
                  <button
                    type="button"
                    className={cn(button({ variant: 'secondary', size: 'sm' }), 'px-2')}
                    aria-label="One more recipe"
                    disabled={recipes >= meals.length}
                    onClick={() => setCount(recipes + 1 >= meals.length ? null : recipes + 1)}
                  >
                    <Plus className="size-3.5" aria-hidden />
                  </button>
                  <span>{recipes === 1 ? 'recipe' : 'different recipes'}</span>
                </div>
                <p className="text-[13px] text-(--color-ink-2)">
                  {leftovers === 0
                    ? 'A new one for every meal.'
                    : `${leftovers} ${leftovers === 1 ? 'meal' : 'meals'} will be leftovers.`}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-(--color-border) p-4 pl-6">
            {message !== null ? (
              <p className="min-w-48 flex-1 text-[13px] text-(--color-alert)" role="alert">
                {message}
              </p>
            ) : (
              <p className="min-w-48 flex-1 text-[13px] text-(--color-ink-2)">
                <span className="font-semibold text-(--color-ink)">
                  {meals.length === 0
                    ? 'No meals ticked.'
                    : `${meals.length} ${meals.length === 1 ? 'meal' : 'meals'} to generate.`}
                </span>
                {mode === 'replace' && (
                  <>{' '}                  Replaces {replaceable} {replaceable === 1 ? 'recipe' : 'recipes'}. Anything on the shopping
                  list, or that you put on a day yourself, stays.</>
                )}
              </p>
            )}
            <button type="button" className={button()} disabled={busy || unfinished || nothing} onClick={generate}>
              {busy ? 'Choosing…' : meals.length === 0 ? 'Save plan' : 'Generate'}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
