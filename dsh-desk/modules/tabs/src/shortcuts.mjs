const BASE_JOURNAL_KEY = 'koishi.tab.shortcuts.v1';
const PROFILE = 'desktop:macos';
const BASE_TARGETS = [
  { id: 'koishi.tab.new', builtin: 'session.new', code: 'KeyN', action: 'newTab', label: '新建标签页' },
  { id: 'koishi.tab.close', builtin: 'page.close', code: 'KeyW', action: 'closeTab', label: '关闭标签页' },
];
const SWITCH_JOURNAL_KEY = 'koishi.tab.switchShortcuts.v1';
const SWITCH_TARGETS = [
  ...Array.from({ length: 9 }, (_, index) => ({ id: `koishi.tab.select${index + 1}`,
    code: `Digit${index + 1}`, action: 'selectTabAt', args: [index], label: `第 ${index + 1} 个标签页` })),
  { id: 'koishi.tab.previous', code: 'BracketLeft', action: 'moveTab', args: [-1], label: '上一个标签页' },
  { id: 'koishi.tab.next', code: 'BracketRight', action: 'moveTab', args: [1], label: '下一个标签页' },
];
const QUICK_JOURNAL_KEY = 'koishi.session.quickOpenShortcut.v1';
const QUICK_TARGETS = [{ id: 'koishi.session.quickOpen', code: 'KeyO', modifiers: ['shift', 'meta'],
  action: 'openQuickSession', label: '打开会话' }];
const copy = (value) => JSON.parse(JSON.stringify(value));
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const stateOf = (snapshot, id) => {
  const overrides = snapshot.document.profiles[PROFILE] ?? {};
  return Object.hasOwn(overrides, id) ? { present: true, value: copy(overrides[id]) } : { present: false };
};
const bindingCodes = (binding) => [binding.code, ...(binding.secondCode ? [binding.secondCode] : [])].sort();
const modifiers = (binding) => [...new Set(binding.modifiers.map((key) => key === 'primary' ? 'meta' : key))].sort();
const sameBinding = (left, right) => left === null || right === null ? left === right
  : equal(bindingCodes(left), bindingCodes(right)) && equal(modifiers(left), modifiers(right));
const overlaps = (left, right) => left !== null && right !== null && equal(modifiers(left), modifiers(right))
  && (left.secondCode && right.secondCode ? equal(bindingCodes(left), bindingCodes(right))
    : bindingCodes(left).some((code) => bindingCodes(right).includes(code)));
const validBinding = (value) => value === null || (value && typeof value === 'object'
  && Object.keys(value).every((key) => ['code', 'secondCode', 'modifiers'].includes(key))
  && typeof value.code === 'string' && (value.secondCode === undefined || typeof value.secondCode === 'string')
  && Array.isArray(value.modifiers) && value.modifiers.every((key) => ['primary', 'meta', 'control', 'alt', 'shift'].includes(key)));
const validState = (state) => state && typeof state === 'object' && typeof state.present === 'boolean'
  && Object.keys(state).every((key) => ['present', 'value'].includes(key))
  && (state.present ? Object.hasOwn(state, 'value') && validBinding(state.value) : !Object.hasOwn(state, 'value'));

/** Use the public shortcut registry and preference editor; never native IPC or DOM keyboard input.
 * Storage implements localStorage's getItem/setItem/removeItem interface. The journal is a
 * write-ahead recovery record, NOT an atomic transaction with Electron's preferences file.
 */
export function installTabShortcuts(s, storage, actions) {
  return installShortcutGroup(s, storage, actions, BASE_JOURNAL_KEY, BASE_TARGETS);
}

export function installTabSwitchShortcuts(s, storage, actions) {
  return installShortcutGroup(s, storage, actions, SWITCH_JOURNAL_KEY, SWITCH_TARGETS);
}

export function installQuickOpenShortcut(s, storage, actions) {
  return installShortcutGroup(s, storage, actions, QUICK_JOURNAL_KEY, QUICK_TARGETS);
}

// Serialize native preference edits across independently recoverable groups.
export function installTabKeyboard(s, storage, actions) {
  let cancelled = false;
  let switching;
  let quickOpen;
  let disposal;
  const report = (code, group) => { try { actions.reportError?.(code, group); } catch {} };
  const base = installTabShortcuts(s, storage, { ...actions, reportError: code => report(code, 'base') });
  const ready = (async () => {
    const baseReady = await base.ready;
    if (baseReady) report(null, 'base');
    if (cancelled) return false;
    switching = installTabSwitchShortcuts(s, storage, { ...actions, reportError: code => report(code, 'switch') });
    const switchReady = await switching.ready;
    if (switchReady) report(null, 'switch');
    if (cancelled) return false;
    if (typeof actions.openQuickSession !== 'function') return baseReady && switchReady;
    quickOpen = installQuickOpenShortcut(s, storage, { ...actions, reportError: code => report(code, 'quick') });
    const quickReady = await quickOpen.ready;
    if (quickReady) report(null, 'quick');
    return baseReady && switchReady && quickReady;
  })();
  return { ready, dispose() {
    if (disposal) return disposal;
    cancelled = true;
    disposal = (async () => {
      if (quickOpen) await quickOpen.dispose();
      if (switching) await switching.dispose();
      await base.dispose();
      await ready;
    })();
    return disposal;
  } };
}

function installShortcutGroup(s, storage, actions, JOURNAL_KEY, TARGETS) {
  const IDS = new Set(TARGETS.flatMap(({ id, builtin }) => [id, builtin]).filter(Boolean));
  const report = (code) => { try { actions.reportError?.(code); } catch {} };
  if (!s || s.runtime !== 'desktop' || s.platform !== 'macos') {
    return { ready: Promise.resolve(false), dispose: async () => {} };
  }
  let cancelled = false;
  const ownIds = new Set(TARGETS.map(target => target.id));
  const registered = new Set();
  let wake;
  let journal = { version: 1, profile: PROFILE, entries: [] };
  let journalLoaded = false;
  let disposal;
  const offs = [];
  const fail = (code) => Object.assign(new Error(code), { code });
  const save = (entries) => {
    const next = { version: 1, profile: PROFILE, entries };
    try {
      if (entries.length) storage.setItem(JOURNAL_KEY, JSON.stringify(next));
      else storage.removeItem(JOURNAL_KEY);
    } catch { throw fail('shortcuts.storage'); }
    journal = next;
  };
  const readJournal = () => {
    let raw;
    try { raw = storage.getItem(JOURNAL_KEY); } catch { throw fail('shortcuts.storage'); }
    if (raw !== null) {
      let parsed;
      try { parsed = JSON.parse(raw); } catch { throw fail('shortcuts.journal'); }
      if (parsed?.version !== 1 || parsed.profile !== PROFILE || !Array.isArray(parsed.entries)
        || parsed.entries.length > IDS.size || new Set(parsed.entries.map((entry) => entry?.id)).size !== parsed.entries.length
        || parsed.entries.some((entry) => !IDS.has(entry?.id) || !validState(entry.before)
          || !validState(entry.after) || !entry.after.present)) throw fail('shortcuts.journal');
      journal = parsed;
    }
    journalLoaded = true;
  };
  const conflicts = (binding, allowed) => {
    const described = s.describeBinding(binding);
    return described.issue !== null || (described.conflicts ?? []).some((id) => !allowed.has(id))
      || s.catalog.getSnapshot().some((row) => !allowed.has(row.id) && overlaps(row.binding, binding))
      || s.fixedCatalog.getSnapshot().some((row) => row.bindings.some((fixed) => overlaps(fixed, binding)));
  };
  const waitReady = () => new Promise((resolve) => {
    let off;
    let settled = false;
    const check = () => {
      const status = s.config.getSnapshot().status;
      if (!cancelled && status === 'loading') return;
      settled = true;
      off?.();
      wake = undefined;
      resolve(!cancelled && status === 'ready');
    };
    wake = check;
    off = s.config.subscribe(check);
    check();
    if (settled) off();
  });
  // Each retry rereads both the revision and the exact override we own. A stale
  // response never authorizes overwriting a newer human edit.
  const change = async (entry, restore) => {
    const expected = restore ? entry.after : entry.before;
    const desired = restore ? entry.before : entry.after;
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = s.config.getSnapshot();
      const current = stateOf(snapshot, entry.id);
      if (!equal(current, expected)) return restore ? 'relinquished' : 'changed';
      if (snapshot.status !== 'ready') return 'unreadable';
      if (desired.present && desired.value !== null && conflicts(desired.value, new Set([entry.id]))) return 'conflict';
      const op = desired.present ? { type: 'set', id: entry.id, binding: desired.value } : { type: 'reset', id: entry.id };
      let result;
      try { result = await s.edit(op, snapshot.revision); } catch { return 'write-failed'; }
      if (result.status === 'saved') return 'saved';
      if (result.status !== 'stale') return result.status;
    }
    return 'stale';
  };
  const recover = async (ids = IDS) => {
    if (!journalLoaded) return false;
    let ok = true;
    // Free our combinations before restoring built-ins. Retain failed entries
    // durably, but relinquish values a user changed after our write.
    const ordered = journal.entries.filter(entry => ids.has(entry.id))
      .sort((a, b) => Number(!ownIds.has(a.id)) - Number(!ownIds.has(b.id)));
    for (const entry of ordered) {
      let outcome;
      try { outcome = await change(entry, true); } catch { outcome = 'write-failed'; }
      if (outcome === 'saved' || outcome === 'relinquished') {
        try { save(journal.entries.filter((item) => item.id !== entry.id)); }
        catch { report('shortcuts.storage'); return false; }
      } else {
        report('shortcuts.restore');
        ok = false;
      }
    }
    return ok;
  };
  const rememberAndSet = async (id, value, before) => {
    if (cancelled) throw fail('shortcuts.cancelled');
    const entry = { id, before, after: { present: true, value } };
    if (equal(entry.before, entry.after)) return;
    save([...journal.entries, entry]); // Must succeed BEFORE the native preference edit.
    const outcome = await change(entry, false);
    if (outcome !== 'saved') throw fail(`shortcuts.${outcome}`);
  };
  const ready = (async () => {
    try {
      let ok = true;
      for (const target of TARGETS) {
        try {
          offs.push(s.register({
            id: target.id,
            label: () => actions.labelForTarget?.(target) ?? actions.labels?.[target.action] ?? actions.labels?.[target.id] ?? target.label,
            aliases: [], defaults: {}, regions: ['page', 'editable', 'terminal'], modals: [],
            resolve: context => {
              if (cancelled || actions.isObscured?.()) return { status: 'blocked', reason: cancelled ? 'not-ready' : 'modal' };
              if (target.action === 'closeTab') {
                const nativeClose = actions.resolveNativeClose?.(context);
                if (nativeClose !== undefined) return nativeClose;
              }
              if (context.modal !== null) return { status: 'blocked', reason: 'modal' };
              return { status: 'handled', run: () => {
                try { Promise.resolve(actions[target.action](...(target.args ?? []))).catch(() => report('shortcuts.action')); }
                catch { report('shortcuts.action'); }
              } };
            },
          }));
          registered.add(target.id);
        } catch { report('shortcuts.register'); ok = false; }
      }
      if (!await waitReady()) {
        if (!cancelled) report('shortcuts.unavailable');
        return false;
      }
      readJournal();
      if (!await recover()) ok = false;
      if (cancelled) return false;
      // Take an exact baseline before writing any command. CAS after every
      // await prevents activation from overwriting a later human edit.
      const baseline = s.config.getSnapshot();
      for (const target of TARGETS) {
        if (cancelled) break;
        const pair = new Set([target.id, target.builtin]);
        if (!registered.has(target.id) || journal.entries.some(entry => pair.has(entry.id))) continue;
        try {
          const current = s.config.getSnapshot();
          const own = stateOf(baseline, target.id);
          const builtin = target.builtin ? stateOf(baseline, target.builtin) : { present: false };
          if (!equal(own, stateOf(current, target.id)) || target.builtin && !equal(builtin, stateOf(current, target.builtin))) throw fail('shortcuts.changed');
          // Presence matters: an explicit null is a deliberate unbind, not an
          // empty slot for a plugin default. A customized stock command also
          // leaves its own default key alone rather than reintroducing it here.
          if (own.present || builtin.present) continue;
          const binding = { code: target.code, modifiers: target.modifiers ?? ['meta'] };
          const rows = s.catalog.getSnapshot();
          const ownRow = rows.find(row => row.id === target.id);
          const builtinRow = rows.find(row => row.id === target.builtin);
          if (!ownRow || conflicts(binding, pair)) throw fail('shortcuts.conflict');
          if (builtinRow && sameBinding(builtinRow.binding, binding)) await rememberAndSet(target.builtin, null, builtin);
          await rememberAndSet(target.id, binding, own);
        } catch (error) {
          ok = false;
          if (error.code !== 'shortcuts.cancelled') report(error.code ?? 'shortcuts.register');
          await recover(pair);
        }
      }
      return !cancelled && ok;
    } catch (error) {
      if (error.code !== 'shortcuts.cancelled') report(error.code ?? 'shortcuts.register');
      if (journalLoaded) await recover();
      return false;
    }
  })();
  return {
    ready,
    dispose() {
      if (disposal) return disposal;
      cancelled = true;
      wake?.();
      disposal = (async () => {
        await ready;
        try { if (journalLoaded) await recover(); }
        catch { report('shortcuts.restore'); }
        finally {
          for (const off of offs.reverse()) { try { off(); } catch { report('shortcuts.unregister'); } }
        }
      })();
      return disposal;
    },
  };
}
