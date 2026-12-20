// The random Session id is the seed. No per-Session writes, even on reopen
// or when the same conversation is visible in more than one window.
export function seasonOf(sessionId) {
  let seed = 2166136261
  for (let i = 0; i < sessionId.length; i++) seed = Math.imul(seed ^ sessionId.charCodeAt(i), 16777619)
  return Math.imul(seed ^ (seed >>> 16), 0x9e3779b1) >>> 30
}

// Atlas columns: dawn, daylight, sunset, night. Always use the device clock.
export function phaseAt(date) {
  const hour = date.getHours()
  return hour < 5 ? 3 : hour < 8 ? 0 : hour < 17 ? 1 : hour < 19 ? 2 : 3
}

// Share one clock across boards. Recheck on wake/focus and at local hour
// boundaries, not on an interval measured from when Desk was opened.
export function createSkyClock(win, now = () => new Date()) {
  const listeners = new Set()
  let timer
  function refresh() {
    win.clearTimeout(timer)
    const date = now()
    const elapsed = (date.getMinutes() * 60 + date.getSeconds()) * 1000 + date.getMilliseconds()
    timer = win.setTimeout(refresh, 3600000 - elapsed)
    for (const notify of listeners) notify()
  }
  return {
    getSnapshot: () => phaseAt(now()),
    subscribe(notify) {
      if (!listeners.size) {
        win.addEventListener('focus', refresh)
        win.document.addEventListener('visibilitychange', refresh)
        refresh()
      }
      listeners.add(notify)
      return () => {
        if (!listeners.delete(notify) || listeners.size) return
        win.clearTimeout(timer)
        win.removeEventListener('focus', refresh)
        win.document.removeEventListener('visibilitychange', refresh)
      }
    },
  }
}

export function registerObservatory(slots, React, atlas) {
  const name = 'conversation.input.overlay'
  let clock
  function Observatory({ sessionId }) {
    clock ??= createSkyClock(window)
    const phase = React.useSyncExternalStore(clock.subscribe, clock.getSnapshot)
    if (!sessionId) return null
    // Each 376×120 tile has its horizon at y=90. The remaining pixels let
    // winter frost overlap the bevel, without changing the card's hit area.
    return React.createElement('span', {
      'aria-hidden': true, className: 'kden-observatory',
      style: {
        position: 'absolute', top: 0, right: '24px', pointerEvents: 'none', userSelect: 'none',
        width: 'min(30%, 162px)', aspectRatio: '376 / 120', transform: 'translateY(-75%)',
        backgroundImage: `url("${atlas}")`, backgroundRepeat: 'no-repeat', backgroundSize: '400% 400%',
        backgroundPosition: `${phase * 100 / 3}% ${seasonOf(sessionId) * 100 / 3}%`,
        filter: 'drop-shadow(0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 25%, transparent))',
      },
    })
  }
  return slots.inject(name, () => slots.register({ name, id: 'koishi-desk-observatory', order: -20 }, Observatory))
}
