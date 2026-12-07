import { describe, expect, it } from 'vitest'
import {
  daysOfWeek,
  startOfDayUtc,
  startOfWeek,
  weekLabel,
  weekStartsBetween,
} from './dates'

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

describe('weekLabel', () => {
  // A Wednesday, so the label is never an artefact of landing on a Monday.
  const TODAY = new Date('2026-12-09T15:30:00Z')
  const MONDAY_THIS = new Date('2026-12-07T00:00:00Z')

  it('names the week containing today', () => {
    expect(weekLabel(MONDAY_THIS, TODAY)).toBe('This week')
  })

  it('names the week either side', () => {
    expect(weekLabel(new Date('2026-12-14T00:00:00Z'), TODAY)).toBe('Next week')
    expect(weekLabel(new Date('2026-11-30T00:00:00Z'), TODAY)).toBe('Last week')
  })

  it('gives no label once the date is easier to read than the phrase', () => {
    expect(weekLabel(new Date('2026-12-21T00:00:00Z'), TODAY)).toBeNull()
    expect(weekLabel(new Date('2026-11-23T00:00:00Z'), TODAY)).toBeNull()
  })

  it('labels from any day inside a week, not just its Monday', () => {
    // Sunday night, the last hour of the current week.
    const sunday = new Date('2026-12-13T23:59:59Z')
    expect(weekLabel(MONDAY_THIS, sunday)).toBe('This week')
    // And the following Monday has rolled over.
    expect(weekLabel(MONDAY_THIS, new Date('2026-12-14T00:00:00Z'))).toBe('Last week')
  })

  it('takes a weekStart that is not a Monday', () => {
    // Callers pass week starts, but a mid-week date must not shift the answer.
    expect(weekLabel(new Date('2026-12-10T08:00:00Z'), TODAY)).toBe('This week')
  })

  it('counts whole weeks across a year boundary', () => {
    const dec28 = new Date('2026-12-28T00:00:00Z')
    expect(weekLabel(dec28, new Date('2026-12-30T12:00:00Z'))).toBe('This week')
    expect(weekLabel(new Date('2027-01-04T00:00:00Z'), new Date('2026-12-30T12:00:00Z'))).toBe(
      'Next week',
    )
  })
})
