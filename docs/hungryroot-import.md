# Importing a Hungryroot cart into the planner

The planner's weekly list can be filled straight from a Hungryroot cart. There
is no integration and no stored credentials — a bookmarklet reads the cart in
your own browser and copies JSON, and you paste that into Mangia.

## One-time setup

1. Open [`scripts/hungryroot-bookmarklet.js`](../scripts/hungryroot-bookmarklet.js).
2. Make a new bookmark in your browser. For its URL, type `javascript:` and
   then paste the whole file after it, on one line.
3. Name it something like **Export cart**.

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

| Hungryroot line | Lands in the pool as |
| --- | --- |
| A bundle with a pairing | a **recipe** |
| A loose product marked as a meal | a **meal** |
| Anything else loose | a **grocery** |

Re-importing the same week updates quantities instead of duplicating rows, and
it only touches rows that came from Hungryroot — anything typed by hand is left
alone.

## Known gaps

- A free gift arrives as a grocery. Delete the row after importing.
- Quantities above 1 are untested; the cart used for development was all 1s.
- If Hungryroot changes their cart API, the bookmarklet falls back to reading
  the page itself, which yields names only (every item as a grocery, quantity
  1). Fix the kinds by hand, or type the names in directly.

## Safety

The bookmarklet is read-only: it issues a single `GET` and never modifies the
cart, submits an order, or calls any side-effecting endpoint.
