import { describe, expect, it } from 'vitest'
import { daysOfWeek, startOfDayUtc, startOfWeek, weekStartsBetween } from './dates'

describe('startOfDayUtc', () => {
  it('strips the time, in UTC', () => {
    expect(startOfDayUtc(new Date('2026-11-25T18:42:11.500Z')).toISOString())
      .toBe('2026-11-25T00:00:00.000Z')
  })
})

describe('startOfWeek', () => {
  it('returns the same day for a Monday', () => {
    expect(startOfWeek(new Date('2026-11-23T12:00:00Z')).toISOString())
      .toBe('2026-11-23T00:00:00.000Z')
  })
  it('walks back to Monday from a Sunday', () => {
    expect(startOfWeek(new Date('2026-11-29T12:00:00Z')).toISOString())
      .toBe('2026-11-23T00:00:00.000Z')
  })
  it('walks back to Monday from a Wednesday', () => {
    expect(startOfWeek(new Date('2026-11-25T12:00:00Z')).toISOString())
      .toBe('2026-11-23T00:00:00.000Z')
  })
})

describe('weekStartsBetween', () => {
  it('returns one Monday per week, starting from the containing week', () => {
    expect(weekStartsBetween(new Date('2026-11-25T00:00:00Z'), 2).map((d) => d.toISOString()))
      .toEqual(['2026-11-23T00:00:00.000Z', '2026-11-30T00:00:00.000Z'])
  })
  it('crosses a month boundary', () => {
    expect(weekStartsBetween(new Date('2026-11-30T00:00:00Z'), 2).map((d) => d.toISOString()))
      .toEqual(['2026-11-30T00:00:00.000Z', '2026-12-07T00:00:00.000Z'])
  })
})

describe('daysOfWeek', () => {
  it('returns Monday through Sunday', () => {
    const days = daysOfWeek(new Date('2026-11-23T00:00:00Z'))
    expect(days).toHaveLength(7)
    expect(days[0].toISOString()).toBe('2026-11-23T00:00:00.000Z')
    expect(days[6].toISOString()).toBe('2026-11-29T00:00:00.000Z')
  })
})
