# Terminal emulator assets

Pinned, unmodified npm distribution assets. The offline build reads these files; it does not install dependencies or fetch anything. Both packages carry MIT licenses; their notices are preserved separately. Verify downloaded tarballs against the npm version manifests' SHA-512 integrity before extracting only the paths below. Do not run package installation scripts.

| Package version | npm manifest | Tarball SHA-512 (base64) |
|---|---|---|
| `@xterm/xterm@6.0.0` | <https://registry.npmjs.org/@xterm%2fxterm/6.0.0> | `TQwDdQGtwwDt+2cgKDLn0IRaSxYu1tSUjgKarSDkUM0ZNiSRXFpjxEsvc/Zgc5kq5omJ+V0a8/kIM2WD3sMOYg==` |
| `@xterm/addon-fit@0.11.0` | <https://registry.npmjs.org/@xterm%2faddon-fit/0.11.0> | `jYcgT6xtVYhnhgxh3QgYDnnNMYTcf8ElbxxFzX0IZo+vabQqSPAjC3c1wJrKB5E19VwQei89QCiZZP86DCPF7g==` |

| Local asset | Tar member | SHA-256 |
|---|---|---|
| `xterm.js` | xterm `package/lib/xterm.js` | `14903579ff54664cd72f8e8699e6961a6272c21863ec1c3b118cdc8af5d4a972` |
| `xterm.css` | xterm `package/css/xterm.css` | `854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6` |
| `XTERM-LICENSE` | xterm `package/LICENSE` | `b569f629d00f2626a8100df2a1798210535621e42164dfd426a6fe5aac7b0ccd` |
| `addon-fit.js` | addon-fit `package/lib/addon-fit.js` | `ba3ea256ce0620a0992a197d6c9baea64823fc93d8da07a9e366ca9943c18527` |
| `ADDON-FIT-LICENSE` | addon-fit `package/LICENSE` | `e256f01188af527e4d06d21d06fbf785ae9c50d4b328bf03cbe0ba7f0aa4228f` |

Evaluate each packaged UMD in its own local CommonJS wrapper, using an isolated `module`/`exports` (no globals). CSS comes from the pinned xterm package; source maps aren't needed at runtime, and trailing source map directives can be removed when embedding.
