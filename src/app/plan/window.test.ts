import { describe, it, expect } from 'vitest'
import { parsePlanWindow, planHref } from './window'

const TODAY = new Date('2026-11-25T09:00:00Z') // a Wednesday

describe('parsePlanWindow', () => {
  it('defaults to the current week and two weeks', () => {
    expect(parsePlanWindow({}, TODAY)).toEqual({
      from: new Date('2026-11-23T00:00:00Z'),
      weeks: 2,
    })
  })

  it('snaps a mid-week from to its Monday', () => {
    expect(parsePlanWindow({ from: '2026-12-03' }, TODAY).from.toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    )
  })

  // Review Focus 1: a hostile or broken URL must render the default window.
  it.each(['banana', '', '2026-13-45', '99999-01-01'])(
    'falls back to the current week for from=%s',
    (from) => {
      expect(parsePlanWindow({ from }, TODAY).from.toISOString()).toBe(
        '2026-11-23T00:00:00.000Z',
      )
    },
  )

  it.each([
    ['0', 1],
    ['-3', 1],
    ['abc', 2],
    ['', 2],
    ['999', 12],
    ['2.7', 2],
  ])('clamps weeks=%s to %i', (weeks, expected) => {
    expect(parsePlanWindow({ weeks: weeks as string }, TODAY).weeks).toBe(expected)
  })
})

describe('planHref', () => {
  it('builds a canonical href', () => {
    expect(planHref({ from: new Date('2026-11-23T00:00:00Z'), weeks: 3 })).toBe(
      '/plan?from=2026-11-23&weeks=3',
    )
  })
})
