// Drive a single function component's state, refs and effects explicitly. No DOM,
// focus management or native dialog behavior is simulated by this hook fixture.
export function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, predicate))
  if (!tree || typeof tree !== 'object') return []
  return [...(predicate(tree) ? [tree] : []), ...tree.children.flatMap(child => nodes(child, predicate))]
}

export function createComponentHarness() {
  let current, serial = 0
  const hook = () => current.cells[current.index++] ??= {}
  const changed = (cell, deps) => !deps || !cell.deps || deps.some((dep, i) => !Object.is(dep, cell.deps[i]))
  function effect(run, deps) {
    const cell = hook()
    if (changed(cell, deps)) current.effects.push(() => {
      cell.cleanup?.(); cell.deps = deps; cell.cleanup = run()
    })
  }
  function memo(create, deps) {
    const cell = hook()
    if (changed(cell, deps)) { cell.value = create(); cell.deps = deps }
    return cell.value
  }
  const React = {
    Fragment: Symbol('Fragment'), createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity).filter(child => child != null && child !== false) }
    },
    useState(initial) {
      const cell = hook()
      if (!('value' in cell)) cell.value = typeof initial === 'function' ? initial() : initial
      return [cell.value, value => { cell.value = typeof value === 'function' ? value(cell.value) : value }]
    },
    useRef: initial => hook().ref ??= { current: initial }, useId: () => hook().id ??= `test-${++serial}`,
    useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: effect, useLayoutEffect: effect, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  return { React, mount(Component, props, beforeEffects = () => {}) {
    const instance = { cells: [], render(next = props) {
      props = next; instance.index = 0; instance.effects = []
      const prior = current
      current = instance
      try { instance.tree = Component(props) } finally { current = prior }
      beforeEffects(instance.tree)
      for (const run of instance.effects) run()
      return instance.tree
    }, unmount() { for (const cell of instance.cells) cell.cleanup?.() } }
    instance.render()
    return instance
  } }
}
