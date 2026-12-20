# Verification record

`@koishi/dsh-markdown-copy` 0.1.2-rc.1.public.1 targets DSH `0.3.0-rc.1` only.

## Release checks

- Node 26.13.1 with JSDOM 26.1.0 and KaTeX 0.16.22: build and syntax checks passed; 89 local tests passed, 3 optional SDK tests skipped. With the RC.1 SDK all 92 passed. The generated client matched the corresponding production build byte for byte.
- The optional tests read the Chat and Primitives clients and exercise the fingerprint-checked native KaTeX copy handler in JSDOM. They verify that selection copying supplies Markdown, then yields to native HTML copying when disposed. No DSH client binaries or SDK sources are bundled.
- The archive verifier checks 11 files including the standalone client, locales, icon, notices and license. The bundle has no runtime npm dependencies.

To run the optional checks, set `DSH_SDK_ROOT` to a trusted external project containing `node_modules/@deepseek-ai/` with `dsh-client-ui-chat` and `dsh-client-ui-primitives` at `0.3.0-rc.1`, and `cordis` at `4.2.0`. An explicitly supplied incompatible SDK fails the checks.

```sh
DSH_SDK_ROOT=/path/to/sdk-project npm test --ignore-scripts
```

## Manual checks not run for this release

1. Select prose and math in one settled assistant reply. Paste and check each TeX source appears once; partially selecting a formula should still copy the complete formula without moving the selection.
2. Select code across blank lines and trailing spaces: copy should be verbatim. Select prose plus code: paste should contain a fenced block without toolbar text.
3. Check native reply-copy and code-copy buttons, and verify that streaming, reasoning, tool, and editor selections retain their native behavior.
4. Disable and re-enable the plugin through Plugin Manager; check copying no longer intercepts while disabled and activates without duplication. Check English and Chinese labels and the rendered icon.

This source-only verification did not reinstall the bundle or modify a DSH profile. Live GUI behavior, OS clipboard behavior, and rendered metadata remain unverified.
