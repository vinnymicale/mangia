/*
 * Prints the bookmarklet as a single `javascript:` line, ready to paste into a
 * bookmark's URL field.
 *
 * This exists because collapsing the source by hand is the step that breaks.
 * Two ways it breaks, both silent: a `//` comment comments out the rest of the
 * single line, i.e. the whole program; and the source leans on automatic
 * semicolon insertion, so turning a newline into a space merges two statements
 * into one syntax error. Neither is safe to do with search-and-replace — it
 * takes a real parser, so this shells out to esbuild, which is already here.
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import url from 'node:url'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const SOURCE = path.join(here, 'hungryroot-bookmarklet.js')

const minified = execFileSync(
  path.join(here, '..', 'node_modules', '.bin', 'esbuild'),
  [SOURCE, '--minify', '--target=es2017', '--platform=browser'],
  { encoding: 'utf8' },
).trim()

/*
 * encodeURI, not encodeURIComponent: the latter escapes the parentheses and
 * quotes that make up most of the program, for no gain inside a bookmark URL.
 *
 * encodeURI already escapes `%` and the control characters; what it leaves
 * behind is `#`, which starts a fragment and would truncate the program.
 *
 * The order matters, and it is the opposite of what it looks like. Escaping
 * `%` by hand *before* encodeURI is wrong: encodeURI escapes the `%` of that
 * very escape, so a minified `i%1===0` becomes `i%25251===0`, which decodes
 * to `i%251===0` -- a modulo by 251 that is silently false. (That shipped
 * once: it is what stopped the bookmarklet reading recipe servings.) So
 * encodeURI runs first and owns every escape it makes, and only `#` is
 * handled afterwards.
 */
const encoded = encodeURI(minified).replace(/#/g, '%23')

/*
 * A bookmarklet is one line by definition, and esbuild prints `'\n'` as a
 * literal newline inside the string it belongs to -- legal JavaScript that
 * would end the line. encodeURI escapes those, so by here there must be none
 * left; if one survives, the bookmark would be silently truncated at paste.
 */
if (/[\u0000-\u001f\u007f]/.test(encoded)) {
  throw new Error('bookmarklet still holds a raw control character after encoding')
}

/*
 * The round trip has to give back exactly what esbuild produced. Cheap to
 * check, and the failure it catches is invisible otherwise: a corrupted
 * operator still parses and still runs, it just quietly computes the wrong
 * thing.
 */
if (decodeURIComponent(encoded) !== minified) {
  throw new Error('bookmarklet does not survive its own encoding')
}

process.stdout.write('javascript:' + encoded + '\n')
