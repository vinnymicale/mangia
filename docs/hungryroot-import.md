# Importing a Hungryroot cart into the planner

The planner's weekly list can be filled straight from a Hungryroot cart. There
is no integration and no stored credentials — a bookmarklet reads the cart in
your own browser and copies JSON, and you paste that into Mangia.

## One-time setup

1. Run `npm run bookmarklet`. It prints one long `javascript:` line.
2. Make a new bookmark in your browser and paste that whole line as its URL.
3. Name it something like **Export cart**.

Copy the printed line as-is — don't collapse
[`scripts/hungryroot-bookmarklet.js`](../scripts/hungryroot-bookmarklet.js) by
hand. A bookmarklet is a single line, and joining the source's lines yourself
silently breaks it: a `//` comment swallows the rest of the program, and the
source leans on automatic semicolon insertion, so two statements merge into a
syntax error. `npm run bookmarklet` runs it through a real parser instead.

## Each week

1. Sign in to hungryroot.com and open your cart.
2. Click the bookmark. It copies the cart to your clipboard and tells you how
   many items it found.
3. In Mangia, open **Plan**, pick the week, and paste into
   **Paste Hungryroot export**.
4. Press **Preview** to see what would be added, then **Add to this week**.

Mangia itself never reads your clipboard — it is served over plain http on your
LAN, where the clipboard API is unavailable. The paste box is an ordinary
textarea, so `Ctrl+V` is all that is needed.

## What gets imported

| Hungryroot line | Lands in the pool as | Servings |
| --- | --- | --- |
| A bundle with a pairing | a **recipe** | `pairing.servings` from the cart |
| A loose product marked as a meal | a **meal** | its quantity (one packaged meal is one serving) |
| Anything else loose | a **grocery** | none; groceries are not planned |

A recipe's servings come from `bundles[].pairing.servings`, an integer. In the
cart captured on 2026-12-07 every recipe said 2, matching the cart's top-level
`serving_size: 2` — so this may be the account's servings-per-recipe setting
rather than a number that varies per recipe. Either way it is what Hungryroot
shipped for, so it is what the planner counts.
(`pairing.nutrition.serving_size` is also present but always reads `"0.00"`,
and is ignored.) An export from a version-1 bookmarklet has no servings field;
those recipes import untracked and show a stepper instead.

Re-importing the same week updates quantities instead of duplicating rows, and
it only touches rows that came from Hungryroot — anything typed by hand is left
alone. Servings are only ever *filled in*, never overwritten: a count the cook
set with the stepper survives a re-import.

## Known gaps

- A free gift arrives as a grocery. Delete the row after importing.
- If Hungryroot changes their cart API, the bookmarklet falls back to reading
  the page itself, which yields names only (every item as a grocery, quantity
  1). Fix the kinds by hand, or type the names in directly.

## Fixed in version 2

Version 1 of the bookmarklet read the product reference on a loose line as
`order_details[].product_id`. The live API calls it **`product`** and has no
`product_id` at all, so:

- the bookmarklet looked up an undefined id and silently skipped every
  pre-made meal and loose grocery, exporting recipes only; and
- pasting a raw cart into the box imported *nothing* — the schema required
  `product_id`, so validation failed on the whole payload and `parseCart`
  returned an empty list.

The synthetic `cart.json` fixture used `product_id`, which is why no test
caught it. `cart-real.json` is a scrubbed capture of a real cart and now
covers both spellings.

Servings were dropped too, for a separate reason: the build escaped `%` by
hand and then called `encodeURI`, which escaped the `%` of that escape. The
minified check `i % 1 === 0` reached the browser as `i % 251 === 0` — still
valid JavaScript, always false, so no recipe ever got a serving count.
`npm run bookmarklet` now refuses to print a bookmarklet that does not decode
back to exactly what esbuild produced, and `src/lib/hungryroot/bookmarklet.test.ts`
builds the real artifact and runs it against the captured cart.

**Re-create your bookmark** with `npm run bookmarklet` — a saved version-1
bookmark still drops meals and groceries.

## Safety

The bookmarklet is read-only: it issues a single `GET` and never modifies the
cart, submits an order, or calls any side-effecting endpoint.
