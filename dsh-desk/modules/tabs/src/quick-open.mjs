import { createPinyinIndex, matchesPinyin } from './pinyin.mjs';

// Request-local, metadata-only Session picker. Never retains histories or searches message bodies.
const quickText = value => typeof value === 'string' ? value.trim() : '';
const quickFold = value => quickText(value).normalize('NFKC').toLocaleLowerCase();
const quickBasename = value => quickText(value).replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';

// A search traverses the catalog in order on every keystroke: a FIFO (or LRU)
// smaller than one traversal can miss *every* label on each pass. Admit by
// text length instead, without evicting a live label to index the next row.
// Overflow still participates in search. No paths, IDs or queries are stored.
const QUICK_PINYIN_UNITS = 64 * 1024;
function quickPinyinPass(cache) {
  const stale = new Set(cache.keys());
  let units = 0;
  for (const text of stale) units += text.length;
  return {
    visit(title, workspace) { stale.delete(title); stale.delete(workspace); },
    matches(text, term) {
      let index = cache.get(text);
      if (!index) {
        if (!/\p{Script=Han}/u.test(text)) return false;
        index = createPinyinIndex(text);
        if (units + text.length <= QUICK_PINYIN_UNITS) { cache.set(text, index); units += text.length; }
      }
      return matchesPinyin(index, term);
    },
    finish() { for (const text of stale) cache.delete(text); },
  };
}

export function quickSessionItems(catalog, workspaces, query, currentId, untitled = '未命名会话', pinyinIndexes = new Map()) {
  if (catalog?.phase !== 'ready') { pinyinIndexes.clear(); return []; }
  const archived = new Set(workspaces?.archivedSessionIds ?? []);
  const owners = new Map();
  for (const workspace of workspaces?.items ?? []) {
    for (const id of workspace.sessionIds ?? []) {
      if (!owners.has(id)) owners.set(id, workspace);
    }
  }
  const needle = quickFold(query);
  const terms = needle.split(/\s+/u).filter(Boolean);
  const seen = new Set();
  const ranked = [];
  const phonetic = quickPinyinPass(pinyinIndexes);
  for (const id of catalog.ids ?? []) {
    const row = catalog.byId?.[id];
    if (typeof id !== 'string' || !id || id.startsWith('web:') || seen.has(id) || archived.has(id)
      || !row || row.id !== id || row.origin === 'subagent' || (row.blank && (needle || id !== currentId))) continue;
    seen.add(id);
    const owner = owners.get(id);
    const title = quickText(row.title) || untitled;
    const workspace = quickText(owner?.title) || quickBasename(owner?.path) || quickBasename(row.cwd);
    const titleKey = quickFold(title);
    const workspaceLabel = quickFold(workspace);
    phonetic.visit(titleKey, workspaceLabel);
    const workspaceKey = quickFold(workspace + ' ' + (owner?.path ?? ''));
    const haystack = titleKey + '\n' + workspaceKey + '\n' + quickFold(id);
    const literalMatch = terms.every(term => haystack.includes(term));
    if (!literalMatch && !terms.every(term => haystack.includes(term)
      || phonetic.matches(titleKey, term) || phonetic.matches(workspaceLabel, term))) continue;
    // Every pre-existing literal result (including workspace/path/id) outranks a
    // phonetic-only result; original score/current/recency ordering stays intact.
    const score = !literalMatch ? -100 : !needle ? 0 : titleKey === needle ? 500 : titleKey.startsWith(needle) ? 300
      : titleKey.includes(needle) ? 200 : terms.every(term => titleKey.includes(term)) ? 100 : 0;
    ranked.push({ item: Object.freeze({ id, title, workspace, current: id === currentId }), score,
      updatedAt: typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : 0,
      order: ranked.length });
  }
  phonetic.finish();
  ranked.sort((a, b) => b.score - a.score || Number(b.item.current) - Number(a.item.current)
    || b.updatedAt - a.updatedAt || a.order - b.order);
  return ranked.map(row => row.item);
}

export function createSessionQuickOpen(options) {
  const listeners = new Set();
  const pinyinIndexes = new Map();
  let disposed = false;
  let snapshot = Object.freeze({ open: false, query: '', items: Object.freeze([]), selectedId: null, loading: false, error: null });
  const publish = value => {
    const { open, query, items, selectedId, loading, error } = value;
    if (open === snapshot.open && query === snapshot.query && selectedId === snapshot.selectedId
        && loading === snapshot.loading && error === snapshot.error
        && (items === snapshot.items || (items.length === snapshot.items.length && items.every((row, index) => {
          const prior = snapshot.items[index];
          return row.id === prior.id && row.title === prior.title && row.workspace === prior.workspace && row.current === prior.current;
        })))) return;
    snapshot = Object.freeze({ ...value, items: Object.freeze(items) });
    for (const fn of [...listeners]) fn();
  };
  const collect = (query = snapshot.query) => {
    const data = options.read();
    return { items: quickSessionItems(data.catalog, data.workspaces, query, data.currentId, options.untitled?.(), pinyinIndexes),
      loading: data.catalog?.phase !== 'ready' };
  };
  const refresh = () => {
    if (disposed || !snapshot.open) return;
    try {
      const data = collect();
      publish({ ...snapshot, ...data, selectedId: data.items.some(row => row.id === snapshot.selectedId)
        ? snapshot.selectedId : data.items[0]?.id ?? null });
    } catch { publish({ ...snapshot, items: [], selectedId: null, loading: false, error: 'quick.failed' }); }
  };
  const close = () => {
    pinyinIndexes.clear();
    publish({ ...snapshot, open: false, query: '', items: [], selectedId: null, error: null, loading: false });
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    open() {
      if (disposed) return;
        try {
        const data = collect('');
        publish({ open: true, query: '', ...data, selectedId: data.items[0]?.id ?? null, error: null });
      } catch { publish({ ...snapshot, open: true, items: [], selectedId: null, loading: false, error: 'quick.failed' }); }
    },
    close,
    refresh,
    setQuery(value) {
      if (disposed || !snapshot.open) return;
      const query = typeof value === 'string' ? value : '';
      try {
        const data = collect(query);
        publish({ ...snapshot, query, ...data, selectedId: data.items[0]?.id ?? null, error: null });
      } catch { publish({ ...snapshot, query, items: [], selectedId: null, loading: false, error: 'quick.failed' }); }
    },
    select(id) {
      if (!disposed && snapshot.open && snapshot.items.some(row => row.id === id)) publish({ ...snapshot, selectedId: id });
    },
    move(direction) {
      if (disposed || !snapshot.open || ![-1, 1].includes(direction) || snapshot.items.length === 0) return;
      const index = snapshot.items.findIndex(row => row.id === snapshot.selectedId);
      publish({ ...snapshot, selectedId: snapshot.items[(Math.max(0, index) + direction + snapshot.items.length) % snapshot.items.length].id });
    },
    pick(id = snapshot.selectedId) {
      if (disposed || !snapshot.open) return;
      const prior = snapshot;
      try {
        const data = collect();
        if (data.loading || !data.items.some(row => row.id === id)) { refresh(); return; }
        close(); // Dismiss native modal before official Conversation navigation.
        options.openSession(id); // Official method is synchronous void; do not fabricate completion.
      } catch {
        if (!disposed) publish({ ...prior, open: true, error: 'quick.failed' });
      }
    },
    dispose() { disposed = true; pinyinIndexes.clear(); snapshot = Object.freeze({ ...snapshot, open: false, query: '', items: Object.freeze([]), selectedId: null }); listeners.clear(); },
  };
}
