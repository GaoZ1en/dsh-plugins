# Upstream source and license

`0.3.0-rc.6.public.1` uses the Host implementation and UI logic of `0.3.0-rc.6`, except for the scoped client CSS selector. It replaces the old Desktop-derived build input with the public distribution of [`@deepseek-ai/dsh-client-ui-workspace` 0.2.2-rc.1](https://registry.npmjs.org/@deepseek-ai%2fdsh-client-ui-workspace/0.2.2-rc.1). The pinned input is `package/lib/client.js` in the [official npm tarball](https://registry.npmjs.org/@deepseek-ai/dsh-client-ui-workspace/-/dsh-client-ui-workspace-0.2.2-rc.1.tgz); its SHA-256 is `bb31f7870381f737b2cb45db4c7911a08a4949856bc86b648a10d3e85a3e9f89`.

The public npm distribution declares MIT. Its exact `LICENSE` (Copyright (c) 2026 DeepSeek) is included in [the workspace client notice](<THIRD_PARTY_LICENSES/dsh-client-ui-workspace.MIT>) and embedded in the generated client. The notice applies to the embedded workspace client, not to DSH or Electron as a whole. No app archive, web shell assets, or Host extract are redistributed. Other DSH modules are resolved by the host, not copied into this bundle.

## Build and integration boundaries

The builder verifies the upstream client and notice hashes. It changes the module identity and the grouped-row rendering points, inlines the addon's own source, redirects the export to the addon apply function, and removes the unavailable upstream source-map reference. It also drops absolute build-directory comments and namespaces the three generated CSS modules' class names, style keys and owners. This allows both the native module and the addon to load their styles even when the native platform build uses different generated names. The rules themselves are unchanged apart from class identities. The builder verifies unique patch anchors, an unchanged client `require()` set, and reverse transforms that restore the exact npm input.

The official `ui-workspace` provider remains mounted and owns the composer dependency, navigation, shortcuts and menus. The addon mirrors native child contributions into a distinct namespace of slot aliases. It never invokes a second copy of the native apply function in production. Releasing the addon releases those aliases without taking ownership of the native provider.

The default tests use locally installed npm dependencies. Optional integration checks read an explicitly selected, hash-pinned DSH SDK locally, without copying its assets into this project. The browser suite uses an offline synthetic preview; neither suite launches a plugin in a live profile or measures model quality.
