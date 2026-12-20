import { denCanEditBlankSession } from '../den-session-policy.mjs'
import { createDenSignalHook } from './signal.mjs'

export function createBlankSessionDock(React, deps, { button, icon, icons }, { BlankDockScope, launcherFocus, DeskContextMenu, DirectoryView }) {
  const { createElement: h, useState, useEffect, useLayoutEffect, useRef } = React
  const { actions, workspaceList } = deps
  const useSignal = createDenSignalHook(React)
  const codingTools = deps.codingTools ?? { getSnapshot: () => false, subscribe: () => () => {} }
  const builtInPresetNames = new Map([['standard', 'presetStandardName'], ['chat', 'presetChatName'], ['ptc', 'presetPtcName'], ['minimal', 'presetMinimalName'], ['cordis', 'presetCordisName']])

  // The global dock outlet also renders in other Conversation occurrences.
  // Only the exact Desk board owning this scope may contribute controls.
  function BlankSessionDock(props) {
    const pane = React.useContext(BlankDockScope)
    if (!pane || pane.sessionId !== props.sessionId || pane.view !== 'chat') return null
    return h(BlankSessionControls, { ...props, pane, key: props.sessionId })
  }

  function BlankSessionControls({ pane, sessionId, session, input, useProjection, useConversation, useRemoteAccess, useAccess, t }) {
    const workspaces = useSignal(workspaceList)
    const { phase: presetPhase, options: presets } = useSignal(deps.presets)
    const mayListPresets = useRemoteAccess('agentPresets/list')
    const maySelectPreset = useAccess('agentPresets/select')
    const showCodingTools = useSignal(codingTools)
    const canUseNativeDirectory = useRemoteAccess('directoryPicker/pick')
    const canBrowseDirectory = useRemoteAccess('directoryPicker/list')
    const canMakeDirectory = useRemoteAccess('directoryPicker/createDirectory')
    const canCreateWorkspace = useRemoteAccess('workspace/create')
    const canAddWorkspace = deps.chooseWorkspace && canCreateWorkspace && (canUseNativeDirectory || DirectoryView && canBrowseDirectory)
    const hasActiveTargets = useConversation(snapshot => snapshot?.activeTargets?.size > 0)
    const projectedPreset = useProjection('agentPreset')
    const presetId = projectedPreset === undefined ? pane.summary?.projectionValues?.agentPreset : projectedPreset
    const presetName = option => option?.name ?? (builtInPresetNames.has(option?.id) ? t(builtInPresetNames.get(option.id)) : option?.id)
    const enabled = pane.focused && pane.mainSessionId === sessionId && pane.canInteract && session.openState === 'open'
    const blank = denCanEditBlankSession(pane, sessionId, session, hasActiveTargets)
    const live = blank && enabled && (input.phase === 'plain' || input.phase === 'claimed')
    const attachments = input.attachmentIds.length > 0
    const workspace = workspaces.items.find(item => item.sessionIds.includes(sessionId))
    const canPickWorkspace = live && !attachments && workspaces.phase === 'ready'
    const options = presets.filter(option => option.broken === undefined && (showCodingTools || option.name !== undefined || (option.id !== 'ptc' && option.id !== 'minimal')))
    const loadForBlank = live && mayListPresets
    useEffect(() => { if (loadForBlank) void deps.readPresets() }, [loadForBlank, sessionId])
    const selectable = useProjection('agentPresetSelectable') ?? pane.summary?.projectionValues?.agentPresetSelectable
    const canPickPreset = loadForBlank && maySelectPreset && selectable !== false && (presetPhase !== 'ready' || options.length > 0)
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const [directoryRequest, setDirectoryRequest] = useState(null)
    const [busy, setBusy] = useState(false)
    const pending = useRef(false)
    const latest = useRef(null)
    const workspaceOpen = canPickWorkspace && !busy && request?.kind === 'workspace'
    const presetOpen = canPickPreset && !busy && options.length > 0 && request?.kind === 'preset'
    // A native directory flow can finish after this board lost and regained
    // focus. Retire old callbacks as well as already in-flight Desk actions.
    const eligibility = React.useMemo(() => ({ canPickWorkspace, canPickPreset }),
      [pane.boardId, sessionId, canPickWorkspace, canPickPreset, canCreateWorkspace, canUseNativeDirectory, canBrowseDirectory])
    useLayoutEffect(() => {
      const lifetime = new AbortController()
      latest.current = { eligibility, lifetime }
      return () => {
        lifetime.abort()
        if (latest.current?.lifetime === lifetime) latest.current = null
      }
    }, [eligibility])
    useLayoutEffect(() => { setRequest(null) }, [eligibility, showCodingTools])
    useLayoutEffect(() => {
      if (presetPhase === 'error') setRequest(current => current?.kind === 'preset' ? null : current)
    }, [presetPhase])

    async function pick(kind, id, adding = false) {
      const operation = latest.current
      const permitted = () => operation?.eligibility === eligibility && latest.current === operation
        && (kind === 'workspace' ? eligibility.canPickWorkspace : eligibility.canPickPreset)
      if (pending.current || !permitted() || (!adding && (kind === 'workspace' ? id === workspace?.workspaceId : id === presetId))) return
      setRequest(null)
      pending.current = true
      setBusy(true)
      const signal = operation.lifetime.signal
      try {
        if (adding) {
          if (!canAddWorkspace) return
          const added = await deps.chooseWorkspace({ guard: permitted, signal, supportsNative: canUseNativeDirectory,
            commitFallback: DirectoryView && canBrowseDirectory ? ({ signal, commit }) => new Promise(resolve => {
              if (signal.aborted) { resolve(null); return }
              const finish = result => {
                signal.removeEventListener('abort', abort)
                setDirectoryRequest(current => current === request ? null : current)
                resolve(result)
              }
              const abort = () => finish(null)
              const request = { signal, onPick: finish, onCommit: commit }
              signal.addEventListener('abort', abort, { once: true })
              setDirectoryRequest(request)
            }) : undefined })
          if (!permitted() || !added?.workspaceId || added.workspaceId === workspace?.workspaceId) return
          id = added.workspaceId
        }
        if (kind === 'workspace') await actions.switchBlankWorkspace(pane.boardId, sessionId, id, permitted)
        else await actions.selectBlankPreset(pane.boardId, sessionId, id)
      } catch { if (permitted()) actions.reportError() }
      finally {
        pending.current = false
        if (latest.current) setBusy(false)
      }
    }

    if (!blank) return null
    const chip = (kind, name, glyphName, canPick, open, hint) => {
      const label = t(kind)
      const title = name ? label + ': ' + name : label
      const waiting = kind === 'preset' && request?.kind === kind && presetPhase === 'loading'
      return button(h(React.Fragment, null, icon(icons[glyphName], 15), h('span', null, name ?? label), icon(icons.down, 12)),
        title, event => {
          if (!canPick || pending.current) return
          if (!open && !waiting && kind === 'preset') void deps.readPresets()
          setRequest(open || waiting ? null : { kind, trigger: event.currentTarget })
        }, { title: hint ?? title, className: 'kden-btn', disabled: !canPick && !hint,
          'aria-busy': waiting || undefined, onBlur: waiting ? () => setRequest(null) : undefined,
          onKeyDown: waiting ? event => { if (event.key === 'Escape') setRequest(null) } : undefined,
          'aria-disabled': (busy || !canPick && Boolean(hint)) || undefined,
          'aria-label': hint ? title + ' · ' + hint : title, 'aria-haspopup': canPick ? 'menu' : undefined,
          'aria-expanded': canPick ? open : undefined, 'aria-controls': open ? menuId : undefined })
    }
    const workspaceTitle = item => item?.title === 'default-workspace' ? t('defaultWorkspace') : item?.title
    const actualPresetName = presetId == null ? undefined : presetName(presets.find(option => option.id === presetId)) ?? pane.presetName ?? presetId
    const menuKind = workspaceOpen ? 'workspace' : presetOpen ? 'preset' : null
    let items
    if (menuKind === 'workspace') {
      const counts = new Map()
      for (const item of workspaces.items) {
        const label = workspaceTitle(item) || item.path
        counts.set(label, (counts.get(label) ?? 0) + 1)
      }
      items = workspaces.items.map(item => {
        const title = workspaceTitle(item) || item.path
        const label = counts.get(title) > 1 && item.path ? `${title} · ${item.path}` : title
        return { key: 'workspace:' + item.workspaceId, label, icon: 'folder', checked: item.workspaceId === workspace?.workspaceId,
          run: () => { void pick('workspace', item.workspaceId) } }
      })
      if (canAddWorkspace) items.push({ key: 'action:add-workspace', label: t('addWorkspace'), icon: 'plus', divider: items.length > 0,
        run: () => { void pick('workspace', undefined, true) } })
    } else if (menuKind === 'preset') {
      items = options.map(option => ({ key: option.id, label: presetName(option), icon: 'preset', checked: option.id === presetId,
        run: () => { void pick('preset', option.id) } }))
    }
    return h('div', { className: 'kden-blank-controls-inset' },
      h('div', { className: 'kden-blank-controls', 'aria-busy': busy || undefined },
        chip('workspace', workspaceTitle(workspace), 'folder', canPickWorkspace, workspaceOpen, enabled && attachments ? t('workspaceAttachments') : undefined),
        presetId != null || canPickPreset || options.length ? chip('preset',
          presetPhase === 'error' && canPickPreset ? t('retryPresets') : actualPresetName, 'preset', canPickPreset, presetOpen) : null,
        menuKind ? h(DeskContextMenu, { id: menuId, label: t(menuKind), request, variant: 'choice',
          dismiss: () => setRequest(current => current === request ? null : current), items }) : null),
      DirectoryView && directoryRequest && !directoryRequest.signal.aborted ? h(DirectoryView, {
        request: directoryRequest, t, focusFence: launcherFocus, listDirectory: deps.listDirectory, createDirectory: canMakeDirectory ? deps.createDirectory : undefined,
      }) : null)
  }

  return BlankSessionDock
}
