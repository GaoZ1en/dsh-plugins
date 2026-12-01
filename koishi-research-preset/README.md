# Research & Manuscript presets for DeepSeek Harness

Two presets for mathematical research and scientific writing. The public source snapshot `0.4.9-public.1` is based on `0.4.9`: it retains the engines and preset IDs, but replaces personal prompts and removes a separately supplied writing resource. The included `scientific-writing` skill is a new generic replacement, not a copy of that material.

- **research** helps investigate claims, track conventions, and verify results with available symbolic or numerical tools.
- **manuscript** helps develop a technical argument and check a draft; English LaTeX is the default for a new draft, not a requirement for existing documents or ordinary discussion.
- Both use a local skill catalog, exact-name restrictions on inherited global tools, and separate evidence and compaction stores. The optional Mathematica, Sage and xAct MCP tools are not installed or enabled by this bundle. The tool boundary restricts inherited registrations; it is not a filesystem or shell sandbox.
- Recognized math results can save the received payload and a readable view without changing the canonical result. Compaction checkpoints carry references to archived context; an unavailable store, cancellation, or an unusable summary prevents substitution. Treat the saved text as potentially sensitive. Stores are rooted at the Harness home and have no automatic cleanup configured.

## Use and verify

The manifest declares DSH `0.2.2-rc.1`, `0.2.2-rc.3` or `0.2.2-rc.5` and Node 22 or later. Install this source directory with the Harness Plugins interface, then open a new session and select **research** or **manuscript**. The package declares no application dependencies or install hooks; supported Harness versions provide its Host libraries.

```sh
npm run check
npm pack --dry-run --ignore-scripts
```

The build syntax-checks the JavaScript; no compilation or generated assets are needed. For the optional offline Host SDK suite, set `DSH_SDK_ROOT` to a compatible runtime directory containing `package.json` and `node_modules/@deepseek-ai`. For a packaged Desktop runtime, run the tests with the application's Electron executable and `ELECTRON_RUN_AS_NODE=1` so Node can resolve modules inside the ASAR. The suite uses no live profile, model, or external kernel.

MIT; see [LICENSE](LICENSE).
