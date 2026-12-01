# Mozilla PDF.js 6.5.438

- Upstream source: [mozilla/pdf.js](https://github.com/mozilla/pdf.js), Git commit `0a4153349dc473ba950fc17941c5ca7eda43c1de`.
- Distribution: [pdfjs-dist 6.5.438](https://registry.npmjs.org/pdfjs-dist/6.5.438), [registry tarball](https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz).
- Tarball integrity (npm SHA-512 SRI): `sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`.
- Unmodified tar members: `package/build/pdf.min.mjs`, `package/build/pdf.worker.min.mjs`, and `package/LICENSE` (Apache-2.0).
- The reader uses only local pinned JS, a real same-origin module Worker, in-memory PDF bytes, the canvas renderer, and the text-layer API. It does not use the upstream Viewer, annotation actions, scripting engine, remote resources, or optional WASM. Engine font/image fallback may differ for documents that need optional CMaps, fonts or WASM. Browser policy that refuses the Worker causes a reader error rather than evaluating a fallback.

SHA-256:

```
0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594  LICENSE
3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440  pdf.min.mjs
1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa  pdf.worker.min.mjs
```
