'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Where a dragged row would land. */
export interface DropTarget {
  /** The section it is over, or '' where the list has none. */
  section: string
  /** The row it goes after, or null for the top of the section. */
  afterId: string | null
}

/** How near the edge of the window starts it scrolling, and how fast. */
const EDGE = 80
const SPEED = 14
/** A press that moves less than this is not a drag. */
const SLOP = 4

/**
 * Dragging rows between lists by a handle, by mouse or by finger.
 *
 * Lists are found by `data-section` and rows by `data-row`. Rows stay where
 * they are until the drop, with a line showing where it would go: moving the
 * pressed row about in the page would end a touch part way through.
 */
export function useRowDrag(onDrop: (id: string, target: DropTarget) => void) {
  const container = useRef<HTMLDivElement>(null)
  const chip = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [target, setTarget] = useState<DropTarget | null>(null)
  // Whatever the page last rendered, as the list may change during a drag.
  const latest = useRef(onDrop)
  const stop = useRef<(() => void) | null>(null)
  // Where on the screen a row should still be once the page has redrawn.
  const hold = useRef<{ id: string; middle: number } | null>(null)

  useEffect(() => () => stop.current?.(), [])

  useLayoutEffect(() => {
    latest.current = onDrop
  })

  // Empty sections come and go with the drag. Scrolling by as much as they
  // moved the row keeps it under the pointer.
  useLayoutEffect(() => {
    if (hold.current === null) return
    const { id, middle } = hold.current
    hold.current = null
    const row = rowOf(id)
    if (row) window.scrollBy({ top: middleOf(row) - middle, behavior: 'instant' })
  }, [dragging])

  function rowOf(id: string) {
    return container.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`) ?? null
  }

  function targetAt(y: number, id: string): DropTarget | null {
    let nearest: HTMLElement | null = null
    let distance = Infinity
    for (const section of container.current?.querySelectorAll<HTMLElement>('[data-section]') ?? []) {
      const { top, bottom } = section.getBoundingClientRect()
      const away = Math.max(top - y, y - bottom, 0)
      if (away < distance) {
        distance = away
        nearest = section
      }
    }
    if (nearest === null) return null
    let afterId: string | null = null
    for (const row of nearest.querySelectorAll<HTMLElement>('[data-row]')) {
      if (row.dataset.row !== id && middleOf(row) < y) afterId = row.dataset.row!
    }
    return { section: nearest.dataset.section!, afterId }
  }

  function start(event: React.PointerEvent, id: string) {
    if (event.button !== 0 || !event.isPrimary || stop.current !== null) return
    const { pointerId, clientY: from } = event
    let { clientX: x, clientY: y } = event
    let active = false
    let frame = 0
    let current: DropTarget | null = null

    const place = () => {
      if (chip.current) chip.current.style.transform = `translate(${x + 14}px, ${y - 18}px)`
      const next = targetAt(y, id)
      if (next?.section === current?.section && next?.afterId === current?.afterId) return
      current = next
      setTarget(next)
    }
    const tick = () => {
      const by = y < EDGE ? -SPEED : y > window.innerHeight - EDGE ? SPEED : 0
      if (by !== 0) window.scrollBy({ top: by, behavior: 'instant' })
      place()
      frame = requestAnimationFrame(tick)
    }
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return
      x = moved.clientX
      y = moved.clientY
      if (active || Math.abs(y - from) < SLOP) return
      active = true
      const row = rowOf(id)
      if (row) hold.current = { id, middle: middleOf(row) }
      setDragging(id)
      frame = requestAnimationFrame(tick)
    }
    const finish = (drop: boolean) => {
      listening.abort()
      cancelAnimationFrame(frame)
      stop.current = null
      if (!active) return
      const landing = drop ? targetAt(y, id) : null
      const row = rowOf(id)
      // Dropped into a section, it stays where it was let go. A plain list does
      // not shift, so there is nothing to make up for.
      if (landing) hold.current = landing.section === '' ? null : { id, middle: y }
      else if (row) hold.current = { id, middle: middleOf(row) }
      setDragging(null)
      setTarget(null)
      if (landing) latest.current(id, landing)
    }

    const listening = new AbortController()
    const { signal } = listening
    window.addEventListener('pointermove', move, { signal })
    window.addEventListener('pointerup', (up) => {
      if (up.pointerId !== pointerId) return
      y = up.clientY
      finish(true)
    }, { signal })
    window.addEventListener('pointercancel', (gone) => {
      if (gone.pointerId === pointerId) finish(false)
    }, { signal })
    window.addEventListener('keydown', (pressed) => {
      if (pressed.key === 'Escape') finish(false)
    }, { signal })
    stop.current = () => {
      listening.abort()
      cancelAnimationFrame(frame)
      stop.current = null
    }
  }

  return { container, chip, dragging, target, start }
}

function middleOf(element: HTMLElement): number {
  const { top, bottom } = element.getBoundingClientRect()
  return (top + bottom) / 2
}
