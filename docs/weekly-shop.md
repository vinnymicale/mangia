# Planning a week's shop from the Market Basket flyer

Pick how many recipes you want, see which ones use what is on sale, and get one
shopping list with the sale prices marked.

## One-time setup

1. In **Settings**, set the usual number of recipes a week, the tags every
   suggestion must have (such as `gluten-free`), and the foods to avoid. All of
   these start empty. A recipe missing a required tag is not suggested, so tag
   recipes accurately. These are filters on tags and names, not an allergy check.
2. In **Staples**, add the oils and seasonings you always have. The page offers
   the ones your recipes use. Until they are staples, every list asks for olive
   oil, and a sale on it counts as a reason to cook nearly everything.

## Each week

1. Open **Plan** and press **Plan this week's shop**.
2. Press **Load this week's flyer**. Nothing is fetched until you do.
3. Open the possible matches and answer the ones you can. "Pork tenderloin" is
   matched on its own; a product that only might be the ingredient is asked
   about once and remembered. With an LLM configured it answers what it can
   first. Only certain matches count as sales.
4. Add recipes until the count is met. Each suggestion says why it is there.
   Anything not suggested can be found under **All recipes**.
5. Press **Make shopping list**.

The recipes are ordinary entries on the Plan board, so it does not matter which
page they were added from. An entry typed on the board counts as a recipe when
its name matches a recipe's title exactly. Otherwise it is shown, but has no
ingredients to shop for.

## Changing the week after the list is made

A week has one list. **Update list** (on the list) or **Update shopping list**
(on the shop page) works it out again from the week's recipes:

- What you checked stays checked, unless more of it is now needed. Then it is
  unchecked and says how much you had.
- Things you typed in are never touched.
- Unchecked lines that no recipe needs any more are removed.
- Sale prices are refreshed while the flyer is running. After that they stay as
  they were.

Checked lines on a week's list can be hidden but not cleared, because clearing
one would forget it was bought and the next update would ask for it again.
Lists made from **Lists** are separate and work as before.

Quantities are what the recipes are written for. Servings set on the plan do
not scale them.

## Where the flyer comes from

Market Basket's own site reads its digital flyer from a JSON address, and Mangia
reads the same one:

```
https://www.shopmarketbasket.com/wp-json/mb/v1/weekly-flyer
```

It is undocumented, so it can move or change without notice. If it moves, set
`MARKET_BASKET_FLYER_URL` to the new address.

### If the download fails

Mangia does not retry or try to get around a refusal. It shows a paste box
instead:

1. Follow the link to the flyer data in your own browser.
2. Select everything on the page and copy it.
3. Paste it into **Paste the flyer data** and press **Use pasted flyer**.

If the store changes the format, Mangia says it could not read it and keeps the
flyer it had.

## What is kept

The last four flyers are kept, and they are left out of exports and backups
because they can be loaded again. Your answers about matches and your settings
are included.
