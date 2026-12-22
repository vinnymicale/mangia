import { describe, it, expect } from 'vitest'
import { matchProduct } from './match'

describe('matchProduct', () => {
  it.each([
    ['chicken breast', 'Boneless & Skinless Fresh Chicken Breast', 'yes'],
    ['boneless skinless chicken breast', 'Boneless & Skinless Fresh Chicken Breast', 'yes'],
    ['chicken breast', 'Springer Fresh Whole Chickens', 'maybe'],
    ['chicken breast', "Mrs. Budd's Fresh Original Chicken Pie", 'no'],
    ['chicken breast', 'Market Basket Fresh Chicken Wings', 'no'],
    ['pork tenderloin', 'Boneless Fresh Pork Tenderloins', 'yes'],
    ['pork tenderloin', 'Bell & Evans Fresh Chicken Tenderloins', 'no'],
    ['salmon fillets', 'Fresh Ocean Farm Raised Norwegian Salmon Fillets', 'yes'],
    ['salmon fillets', 'Acme Smoked Salmon 3 oz.', 'no'],
    ['hot smoked salmon', 'Acme Smoked Salmon 3 oz.', 'maybe'],
    ['ground beef', 'Catelli Organic Grass-Fed Ground Beef 90% Lean', 'yes'],
    ['ground turkey', 'Jennie-O Turkey Breast', 'no'],
    ['sirloin steak', 'Catelli Grass-Fed Ribeye Steaks', 'no'],
    ['raw shrimp', 'Market Basket EZ-Peel Raw Shrimp 26-30 ct', 'yes'],
    ['raw shrimp', 'Niji Sushi Crispy Onion Spicy Shrimp Tempura with Crab Roll', 'no'],
    ['red onion', 'Yellow Onions 5 lb.', 'no'],
    ['baby potatoes', "Lay's Potato Chips 5-8 oz.", 'no'],
    ['sweet potatoes', 'The Little Potato Company Baby Potatoes 3 lb.', 'no'],
    ['cauliflower florets', 'Snow White Cauliflower', 'maybe'],
    ['canned black beans', 'Green Giant Snipped Green Beans', 'no'],
    ['gluten-free spaghetti', 'Barilla Pasta', 'no'],
    ['brown sugar', 'Tree Sugar Cookies', 'no'],
    ['bacon', 'Yankee Trader Scallops Wrapped in Bacon', 'no'],
  ])('%s against %s is %s', (ingredient, name, expected) => {
    expect(matchProduct(ingredient, { name, description: null })).toBe(expected)
  })

  it('finds a diet claim in the small print', () => {
    const pasta = { name: 'Barilla Spaghetti', description: '12 oz. Gluten Free' }
    expect(matchProduct('gluten-free spaghetti', pasta)).toBe('yes')
    expect(matchProduct('gluten-free spaghetti', { ...pasta, description: null })).toBe('no')
  })

  it('knows a rib eye by either spelling', () => {
    expect(matchProduct('ribeye steak', { name: 'Boneless Rib Eye Steaks', description: null })).toBe('yes')
  })
})
