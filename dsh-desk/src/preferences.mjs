// Local presentation and editor controls only. Layout, web preferences and
// snippets each keep their own existing data format and write authority.
export const DESK_PREFS_KEY = 'koishi.desk.preferences.v1'
export const DESK_DEFAULTS = Object.freeze({
  boardWidth: 50, railGap: 12, widthStep: 10,
  palette: true, frame: true, reasoning: true, observatory: true, starfield: true,
  autosaveMs: 850, completion: true,
})
export const LAYOUT_LIMITS = Object.freeze({ boardWidth: [35, 100], railGap: [4, 24], widthStep: [5, 20] })
export const SAVE_DELAYS = Object.freeze([400, 850, 1500, 3000])

function valid(key, value) {
  if (key === 'autosaveMs') return SAVE_DELAYS.includes(value)
  if (Object.hasOwn(LAYOUT_LIMITS, key)) {
    const [min, max] = LAYOUT_LIMITS[key]
    return Number.isInteger(value) && value >= min && value <= max
  }
  return typeof DESK_DEFAULTS[key] === 'boolean' && typeof value === 'boolean'
}

export function deskPreference(prefs, key) {
  const value = prefs?.[key]
  return valid(key, value) ? value : DESK_DEFAULTS[key]
}

export function createDeskPreferences(storage, win) {
  const listeners = new Set()
  let snapshot = DESK_DEFAULTS
  function read() {
    const raw = storage.getItem(DESK_PREFS_KEY)
    if (raw == null) return DESK_DEFAULTS
    let value
    try { value = JSON.parse(raw) } catch { throw Error('settingsInvalid') }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('settingsInvalid')
    return Object.fromEntries(Object.keys(DESK_DEFAULTS).map(key => [key, deskPreference(value, key)]))
  }
  function publish(next) {
    if (Object.keys(next).every(key => next[key] === snapshot[key])) return
    snapshot = Object.freeze(next)
    for (const listener of [...listeners]) listener()
  }
  function reload() {
    try { publish(read()) } catch { /* Keep the last working values; do not repair on read. */ }
  }
  const changed = event => {
    if (event.storageArea === storage && (event.key === DESK_PREFS_KEY || event.key === null)) reload()
  }
  reload()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!listeners.size) { win?.addEventListener?.('storage', changed); reload() }
      listeners.add(listener)
      return () => {
        if (listeners.delete(listener) && !listeners.size) win?.removeEventListener?.('storage', changed)
      }
    },
    repair() {
      // A different window might have recovered the record in the meantime.
      try { publish(read()); return } catch (error) {
        if (error.message !== 'settingsInvalid') throw error
      }
      storage.setItem(DESK_PREFS_KEY, JSON.stringify(DESK_DEFAULTS))
      publish(DESK_DEFAULTS)
    },
    update(patch) {
      if (!Object.entries(patch).every(([key, value]) => valid(key, value))) throw Error('invalidPreference')
      // Merge into the latest durable values, not a stale panel snapshot. A
      // failed write must never change a live layout or remove a theme layer.
      const next = { ...read(), ...patch }
      storage.setItem(DESK_PREFS_KEY, JSON.stringify(next))
      publish(next)
    },
  }
}
