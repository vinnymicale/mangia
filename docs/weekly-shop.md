# Planning a week's shop from the Market Basket flyer

Pick how many recipes you want, see which ones use what is on sale, and put
them on the shopping list with the sale prices marked.

## One-time setup

1. In **Settings**, set the usual number of recipes a week, the tags every
   suggestion must have (such as `gluten-free`), and the foods to avoid. The
   tags, foods and preferences are optional and start empty, which means every
   recipe can be suggested. The number is only the goal shown while planning a
   shop; it does not limit the Plan board or the shopping list. A recipe missing
   a required tag is not suggested, so tag recipes accurately. These are filters
   on tags and names, not an allergy check.
2. In **Settings**, under **Staples & tags**, add the oils and seasonings you always have. The page offers
   the ones your recipes use. Until they are staples, every recipe asks for olive
   oil, and a sale on it counts as a reason to cook nearly everything.

3. Optional: in **Settings**, under **Household**, set daily goals for anyone who
   has them: calories, protein, carbs, fat and fiber. Suggestions then lead with
   what fits, allowing for quick adds already planned that week, such as a shake.
   With goals for two people, a recipe is judged on how well it suits both.
   With none, nothing changes. **Match macro goals**, beside **Suggested**, switches
   this off and back on. It applies to every week, and to generating one.

## Each week

1. Open **List** and press **Plan this week's shop**. To shop ahead, press
   **Next week** on the page that opens.
2. Press **Load this week's flyer**. Nothing is fetched until you do.
3. Open the possible matches, at the bottom of the **Flyer** tab, and answer the ones you can. "Pork tenderloin" is
   matched on its own; a product that only might be the ingredient is asked
   about once and remembered. With an LLM configured it answers what it can
   first. Only certain matches count as sales.
4. Add recipes until the count is met. Each suggestion says why it is there. If
   you want what is on sale but not that dish, press **Swap** and pick another
   recipe that uses it. A swap lasts while you plan that week; to undo it, swap
   back.
   Anything not suggested can be found under **All recipes**.
5. Press **Add to shopping list**.

### Letting it choose

**Generate the week** fills the places left, using the same ranking with some
chance added. Recipes planned in the two weeks before or after are left out while
there are enough others. When it goes by macro goals, recipes using something on
sale come first as long as they fit about as well as the rest, with up to two of
any one protein chosen that way. **Generate a different week** starts over, but leaves
anything on the shopping list, or that you put on a day yourself.

The recipes also go onto the week's days on the **Plan** page: dinners first, then
lunches, for everyone in the household. A meal that already has something in it is
left alone, and so are meals that have passed. A recipe that makes enough for more
than one meal fills a second one within three days.

If someone has macro goals and **Match macro goals** is on, quick adds are put
beside those recipes where that day would fall short, at most three to a meal and
each once a day. A meal with nothing planned keeps its share of the day, so an open
lunch does not mean a bigger dinner. In a quick add's settings, choose which meals it
may be added to; with none ticked it never is. One for breakfast can fill an empty
breakfast. **Add to shopping list** includes these
quick adds, counted in servings, except the ones marked as staples. Ones you put on
a day yourself are not added to the list.

Beside each pick in **Your week**:

- **Swap** trades it for another recipe, or drops it and makes more of another
  one you picked. Any days it was on follow the change, and the quick adds beside
  it are chosen again.
- **Double** makes it twice, for leftovers. It then fills two of the week's
  places, and twice as much goes on the shopping list.

Both stop once the recipe is on the shopping list.

The recipes are ordinary entries on the Plan board, so it does not matter which
page they were added from. An entry typed on the board counts as a recipe when
its name matches a recipe's title exactly. Otherwise it is shown, but has no
ingredients to shop for.

## Shopping from the flyer

The **Flyer** tab on the **List** page shows the flyer on its own. Search it by
ingredient or product, or unfold a section. **Add to list** puts one thing on
the list. Under **On sale for your recipes**, press an ingredient to see the
recipes that use it and add one of those instead. A product's name opens its page
on the store's site, to see exactly what it is. **View on Market Basket** opens
the flyer itself there.

Bakery, Beer & Wine, Cheese Shoppe, Delicatessen, Market's Cafe, Market's Kitchen
and Sushi are left out, though a product there that a recipe uses still shows
under **On sale for your recipes**.

## Changing the week afterwards

There is one shopping list, and a week's recipes go onto whatever is already on
it. Each planned recipe is added once, so after picking another the button only
adds the new one.

- What is checked is never touched. If a new recipe needs more of something
  already bought, that goes on as a new line.
- Taking a recipe out of the week does not take it off the list, since it may be
  half bought. Use the **×** beside its name on the list: that removes its share
  of anything not bought yet.
- A recipe planned again another week is added again, even if something from last
  time, such as salt, was never checked off.
- Sale prices show while the flyer is running, and go when it ends.

A recipe is bought for the servings it is planned for: one that serves 4,
planned for 6, goes on at one and a half times. Set the servings on the Plan
board before adding the week. Afterwards, use − and + beside **On the list** on
the recipe. An entry typed on the board is bought as the recipe is written.

**Clear list** empties it, bought or not. The week's recipes that were still
being shopped for can then be added again.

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
