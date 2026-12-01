// Test adapter only for low-level notifications (no React): all event routing,
// node stores, indexing, snapshot assembly and process membership are native.
export function notifySubscribers(listeners) {
  for (const listener of listeners) listener();
}
export function createSnapshotStore(value) {
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(next) { value = next; notifySubscribers(listeners); },
  };
}
