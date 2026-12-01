# Pinned offline pinyin build input

- Package: `pinyin-pro@3.29.5`, published npm browser/UMD bundle, not a runtime package dependency.
- Upstream repository: https://github.com/zh-lx/pinyin-pro (package metadata: `packages/pinyin-pro`).
- Original source archive: https://registry.npmjs.org/pinyin-pro/-/pinyin-pro-3.29.5.tgz
- Retrieval: `npm pack pinyin-pro@3.29.5 --ignore-scripts`; no install, lifecycle script, profile changes or runtime network fetch.
- npm archive integrity: `sha512-Fk5YoRmtdHqJWqAuzYVG/NzvzeCbaG+ZEwbY6Nbps3QAIrvQQEtcm49frcyCM8i2b5najnzPDtYqrHRYTTiuwQ==`.
- Archive SHA-256: `00e9d2961bb0ba2d247ba5090c242ecbf3793473c9f66f0c69af7248dd4616b4` (322578 bytes).
- Vendored `index.js` is byte-identical to `package/dist/index.js`: SHA-256 `a488173470768ace074c3c4fffbb880e83523b3aa9598a8147c930e7f2d5c7dc`, 325698 bytes.
- `LICENSE` is byte-identical to `package/LICENSE`: MIT, Copyright (c) 2022-present zh-lx.
- `package.json` is unmodified upstream provenance metadata, not a project dependency/install instruction. Its development scripts are never run. Archive members were validated against absolute paths, `..`, links and non-file selection before extracting only these three files.

## Static integration contract

`src/pinyin.mjs` imports this bundle for ordinary Node ESM tests. The bundle is UMD/CommonJS and does not import/require other packages. For the dynamic Client artifact, put this before the pinyin helpers inside the existing private tabs factory:

```js
const pinyinVendor = (() => {
  const exports = {};
  const module = { exports };
  // Include the exact published index.js source here.
  return module.exports;
})()
```

Then inline `src/pinyin.mjs` without its static import and `export` prefixes, followed by `src/quick-open.mjs` without its static import and `export` prefixes. This selects the local exports branch, not AMD or browser globals. No runtime package `require` is added; the final Client's sole external requirement remains React. No eval/Function code generation, remote dictionary, CDN, worker or network is used. Preserve the full MIT notice in the distributed artifact (for example a preceding block comment) and/or ship the license with the plugin.

## Search and coverage boundaries

Only supplied Session title and visible workspace label metadata is transliterated, request-locally. Existing raw title/workspace/path/id matching remains unchanged and always ranks above any newly admitted phonetic-only match. Paths and IDs are not transliterated. No Session messages/history are accessed or retained; the search does not send metadata anywhere.

The published dictionary supplies one context-selected reading per Han character, including common polyphonic words such as 重庆/银行/音乐. Matching allows a character's original spelling, selected full pinyin or first letter, without enumerating alternate polyphonic readings or combinations. Unknown names, uncommon phrases, technical terminology and context segmentation can be wrong; alternate readings are not guaranteed. `v` denotes ü in generated ASCII pinyin. Input normalization and case folding follow the existing search. Whitespace-separated query terms retain the existing unordered AND semantics; whitespace is also omitted from phonetic index sequences for mixed ASCII/Han labels.

This is a general offline dictionary, not universal Unicode Han coverage. In the pinned library, tested supplementary characters `𠮷`, `𠀀`, `𰻞` have no supplied pronunciation and remain literal, as do emoji and other unknown characters. Exact Unicode search continues to work; no pronunciation is invented. The tested rare BMP character `龘` is covered. Tests exercise the real pinned bundle and real picker model/controller without React or DOM mocks.

`tiny-pinyin@1.3.2` was evaluated but not retained: its published README explicitly says it does not support polyphones and relies on `Intl.Collator` Chinese ICU support, making the larger context-aware self-contained bundle the better fit here.
