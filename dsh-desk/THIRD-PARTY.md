# Third-party notices

New original contributions are under [MITNC-1.0](LICENSE). Previous MIT material and the components below retain their own terms, including when bundled into the generated Client.

| Component | License and provenance |
| --- | --- |
| HYG v4.1 by David Nash / Astronexus | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); [source, attribution and changes](src/appearance/HYG-NOTICE.txt). The [adapted catalog](src/appearance/hyg.mjs) can be regenerated from the upstream CSV with `python3 scripts/pack-sky.py /path/to/hygdata_v41.csv`. |
| [dsh-dots](https://github.com/Tests4gptplay/dsh-dots), on which Desk’s web integration is based | MIT; the Tests4gptplay contributors’ copyright is preserved in [LICENSE](<LICENSE>). |
| [dsh-tab](https://github.com/imchangchang/dsh-tab), from which search, ordering, and shortcut helpers were adapted | MIT; see [tabs LICENSE](<modules/tabs/LICENSE>). |
| pinyin-pro 3.29.5 | MIT; [license](<modules/tabs/src/vendor/pinyin-pro-3.29.5/LICENSE>) and [provenance](<modules/tabs/src/vendor/pinyin-pro-3.29.5/PROVENANCE.md>). |
| xterm.js 6.0.0 and xterm addon-fit 0.11.0 | MIT; [xterm license](<src/vendor/terminal/XTERM-LICENSE>), [addon-fit license](<src/vendor/terminal/ADDON-FIT-LICENSE>) and [provenance](<src/vendor/terminal/PROVENANCE.md>). |
| PDF.js 6.5.438 | Apache-2.0; [license](<src/vendor/pdf/LICENSE>) and [provenance](<src/vendor/pdf/PROVENANCE.md>). The pinned JS, worker and JS fallback decoder are from `pdfjs-dist`, not copied from DSH, Electron or Chromium. The decoder also includes code with its own [JBIG2 notices](<src/vendor/pdf/LICENSE_JBIG2>) and [Mozilla notice](<src/vendor/pdf/LICENSE_PDFJS_JBIG2>). |
| CodeMirror, Lezer, KaTeX, and supporting libraries | MIT; [notices](<src/vendor/note/LICENSES.txt>) and [pinned build inputs and provenance](<src/vendor/note/PROVENANCE.md>). The unmodified WOFF2 fonts embedded in the editor’s CSS under their reserved names use the [SIL Open Font License 1.1](<src/vendor/note/KATEX-FONT-LICENSE.txt>). |
| [Obsidian LaTeX Suite 1.14.5](https://github.com/artisticat1/obsidian-latex-suite/tree/1.14.5) and additional references for the TeX glyph data inventory | MIT [LaTeX Suite license](<src/vendor/note/LATEX-SUITE-LICENSE.md>); see the [mapping source](<src/den-note-conceal-symbols.mjs>) for attributions, VimTeX’s MIT notice, and upstream references. The [MathJax license](<src/vendor/note/MATHJAX-LICENSE.txt>) is reproduced for the referenced mapping inventory. No MathJax runtime is included. |

The [Den Browser](https://den.nekonata.dev/) is design inspiration; this bundle does not ship its code or assets. No Desktop application, preload, app patch, Chromium PDF extension, or native executable is included. The package uses DSH as its runtime, not as a source of vendored code.
