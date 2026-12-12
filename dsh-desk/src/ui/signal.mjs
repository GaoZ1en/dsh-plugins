export function createDenSignalHook({ useCallback, useSyncExternalStore }) {
  return function useDenSignal(signal) {
    // Host observables may be class instances. React must call our closures,
    // not extract methods that depend on the observable as their receiver.
    const subscribe = useCallback(listener => signal.subscribe(listener), [signal])
    const read = useCallback(() => signal.getSnapshot(), [signal])
    return useSyncExternalStore(subscribe, read, read)
  }
}

// Keep a stable hook order while an optional host signal is unavailable.
export const absentSignal = { getSnapshot: () => undefined, subscribe: () => () => {} }
