# Mozilla PDF.js 6.5.438

- Upstream source: [mozilla/pdf.js](https://github.com/mozilla/pdf.js), Git commit `0a4153349dc473ba950fc17941c5ca7eda43c1de`.
- Distribution: [pdfjs-dist 6.5.438](https://registry.npmjs.org/pdfjs-dist/6.5.438), [registry tarball](https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz).
- Tarball integrity (npm SHA-512 SRI): `sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`.
- Unmodified tar members: `package/build/pdf.min.mjs`, `package/build/pdf.worker.min.mjs`, `package/LICENSE` (Apache-2.0), and `package/wasm/{jbig2_nowasm_fallback.js,LICENSE_JBIG2,LICENSE_PDFJS_JBIG2}`.
- The reader uses local pinned JS, a real same-origin module Worker, in-memory PDF bytes, the canvas renderer, and the text-layer API. The Worker lazily imports the bundled JavaScript JBIG2 decoder; no WASM or general binary resource fetch is enabled. The reader does not use the upstream Viewer, annotation actions, scripting engine, or remote resources. Engine font/image fallback may differ for documents that need other optional decoders, CMaps or fonts. Browser policy that refuses the Worker causes a reader error rather than evaluating a fake worker.

SHA-256:

```
0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594  LICENSE
3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440  pdf.min.mjs
1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa  pdf.worker.min.mjs
70150223396487e1ccfef7eac61fc780074ad7fcc9e843b702a8a3bc23107494  jbig2_nowasm_fallback.js
9e66b7f1b934a28b37f3bc4dac97915de1674271e79a0a88182a18ed9731b4d1  LICENSE_JBIG2
aad3cce09842e00e9e11ad5e8fef8cc02fbc3a3768fe2f007443b9cee37aaee5  LICENSE_PDFJS_JBIG2
```
