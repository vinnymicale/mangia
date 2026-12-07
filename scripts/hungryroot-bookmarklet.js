/*
 * Hungryroot cart exporter — paste this into a bookmark's URL as a
 * `javascript:` bookmarklet, then click it while signed in on hungryroot.com.
 *
 * What it does, in four steps:
 *   1. GET https://api.hungryroot.com/api/v2/customers/self/cart/ with
 *      `credentials: 'include'` — cookies only, no custom headers.
 *   2. If that fails, fall back to scraping the cart DOM by `data-testid`
 *      prefix.
 *   3. Classify each line: a bundle with a `pairing` is a `recipe`; a loose
 *      product with `is_meal` is a `meal`; anything else loose is a `grocery`.
 *   4. Copy `{ version, route, exportedAt, items }` to the clipboard with
 *      `navigator.clipboard.writeText` (hungryroot.com is https, so this
 *      works here — Mangia's own paste box never touches the clipboard).
 *
 * Two prohibitions, deliberate:
 *   - Read-only. GET only. Never modify the cart, never submit an order.
 *   - Never call /api/record_order_view_date/ — it has side effects.
 *
 * One accepted gap:
 *   - A free gift line shows up as a grocery; delete the row after importing.
 *
 * Do not hand-collapse this file into a bookmarklet: run
 * `npm run bookmarklet` and copy the line it prints. Collapsing by hand is
 * what breaks it — any `//` comment swallows the rest of the single line.
 */
;(function () {
  var VERSION = 2

  function classify(cart) {
    var items = []
    var products = {}
    ;(cart.products || []).forEach(function (p) {
      products[p.id] = p
    })

    ;(cart.bundles || []).forEach(function (b) {
      /* A paired bundle is a recipe, and its name lives on the pairing: the
         bundle itself carries no name. Loose products hang off order_details
         INSIDE each bundle, never at the top level of the cart. */
      if (b.pairing) {
        var item = { name: b.pairing.name, quantity: 1, kind: 'recipe' }
        var s = b.pairing.servings
        if (typeof s === 'number' && s > 0 && s % 1 === 0) item.servings = s
        items.push(item)
        return
      }
      ;(b.order_details || []).forEach(function (d) {
        /* The live API calls it product; product_id is the old name. */
        var p = products[d.product != null ? d.product : d.product_id]
        if (!p) return
        items.push({
          name: p.name,
          quantity: d.quantity || 1,
          kind: p.is_meal ? 'meal' : 'grocery',
        })
      })
    })

    return items
  }

  /* The DOM fallback: testid prefixes only. Every CSS class on this page is a
     hashed CSS-module name and would break on their next deploy. */
  function scrape() {
    var nodes = document.querySelectorAll('[data-testid^="cart-item"]')
    var items = []
    Array.prototype.forEach.call(nodes, function (node) {
      var name = (node.textContent || '').trim().split('\n')[0].trim()
      if (!name) return
      items.push({ name: name, quantity: 1, kind: 'grocery' })
    })
    return items
  }

  function finish(route, items) {
    var payload = {
      version: VERSION,
      route: route,
      exportedAt: new Date().toISOString(),
      items: items,
    }
    var text = JSON.stringify(payload, null, 2)
    navigator.clipboard.writeText(text).then(
      function () {
        alert('Copied ' + items.length + ' items. Paste them into Mangia.')
      },
      function () {
        /* No clipboard permission: show it so it can still be copied by hand. */
        window.prompt('Copy this, then paste it into Mangia:', text)
      },
    )
  }

  fetch('https://api.hungryroot.com/api/v2/customers/self/cart/', {
    credentials: 'include',
  })
    .then(function (r) {
      if (!r.ok) throw new Error('cart request failed: ' + r.status)
      return r.json()
    })
    .then(function (cart) {
      finish('api', classify(cart))
    })
    .catch(function (err) {
      var items = scrape()
      if (items.length === 0) {
        alert(
          'Could not read the cart (' +
            (err && err.message ? err.message : 'unknown error') +
            '). Open your cart page on hungryroot.com and try again.',
        )
        return
      }
      finish('dom', items)
    })
})()
