# Implementation contract — 0.3.0-rc.9.public.1

The supported DSH versions are listed in the package manifest. The client build baseline is the public npm release of `@deepseek-ai/dsh-client-ui-workspace` 0.2.2-rc.1. Tests use ESM JavaScript, node:test, Cordis 4.1.0 and React 18.3.1. Installation/profile changes are separate from local development.

## Domain and persistence

[Domain reducers](<src/domain.js>) retain schemaVersion 1: workspaceId, revision, groups, assignments, processed, settings, history. Maximum three group levels; workspace/session excluded. Names are normalized for sibling uniqueness. Context supplies expectedRevision, authoritative sessionIds, now and optional idFactory. Reducers validate and return new documents.

Manual assignment/reorder locks the session, including explicit ungrouping. Group locks protect name/location, not membership. Existing manual operations remain createGroup, renameGroup, moveGroup, dissolveGroup, assign, lock/unlockSessions, lock/unlockGroup, settings and undo. The Host workspace settings route now accepts **enabled only**; shared parameters use global settings.

AI only adds groups and assigns unlocked sessions. Model output permits at most one new group per call; the stored domain remains backward-compatible with earlier valid documents. Existing groups cannot be renamed, moved, merged or deleted by classification. Metadata lock does not prevent adding members or children. Low confidence keeps the assignment unchanged.

[GroupStore](<src/store.js>) performs version CAS and synchronous membership/source/config guards inside table.update. Production provides synchronous authoritative membership. Confirmed batch application replays validated server-held suggestions and commits once, increments workspace revision once, and records one whole-batch undo point. Undo requires no later incompatible mutation and compatible settings/manual state. Current state ≤3 MiB, history ≤50 operations/4 MiB, document ≤8 MiB, member/assignment maps ≤10,000.

Original grouping domain: `koishi_smart_session_groups`, v1, workspaces and metadata tables. [Global settings](<src/global-settings.js>) use a separate v1 domain, `koishi_smart_session_groups_settings`, configuration table. Legacy rows remain unchanged during migration/global saves. Unique configured legacy settings are preserved; distinct routes or parameters require explicit choice. Group caps cannot be lowered below existing stored group counts. Global and workspace writes share a durability lock.

## Desk privacy

[Host authorization](<src/privacy.js>) dynamically resolves `ctx.get('koishiDeskPrivacy')?.grouping(sessionId, header)`. Only a synchronous valid `{epoch:string,since:number}` is readable; absent, malformed, asynchronous and thrown results deny AI use. Headers come from the Host registry/query, never the browser. The epoch is held only by in-memory guards, not in documents, usage, RPC responses or model input. Every source must stay in its original epoch and keep the same inclusive `since` floor. This plugin does not query memory entries.

The Host pairs the current `readSurface` cut with a replay-validated `readSession` log. Both queues are reconstructed from `agent/inbox/spliced` positions. Only fresh non-inherited owner user IDs enqueued in-window, claimed rather than cancelled, then committed with matching source and content as visible originals are evidence. Delegated principals are excluded. Pending owner edits and immediate next-turn → next-step transfers may retain identity only when the predecessor was itself eligible. Context/tool messages, replacements, private inputs admitted late and replies following mixed inputs are excluded. At least one eligible user text is required before quota reservation or prediction. Automatic work captures a grant at turn end; requeues retain it, not a refreshed one.

Manual previews bind a one-use UUID to workspace, revision, grouped scope, configuration and candidate grants on the Host (15 minutes, at most 32 previews). The selected subset is checked again when queued. Failed starts discard the local selection and one-use reference. Retry refetches the current scope only, never automatically resubmits. Prepare and stream boundaries revalidate the entire draft because the virtual tree includes earlier proposals. A changed grant invalidates partial and completed suggestions, including after cancellation. Both automatic and staged writes recheck inside the synchronous storage updater. A later switch cannot undo already-dispatched calls, reserved quota or committed changes. Manual grouping uses no grant.

## RPC

Owner-only exact POST routes use the existing connection RPC envelope:

```js
connection.rpc.call('/api', 'koishi.smartGroups.' + operation, payload, signal)
// result: {ok:true,value} or {ok:false,error:{code,message}}
```

Eleven operations:

- `snapshot {workspaceId}` → `{document,sessionIds,status,configRevision}`. Document settings combine shared configuration and workspace enabled.
- `mutate {workspaceId,expectedRevision,operation,configRevision?}` → `{document,configRevision}`. Config revision is required for enabling automatic classification; ordinary manual mutations/disabling do not require it.
- `models {}` → `{providers:[{id,name,models:[{id,name}],error?}]}`.
- `globalSettings {}` → `{revision,settings,migration}`.
- `updateGlobalSettings {expectedRevision,settings,confirmed:true}` → the same global view. Settings is the full shared object, excluding enabled.
- `preview {workspaceId,includeGrouped?:boolean}` → `{previewId,sessionIds,count,limit,notice,configRevision,privacySkipped}`. Ungrouped first, privacy checks before ≤200 candidate surface reads, ≤50 returned IDs.
- `classify {workspaceId,previewId,sessionIds,confirmed:true,maxCalls,includeGrouped?:boolean,configRevision}` → `{queued,batchId}`. This generates suggestions only. Count ≤maxCalls≤50; grouped scope must be explicit.
- `applyBatch {workspaceId,batchId,expectedRevision,confirmed:true}` → `{document,batch}`. Applies all ready successes atomically, accepting no client result/subset payload.
- `discardBatch {workspaceId,batchId}` → `{discarded:true,batch}`.
- `cancel {workspaceId}` → `{cancelled}`.
- `status {workspaceId}` → queue summary, usage and batch.

Shared fields: provider, model, dailyLimit, cooldownMs, maxContextChars, confidenceThreshold, maxGroups. Migration is `{state:'ready'|'choice-required',choices:[{workspaceId,title?,settings}]}`; choices are empty when ready. The UI displays cooldown in minutes while the API stores milliseconds.

Status retains queued/running/items/usage and adds batch: id, state, baseRevision, configRevision, canApply, createdAt, expiresAt, reason?, items. Each item includes sessionId, status, reason?, fromGroupId/toGroupId, string fromPath/toPath, confidence?, newGroups?. Dialogue and model reason text are not exposed in the status projection.

Batch states: preparing, running, ready, cancelled, applying, applied, stale, expired, discarded. One retained batch/workspace, max32 globally, TTL15 minutes; ephemeral, no restart replay. Cancelling keeps completed ready suggestions. Source/config/version changes stale the draft. Apply rechecks all ready sources; one invalid source rejects the whole commit. No duplicate apply or implicit rebase. A transaction already accepted at its synchronous updater boundary cannot be rolled back by a later cancel.

Configuration is bound to consent and work using durable revision plus an ephemeral epoch. Preview/snapshot revisions are coherent across awaits. A model change after consent is rejected before dispatch. Global updates invalidate pending/in-flight work and drafts, including failed persistence attempts; only successful durable writes publish a new config revision.

## Client integration

[Builder](<scripts/build-client.mjs>) pins the public npm client and checks that its transformations can restore the upstream bytes. Addon CSS has distinct class and tag identifiers, retaining the original rules without relying on the native workspace module's generated class names. The addon keeps the original uiWorkspace provider, composer dependency, native menus and shortcuts. Sidebar occurrences own unique alias child declarations and mirror native extension entries through public slot APIs. No original apply is rerun. If Automation 1.0.27 has already wrapped the official occurrence, the addon accepts that known wrapper and registers its own grouped occurrence. Automation can then wrap the new winner; Tasks keeps the native store and shows groups, while Scheduled uses its own store and the ungrouped native renderer with the same authorized aliases.

[Adapter](<src/client-addon.js>) adds one native workspace leaf item that opens document-flow management, and a `settings.section` registration. It adds no submenu, command-popup provider/API, individual-session menu items or manual batch-selection entry; row lock buttons and own-ID drag operations replace those actions. A command on a collapsed workspace uses the exact pinned native view action, then delivers a bounded/expiring event to the mounted grouping UI. Provider/model controls are global, with a separate catalog-error state, wrapping labels, announced values and one Tab stop per searchable option list. Daily quota is visible next to the model controls; invalid advanced fields remain identified even when collapsed. Workspace controls include only the local automatic toggle and grouping operations.

Folder rows show name, inline-actions trigger, new-session button, fixed lock slot; no counts. Production uses exact native IconEllipsisOutlineRegular and IconNewChatOutlineRegular, without Tooltip/title popouts. Both lock states and actions follow hover/keyboard visibility, not persistent pointer focus or open-panel state; touch controls remain accessible. No opacity transition; disabled controls do not override hidden state. All rows use explicit 10px-per-level offsets from the inherited native workspace base; nested containers add no cumulative padding, native title margins remain unchanged, and locks share one fixed right gutter. Save/Enable/Generate buttons are the explicit confirmation actions, without declaration text or consent checkboxes. Open automatic-enable forms reject config/route changes until reopened; global CAS and batch scope reset/version binding remain enforced. New-session uses the original Host-backed Session service without a reusable blank ID, then exact-ID manual assignment through CAS and original native navigation. Create/assign are separate operations: partial failure preserves the new session, reports it, and does not delete or retry. Existing blank drafts are not moved.

[UI](<src/client-ui.js>) uses document-flow InlinePanel sections for every command list, editor and review; no Modal, dialog, Tooltip, popover, portal, backdrop or fixed/absolute popup is created, including offline. Choice controls expand searchable paged lists inline, rather than browser-native select windows. Native Button/Input and supported icons remain, as does the original Settings section registration. The UI contains labels, data, status and actionable errors, not design/capability instructions. Native icons accept only size/className, so chevron expansion uses a class. The catalog lacks lock glyphs; Checkbox cannot forward indeterminate/ref. These specific HTML/SVG controls retain audited metrics/tokens. Explicit folds/pages persist locally. Initial pages contain five rows, expand by at most five with the plain label 显示更多, plus at most two distant reveal rows. Empty ungrouped sections are absent. Inline AI scope selection retains useful group counts and tri-state controls; the separate manual bulk-selection feature is removed.

Polling is serialized every three seconds while mounted. Snapshots never regress document revision; conflicts refresh without overwrite retries. Disposal aborts requests/timers. Actual SDK, unit/SSR and offline browser tests have different scopes; none alone establishes installed desktop editor or real-model correctness.
