import { describe, expect, it } from 'vitest'
import { MAX_PIPS, isPlannable, poolRowState, sortPoolRows } from './servings'

describe('poolRowState', () => {
  it('counts what is left while there is room', () => {
    const state = poolRowState({ servings: 2, servingsUsed: 0 })
    expect(state.status).toBe('open')
    expect(state.text).toBe('2 of 2 left')
    expect(state.pips).toEqual({ filled: 0, empty: 2 })
    expect(state.dimmed).toBe(false)
  })

  it('fills one pip per planned serving', () => {
    const state = poolRowState({ servings: 3, servingsUsed: 1 })
    expect(state.text).toBe('2 of 3 left')
    expect(state.pips).toEqual({ filled: 1, empty: 2 })
  })

  it('dims the row once every serving is placed', () => {
    const state = poolRowState({ servings: 2, servingsUsed: 2 })
    expect(state.status).toBe('planned')
    expect(state.text).toBe('All planned')
    expect(state.left).toBe(0)
    expect(state.dimmed).toBe(true)
  })

  it('reports over-planning without dimming', () => {
    const state = poolRowState({ servings: 2, servingsUsed: 3 })
    expect(state.status).toBe('over')
    expect(state.over).toBe(1)
    expect(state.text).toBe('1 over')
    // Not dimmed: an over-planned row needs attention, not hiding.
    expect(state.dimmed).toBe(false)
  })

  it('never dims or counts down an untracked item', () => {
    expect(poolRowState({ servings: null, servingsUsed: 0 })).toMatchObject({
      status: 'untracked',
      text: 'Not planned yet',
      dimmed: false,
      pips: { filled: 0, empty: 0 },
    })
    expect(poolRowState({ servings: null, servingsUsed: 4 })).toMatchObject({
      status: 'untracked',
      text: 'Planned 4×',
      dimmed: false,
    })
  })

  it('drops the pips past the cap and keeps the text', () => {
    const state = poolRowState({ servings: MAX_PIPS + 1, servingsUsed: 1 })
    expect(state.pips).toEqual({ filled: 0, empty: 0 })
    expect(state.text).toBe(`${MAX_PIPS} of ${MAX_PIPS + 1} left`)
  })

  it('draws the cap exactly', () => {
    const state = poolRowState({ servings: MAX_PIPS, servingsUsed: 2 })
    expect(state.pips).toEqual({ filled: 2, empty: MAX_PIPS - 2 })
  })

  it('treats a negative used count as none planned', () => {
    expect(poolRowState({ servings: 2, servingsUsed: -1 }).text).toBe('2 of 2 left')
  })
})

describe('isPlannable', () => {
  it('excludes groceries and nothing else', () => {
    expect(isPlannable('grocery')).toBe(false)
    expect(isPlannable('recipe')).toBe(true)
    expect(isPlannable('meal')).toBe(true)
    expect(isPlannable('manual')).toBe(true)
  })
})

describe('sortPoolRows', () => {
  it('moves fully planned rows to the bottom and keeps the rest in order', () => {
    const rows = [
      { id: 'a', servings: 2, servingsUsed: 2 },
      { id: 'b', servings: 2, servingsUsed: 0 },
      { id: 'c', servings: 1, servingsUsed: 1 },
      { id: 'd', servings: null, servingsUsed: 9 },
    ]
    expect(sortPoolRows(rows).map((r) => r.id)).toEqual(['b', 'd', 'a', 'c'])
  })

  it('leaves over-planned rows in the top section', () => {
    const rows = [
      { id: 'over', servings: 1, servingsUsed: 5 },
      { id: 'done', servings: 1, servingsUsed: 1 },
    ]
    expect(sortPoolRows(rows).map((r) => r.id)).toEqual(['over', 'done'])
  })

  it('does not mutate its input', () => {
    const rows = [
      { servings: 1, servingsUsed: 1 },
      { servings: 1, servingsUsed: 0 },
    ]
    const copy = [...rows]
    sortPoolRows(rows)
    expect(rows).toEqual(copy)
  })
})
