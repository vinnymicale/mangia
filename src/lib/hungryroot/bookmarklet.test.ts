import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import cart from './__fixtures__/cart-real.json'

/**
 * Lives here, not beside the build script: vitest only collects from `src`,
 * and the thing under test is the Hungryroot export path.
 *
 * The bookmarklet is shipped as a URL, not as a module, so nothing else in the
 * suite ever runs the artifact people actually paste into a bookmark. These
 * tests build it and execute it.
 *
 * The bug that prompted them: the build escaped `%` by hand and then called
 * encodeURI, which escaped that escape. A minified `i % 1 === 0` arrived in
 * the browser as `i % 251 === 0`, which still parses, still runs, and is
 * quietly always false -- so recipe servings were silently dropped.
 */
function build(): string {
  const line = execFileSync('node', ['scripts/build-bookmarklet.mjs'], { encoding: 'utf8' }).trim()
  expect(line.startsWith('javascript:')).toBe(true)
  return decodeURIComponent(line.slice('javascript:'.length))
}

/** Runs the built bookmarklet against a cart and returns what it copied. */
function run(code: string, response: unknown) {
  let captured: string | null = null
  const sandbox = {
    navigator: { clipboard: { writeText: (t: string) => { captured = t; return Promise.resolve() } } },
    window: { prompt: (_m: string, t: string) => { captured = t; return t } },
    alert: () => {},
    document: { querySelectorAll: () => [] },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(response) }),
  }
  const fn = new Function(
    'navigator', 'window', 'alert', 'document', 'fetch',
    code,
  )
  fn(sandbox.navigator, sandbox.window, sandbox.alert, sandbox.document, sandbox.fetch)
  return () => (captured === null ? null : JSON.parse(captured))
}

describe('the built bookmarklet', () => {
  it('survives its own URL encoding', () => {
    const code = build()
    // The operator the encoding bug corrupted, in the form esbuild emits.
    expect(code).toContain('i%1===0')
    expect(code).not.toContain('%251')
  })

  it('carries one line and no raw control characters', () => {
    const line = execFileSync('node', ['scripts/build-bookmarklet.mjs'], { encoding: 'utf8' }).trim()
    expect(line).not.toMatch(/[\u0000-\u001f\u007f]/)
    expect(line.split('\n')).toHaveLength(1)
  })

  it('exports every recipe with the servings from the cart', async () => {
    const read = run(build(), cart)
    await new Promise((r) => setTimeout(r, 50))
    const payload = read()
    expect(payload).not.toBeNull()
    expect(payload.version).toBe(2)

    const recipes = payload.items.filter((i: { kind: string }) => i.kind === 'recipe')
    expect(recipes).toHaveLength(7)
    expect(recipes.every((r: { servings: number }) => r.servings === 2)).toBe(true)
  })

  it('exports the pre-made meals, which product_id used to drop', async () => {
    const read = run(build(), cart)
    await new Promise((r) => setTimeout(r, 50))
    const payload = read()
    expect(payload.items.filter((i: { kind: string }) => i.kind === 'meal')).toHaveLength(3)
  })
})
