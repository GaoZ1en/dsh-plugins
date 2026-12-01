# Verification record

`@koishi/dsh-markdown-copy` 0.1.1. The manifest declares DSH `0.2.2-rc.1`, `0.2.2-rc.3`, and `0.2.2-rc.5`; this release check inspected the `0.2.2-rc.5` Desktop installation only.

## Release checks

- A clean build under Node 24 reproduced the installed 0.1.1 Client byte for byte. The Host entry, bundle patch, locale resources, icon, and manifest values also match the installed package.
- With frozen development dependencies (install scripts disabled), `pnpm run check` passed the build and syntax check and ran 80 passing tests, with only the optional DSH frontend test skipped. The run against the installed `0.2.2-rc.5` frontend passed all 81 tests. That frontend check reads only the local built asset and validates the semantic DOM markers; no DSH frontend code is redistributed.
- The installed Client artifact passed the JSDOM smoke test: module registration, KaTeX source recovery, matching `text/plain` and `text/markdown` payloads, and listener disposal. This test neither activates the installed plugin nor reads the system clipboard.
- `npm pack --dry-run --ignore-scripts` and the local archive check covered the same 11 package files. The archive contains the self-contained Client (16,618 bytes), the original SVG (438 bytes), the Host entry, patch, English and Chinese metadata, manifest, documentation, and MIT notices. No runtime npm dependencies, development dependencies, or local test artifacts are included.

To run the optional static frontend check, set `DSH_SDK_ROOT` to the local `@deepseek-ai/dsh` package directory in an installation where `@deepseek-ai/dsh-web-frontend` is its sibling. For a Desktop app that exposes the runtime variables and stores packages inside ASAR, use its ASAR-aware executable:

```sh
ELECTRON_RUN_AS_NODE=1 DSH_SDK_ROOT="$DSH_INSTALL_DIR" "$DSH_NODE_EXECUTABLE" --test test/*.test.mjs
```

## Manual checks not run for this release

1. Select prose and math in one settled assistant reply. Paste and check each TeX source appears once; partially selecting a formula should still copy the complete formula without moving the selection.
2. Select code across blank lines and trailing spaces: copy should be verbatim. Select prose plus code: paste should contain a fenced block without toolbar text.
3. Check native reply-copy and code-copy buttons, and verify that streaming, reasoning, tool, and editor selections retain their native behavior.
4. Disable and re-enable the plugin through Plugin Manager; check copying no longer intercepts while disabled and activates without duplication. Check English and Chinese labels and the rendered icon.

This source-only verification did not reinstall the bundle or modify a DSH profile. Live GUI behavior, OS clipboard behavior, and rendered metadata remain unverified.
