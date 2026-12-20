# Upstream source and license

`0.3.0-rc.11.public.1` targets DSH 0.3.0-rc.1, including session read-state actions and the RC.1 SessionData API. The public build uses [`@deepseek-ai/dsh-client-ui-workspace` 0.3.0-rc.1](https://registry.npmjs.org/@deepseek-ai%2fdsh-client-ui-workspace/0.3.0-rc.1). The pinned input is `package/lib/client.js` in the [official npm tarball](https://registry.npmjs.org/@deepseek-ai/dsh-client-ui-workspace/-/dsh-client-ui-workspace-0.3.0-rc.1.tgz); its SHA-256 is `72586b2d0f3f15abe8565846eea854ba69efc78662b6bbc2f05e1b385b3340ce`.

The public npm distribution declares MIT. Its exact `LICENSE` (Copyright (c) 2026 DeepSeek) is included in [the workspace client notice](<THIRD_PARTY_LICENSES/dsh-client-ui-workspace.MIT>) and embedded in the generated client. The notice applies to the embedded workspace client, not to DSH or Electron as a whole. No app archive, web shell assets, or Host extract are redistributed. Other DSH modules are resolved by the host, not copied into this bundle.

## Build and integration boundaries

The builder verifies the upstream client and notice hashes. It changes the module identity and the grouped-row rendering points, inlines the addon's own source, redirects the export to the addon apply function, and removes the unavailable upstream source-map reference. It namespaces three CSS modules in both the renderer and RC.1 stylesheet metadata. Their keys remain relative to the module, and their rules are unchanged apart from class identities. Tests check the native and addon styles independently. The builder verifies unique patch anchors, an unchanged client `require()` set, and reverse transforms that restore the exact npm input.

The official `ui-workspace` provider remains mounted and owns the composer dependency, navigation, shortcuts and menus. The addon mirrors native child contributions into a distinct namespace of slot aliases. It never invokes a second copy of the native apply function in production. Releasing the addon releases those aliases without taking ownership of the native provider.

The default tests use locally installed npm dependencies. Optional integration checks read an explicitly selected, hash-pinned DSH SDK locally, without copying its assets into this project. The browser suite uses an offline synthetic preview; neither suite launches a plugin in a live profile or measures model quality.
