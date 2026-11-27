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
 * Three things encodeURI leaves alone that a bookmark URL cannot carry:
 *   - `%`, which would read as the start of an escape. It goes first, or it
 *     would mangle the escapes the later steps add.
 *   - `#`, which starts a fragment and would truncate the program.
 *   - Raw control characters. esbuild prints `'\n'` as a literal newline
 *     inside the string it belongs to — legal JavaScript, but it ends the
 *     line, and a bookmarklet is one line by definition.
 */
const encoded = encodeURI(
  minified
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/[\u0000-\u001f\u007f]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()),
)

process.stdout.write('javascript:' + encoded + '\n')
