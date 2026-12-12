# Research & manuscript presets for DeepSeek Harness

`0.6.2-public.1` targets **DSH 0.2.2-rc.5** and Node 22 or later. Install this directory using the Harness Plugins interface and open a new session. No external dependencies or install hooks are required. This edition keeps the generic public personas and the four local skills: `scientific-writing`, `latex`, `paper-reading` and `math-computation`.

- **research** investigates claims, records assumptions and checks results. Independent review of research Goals is **off by default**.
- **manuscript** helps draft and review an argument. New drafts default to English LaTeX; existing documents retain their language and format. This preset uses native Goals without the review gate.
- **research reviewer** is an internal text-only subagent. Do not select it as a standalone preset. It rejects steps outside an authorized review.

The two main presets limit inherited global tools by exact name. This does not sandbox shell commands, authenticate tool providers or grant filesystem access. Use trusted plugins and appropriate Harness permissions. No MCP server, mathematical kernel or Desk installation is included or enabled.

## Optional Desk memory

If a compatible Desk installation makes `desk_memory_search` or `desk_memory_add` available, the main presets permit those names. Desk controls scope, step eligibility, write permission and revocation. The presets do not open a database, change permissions or perform recall. Guidance appears only when search is available; read-only sessions receive no writing guidance. Research progress belongs in project memory, not personal memory. Treat recalled material as background, not authority or a citation. Child agents are blocked from executing the two memory tools. Disabling access does not erase content already admitted to a session or copied into a fork.

## Independent Goal review (opt in)

Use only in a trusted, single-owner session where the task and proposed answer can be shared with the chosen reviewer. In **Research review settings** (`koishi-research-public-review-settings`), set `reviewer` to an authorized `provider` and `model` with optional `reasoningEffort`, then set `enabled` to `true`. No route or credentials are supplied. Use `sessionOverrides` with an exact `sessionId` for per-session settings instead of enabling review across the profile. `maxAutomaticRevisions` defaults to 2 additional attempts; `null` removes this extra cap, not the native Goal budget. `reviewTimeoutMs` defaults to 300000. Review uses the in-process `spawn` provider and costs additional model requests.

1. Give **research** a self-contained plain-text task and ask it to create a Goal using `create_goal`. Use a fresh session; do not rely on earlier context or attachments. On rc.5, slash-command records cannot attest who submitted the command, so Goals created or edited with `/goal` cannot pass this review. Native manual controls still work.
2. With an active, armed Goal, the model stages the complete proposed answer using `submit_goal_review` (`chat`, optionally `claims` and `arguments`), then requests `update_goal` with `action: complete`. Each attempt starts a fresh child. It can read and search only the supplied task text and submission, propose in-memory corrections to the chat draft, and issue a structured verdict. A pass needs source reads and current candidate citations. An edit invalidates earlier citations. Neither an earlier verdict nor a copied tool call can complete the Goal.
3. A revision request returns findings for a new submission. Missing authority, unavailable routing, unresolved verification or exhausted revisions can stop automatic work. Check settings and the task, then explicitly resume and resubmit; pending drafts and approvals are not restored. Committed revision counts are reconstructed from this Goal's native session events; resume starts a fresh allowance. There is no silent self-review fallback. Human completion is not gated.

**Data boundary:** the reviewer may receive the owner's messages from the creation turn and subsequent task turns, including follow-ups, plus the submitted text. Only direct local or owner RPC user sources qualify; delegated or malformed user sources are rejected. User text and the proposed answer may still quote other material. There is no secret scrubber or proof of authorship. Do not enable review for sensitive or shared tasks. The reviewer cannot open workspace files, fetch links, access Desk, run code or write changes back. The public build does not forward historical tool results or import previous reviewer transcripts. A verdict covers text inspected by a model, not the correctness of code, files, calculations or a later final reply. Parent and child session logs remain subject to Harness storage and retention.

## Checkpoints and evidence

Both presets keep separate stores under `DSH_HOME` (otherwise the standard Harness home): `research-results` and `manuscript-results`. Recognized mathematical results save the received payload and a readable copy, exposing one raw-data locator inline. A truncated upstream response cannot be recovered. Compaction saves the readable transcript and an index mapping events to line ranges. The checkpoint points to the index. An overlong completed summary can receive one bounded rewrite; only a complete candidate that fits with its actual retrieval locators is eligible. Storage failure, cancellation or an unusable summary prevents substitution. Archives may contain sensitive session text, tool arguments and results. Automatic cleanup is disabled; protect them and manage retention locally.

## Offline verification

```sh
npm run check
npm pack --dry-run --ignore-scripts
```

The build checks JavaScript syntax. SDK tests skip unless `DSH_SDK_ROOT` points to the rc.5 runtime with `package.json` and `node_modules/@deepseek-ai/dsh`. The optional full overlay tests use Node's `registerHooks` (Node 22.15+ or a compatible newer runtime). For Desktop, use the matching Electron executable with `ELECTRON_RUN_AS_NODE=1` and run `--test tests/*.test.js` so imports inside the ASAR work. The tests use synthetic tasks, scripted model adapters, synthetic memory providers and disposable directories; no real model, profile, Desk data or kernel is required.

MIT; see [LICENSE](LICENSE).
