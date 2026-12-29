import { describe, expect, it } from 'vitest'
import { averageFit, compareToGoals, goalFit, type GoalPerson } from './goals'
import { NO_MACROS, type Macros } from './macros'

const GOALS: Macros = { kcal: 2400, protein: 180, carbs: 260, fat: 70, fiber: 33 }
const vinny: GoalPerson = { name: 'Vinny', goals: GOALS, daily: { ...NO_MACROS } }
const lean: Macros = { kcal: 553, protein: 54, carbs: 60, fat: 15, fiber: 11 }
const fatty: Macros = { kcal: 902, protein: 49, carbs: 57, fat: 54, fiber: 12 }

describe('compareToGoals', () => {
  it('says what is left, on target and over', () => {
    const day = { kcal: 2120, protein: 171, carbs: 228, fat: 81, fiber: 50 }
    expect(compareToGoals(day, GOALS).map(({ key, text, warn }) => [key, text, warn])).toEqual([
      ['kcal', '280 left', false],
      ['protein', 'on target', false],
      ['carbs', '32 g left', false],
      ['fat', '11 g over', true],
      // More fiber than planned is nothing to warn about.
      ['fiber', '17 g over', false],
    ])
  })

  it('leaves out goals that are not set', () => {
    const only = { ...NO_MACROS, protein: 100 }
    expect(compareToGoals(null, only)).toMatchObject([{ key: 'protein', total: 0, status: 'under' }])
  })
})

describe('goalFit', () => {
  it('prefers lean and high in protein', () => {
    expect(goalFit(lean, vinny)!).toBeGreaterThan(goalFit(fatty, vinny)!)
  })

  it('is null with nothing to compare', () => {
    expect(goalFit(NO_MACROS, vinny)).toBeNull()
    expect(goalFit(lean, { ...vinny, goals: NO_MACROS })).toBeNull()
  })

  it('asks for less protein once a shake is planned', () => {
    const modest = { ...lean, protein: 45 }
    const shake = { ...vinny, daily: { ...NO_MACROS, protein: 48 } }
    expect(goalFit(modest, shake)!).toBeGreaterThan(goalFit(modest, vinny)!)
  })

  it('has less room for fat after fatty picks', () => {
    const medium = { ...lean, fat: 28 }
    expect(goalFit(medium, vinny, [fatty])!).toBeLessThan(goalFit(medium, vinny)!)
  })

  it('weighs everyone alike', () => {
    const small = { ...vinny, name: 'Emily', goals: { ...NO_MACROS, kcal: 1000 } }
    const both = averageFit(fatty, [vinny, small])!
    expect(both).toBeCloseTo((goalFit(fatty, vinny)! + goalFit(fatty, small)!) / 2)
  })
})
