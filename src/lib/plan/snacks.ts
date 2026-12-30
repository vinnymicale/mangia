import type { Macros } from './macros'

/**
 * Snack ideas without gluten or dairy, and without added sugar, refined grains
 * or processed meat. Macros are for the amount named, from USDA figures for the
 * plain food; a brand's label wins where there is one.
 */
export interface SnackIdea extends Macros {
  name: string
  /** What to put on the shopping list, comma separated. */
  buy: string
}

const snack = (
  name: string, buy: string, kcal: number, protein: number, carbs: number, fat: number, fiber: number,
): SnackIdea => ({ name, buy, kcal, protein, carbs, fat, fiber })

export const SNACK_IDEAS: SnackIdea[] = [
  // Fruit
  snack('Apple', 'apples', 95, 0.5, 25, 0.3, 4.4),
  snack('Pear', 'pears', 101, 0.6, 27, 0.2, 5.5),
  snack('Orange', 'oranges', 65, 1.3, 16, 0.3, 3.4),
  snack('Clementines (2)', 'clementines', 70, 1.3, 18, 0.2, 2.5),
  snack('Kiwis (2)', 'kiwi', 84, 1.6, 20, 0.7, 4.1),
  snack('Strawberries (1 cup)', 'strawberries', 49, 1, 12, 0.5, 3),
  snack('Raspberries (1 cup)', 'raspberries', 64, 1.5, 15, 0.8, 8),
  snack('Blackberries (1 cup)', 'blackberries', 62, 2, 14, 0.7, 7.6),
  snack('Cherries (1 cup)', 'cherries', 87, 1.5, 22, 0.3, 2.9),
  snack('Grapes (1 cup)', 'grapes', 104, 1.1, 27, 0.2, 1.4),
  snack('Pineapple (1 cup)', 'pineapple', 82, 0.9, 22, 0.2, 2.3),
  snack('Mango (1 cup)', 'mango', 99, 1.4, 25, 0.6, 2.6),
  // Fruit with something to go with it
  snack('Apple + almond butter (1 tbsp)', 'apples, almond butter', 193, 3.8, 28, 9.2, 6),
  snack('Banana + almond butter (1 tbsp)', 'bananas, almond butter', 203, 4.7, 30, 9.3, 4.7),
  snack('Medjool dates (2) + walnuts (1/2 oz)', 'medjool dates, walnuts', 226, 3, 38, 9.3, 4.2),
  snack('Blueberries (1/2 cup) + walnuts (1/2 oz)', 'blueberries, walnuts', 135, 2.7, 13, 9.5, 2.8),
  // Nuts and seeds
  snack('Walnuts (1 oz)', 'walnuts', 185, 4.3, 3.9, 18.5, 1.9),
  snack('Pistachios, shelled (1 oz)', 'pistachios', 159, 5.7, 7.7, 12.9, 3),
  snack('Cashews (1 oz)', 'cashews', 157, 5.2, 8.6, 12.4, 0.9),
  snack('Macadamias (1 oz)', 'macadamias', 204, 2.2, 3.9, 21.5, 2.4),
  snack('Pecans (1 oz)', 'pecans', 196, 2.6, 3.9, 20.4, 2.7),
  snack('Pumpkin seeds, shelled (1 oz)', 'pumpkin seeds', 158, 8.6, 3, 13.9, 1.7),
  snack('Sunflower seeds, shelled (1 oz)', 'sunflower seeds', 166, 5.9, 5.7, 14.6, 2.4),
  // Vegetables and dips
  snack('Carrots (1 cup) + hummus (1/4 cup)', 'baby carrots, hummus', 195, 6, 21, 11, 7),
  snack('Bell pepper + guacamole (1/4 cup)', 'red bell pepper, guacamole', 129, 2.4, 12, 9, 6.5),
  snack('Cucumber + hummus (1/4 cup)', 'cucumber, hummus', 160, 6, 14, 11, 4.5),
  snack('Celery + almond butter (2 tbsp)', 'celery, almond butter', 210, 7.3, 9, 18, 4.9),
  snack('Avocado (1/2)', 'avocado', 160, 2, 8.5, 14.7, 6.7),
  snack('Olives (10 large)', 'olives', 51, 0.4, 2.8, 4.7, 1.4),
  snack('Baked sweet potato (medium)', 'sweet potatoes', 103, 2.3, 24, 0.2, 3.8),
  // Protein
  snack('Hard-boiled eggs (2)', 'eggs', 155, 12.6, 1.1, 10.6, 0),
  snack('Edamame, shelled (1 cup)', 'frozen edamame', 188, 18.5, 14, 8, 8),
  snack('Tuna in water (1 can) + cucumber', 'canned tuna in water, cucumber', 140, 28, 5, 1, 0.7),
  snack('Sardines in olive oil (1 tin)', 'sardines in olive oil', 191, 22.7, 0, 10.5, 0),
  snack('Smoked salmon (3 oz) + cucumber', 'smoked salmon, cucumber', 115, 16.5, 5, 3.8, 0.7),
  snack('Roasted chickpeas (1/2 cup)', 'canned chickpeas', 164, 7, 23, 4, 6),
  snack('Turkey breast (3 oz) + avocado (1/4)', 'roasted turkey breast, avocado', 205, 26, 4.3, 9.3, 3.4),
  // With a bit more to them
  snack('Chia pudding with almond milk (2 tbsp seeds)', 'chia seeds, unsweetened almond milk', 160, 5.5, 11, 11, 9.8),
  snack('Rice cakes (2) + avocado (1/4)', 'gluten-free rice cakes, avocado', 150, 2.5, 19, 7.8, 4),
  snack('Air-popped popcorn (3 cups)', 'popcorn kernels', 93, 3, 19, 1.1, 3.5),
  snack('Dark chocolate, 85% dairy-free (1 oz)', 'dairy-free dark chocolate', 170, 3, 10, 14, 4),
]
