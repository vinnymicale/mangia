import { describe, it, expect } from 'vitest'
import { flyerStatus, pickFlyer } from './pick'

const day = (text: string) => new Date(`${text}T00:00:00Z`)
const flyer = (from: string, to: string) => ({ startsOn: day(from), endsOn: day(to) })
const DEC13 = flyer('2026-12-13', '2026-12-26')
const DEC27 = flyer('2026-12-27', '2027-01-02')

describe('flyerStatus', () => {
  it.each([
    ['2026-12-21', '2026-12-22', 'current'],
    // The last day still counts.
    ['2026-12-21', '2026-12-26', 'current'],
    ['2026-12-28', '2026-12-26', 'ends-before-week'],
    ['2026-12-21', '2026-12-27', 'expired'],
  ])('week of %s seen on %s is %s', (week, today, status) => {
    expect(flyerStatus(DEC13, day(week), day(today))).toBe(status)
  })
})

describe('pickFlyer', () => {
  it('prefers one not expired, then one covering the week, then one running', () => {
    // On the 26th, next week is better shopped from next week's flyer.
    expect(pickFlyer([DEC13, DEC27], day('2026-12-28'), day('2026-12-26'))).toBe(DEC27)
    expect(pickFlyer([DEC13, DEC27], day('2026-12-21'), day('2026-12-22'))).toBe(DEC13)
    expect(pickFlyer([DEC13, DEC27], day('2026-12-21'), day('2026-12-27'))).toBe(DEC27)
    expect(pickFlyer([DEC13], day('2026-12-28'), day('2026-12-22'))).toBe(DEC13)
    expect(pickFlyer([], day('2026-12-28'), day('2026-12-22'))).toBeNull()
  })
})
