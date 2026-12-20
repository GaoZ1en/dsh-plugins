# Third-party notices

The DOM-to-Markdown approach and portions of the conversion design are adapted from [Asianfleet/dsh-message-copy-enhance](https://github.com/Asianfleet/dsh-message-copy-enhance), reference release [v0.2.1](https://github.com/Asianfleet/dsh-message-copy-enhance/tree/9d8595501224621db5942fadddcbdb0efceba686) ([npm 0.2.1](https://www.npmjs.com/package/dsh-message-copy-enhance/v/0.2.1)). The published package and the tagged repository contain identical `LICENSE`, `src/client/index.ts`, and `src/client/toMarkdown.ts` files. This implementation uses original DOM ancestry instead of clone-only conversion and independently implements selection guards, code offsets, and fail-open event handling.

Copyright (c) 2026 Asianfleet. The upstream material remains under the MIT license; the complete permission and warranty notice is retained in the “Prior MIT notice” section of [LICENSE](LICENSE). No upstream package or runtime dependency is loaded in the browser.

JSDOM and KaTeX are development-only test dependencies and are not included in the distributed Client bundle.
