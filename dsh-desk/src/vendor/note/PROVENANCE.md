# DSH Desk note editor assets

`editor.cjs` is a self-contained browser-targeted CommonJS build of CodeMirror 6, Lezer and KaTeX, with the KaTeX stylesheet and WOFF2 fonts embedded. Runtime requires no CDN, font endpoint, Node module, eval, or install script. KaTeX renders with trust disabled. Licenses are reproduced in `LICENSES.txt`. KaTeX code is MIT; the unmodified KaTeX WOFF2 fonts have a separate SIL Open Font License 1.1 notice. The copyright and reserved names are from the OpenType license records of the corresponding fonts in the pinned KaTeX release.

SHA-256: `c000dda18f599ef4803a03d0e7d67acee6fa0b61dee865fa669d081e86ac9a95`.

| Package | Version | License |
|---|---|---|
| @codemirror/autocomplete | 6.18.7 | MIT |
| @codemirror/commands | 6.8.1 | MIT |
| @codemirror/lang-css | 6.3.1 | MIT |
| @codemirror/lang-html | 6.4.12 | MIT |
| @codemirror/lang-javascript | 6.2.5 | MIT |
| @codemirror/lang-markdown | 6.5.0 | MIT |
| @codemirror/language | 6.11.3 | MIT |
| @codemirror/state | 6.5.2 | MIT |
| @codemirror/view | 6.38.6 | MIT |
| @lezer/common | 1.5.5 | MIT |
| @lezer/css | 1.3.9 | MIT |
| @lezer/highlight | 1.2.5 | MIT |
| @lezer/html | 1.3.13 | MIT |
| @lezer/javascript | 1.5.6 | MIT |
| @lezer/lr | 1.4.12 | MIT |
| @lezer/markdown | 1.4.3 | MIT |
| @marijn/find-cluster-break | 1.0.4 | MIT |
| crelt | 1.0.7 | MIT |
| katex | 0.19.1 | MIT (code); SIL OFL 1.1 (fonts) |
| style-mod | 4.1.5 | MIT |
| w3c-keyname | 2.2.8 | MIT |

To rebuild on arm64 macOS, copy `editor-build-package.json` and `editor-build-lock.json` to a separate directory as `package.json` and `package-lock.json`. In that directory run `npm ci --ignore-scripts --no-audit --no-fund`. From the checkout, run `node src/vendor/note/build-editor.mjs /absolute/path/to/isolated/npm/workspace`. This is a maintenance procedure, not part of plugin startup/build.
