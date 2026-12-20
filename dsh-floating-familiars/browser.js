export default function createClient(React) {
const h = React.createElement;
const DESK_SLOT = 'koishi.den.session.overlay';
const NAMESPACE = 'floating-familiars';
const PROJECTION = 'floating-familiars';
const EMPTY = Object.freeze([]);
const sameFlags = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const css = `
.koishi-familiars-field{position:absolute;inset:0;pointer-events:none;user-select:none}
.koishi-familiars-field canvas{position:absolute;inset:0;display:block;width:100%;height:100%;image-rendering:pixelated;pointer-events:none}
.koishi-familiars-field>.koishi-familiars-overflow{position:absolute;inset-block-start:5px;inset-inline-end:10px;padding:0 5px;border-radius:6px;background:var(--dsw-alias-bg-layer-1);opacity:.85}
.koishi-familiars-overflow{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:22px;font-variant-numeric:tabular-nums;white-space:nowrap}
.koishi-familiars-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
`;

const dicts = {
  en: { hidden: '{count} more active subagents', hiddenOne: '1 more active subagent' },
  zh: { hidden: '另有 {count} 个活跃子代理', hiddenOne: '另有 1 个活跃子代理' },
};

function newMotionObserver(onChange) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else mq.addListener(onChange);
  return { matches: () => mq.matches, stop: () => {
    if (mq.removeEventListener) mq.removeEventListener('change', onChange);
    else mq.removeListener(onChange);
  } };
}

function mountScene(canvas, scene, getInput, setPresence) {
  const ink = canvas.getContext('2d', { alpha: true });
  if (!ink) return () => {};
  ink.imageSmoothingEnabled = false;
  let disposed = false, raf = 0, timer = 0, lastDraw = -Infinity, width = canvas.width, height = canvas.height, visible = !document.hidden;
  let sourceRows, sourceCapacity, lastStaticTime, hiddenAt = visible ? null : Date.now();
  const mq = newMotionObserver(wake);
  const measure = () => {
    if (disposed) return;
    const next = canvas.clientWidth, nextHeight = canvas.clientHeight;
    if (next <= 0 || nextHeight <= 0) return;
    width = Math.max(1, Math.round(next));
    height = Math.max(1, Math.round(nextHeight));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ink.imageSmoothingEnabled = false;
    lastDraw = -Infinity;
    wake();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(canvas);
  function clear() { cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0; }
  function onVisibility() {
    if (disposed) return;
    visible = !document.hidden;
    scene.last = 0; lastStaticTime = undefined; lastDraw = -Infinity;
    if (!visible) { hiddenAt = Date.now(); clear(); }
    else {
      if (hiddenAt !== null && Date.now() - hiddenAt > 1850) {
        scene.actors.clear(); sourceRows = undefined;
      }
      hiddenAt = null; wake();
    }
  }
  function wake() {
    if (disposed || !visible) return;
    clearTimeout(timer); timer = 0;
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function draw(now) {
    raf = 0;
    if (disposed || !visible) return;
    const { rows, capacity } = getInput();
    const motionless = mq.matches();
    if (lastStaticTime !== undefined) {
      scene.elapsed += Math.max(0, (now - lastStaticTime) / 1000);
      scene.last = now;
    }
    lastStaticTime = motionless ? now : undefined;
    tick(scene, now);
    if (sourceRows !== rows || sourceCapacity !== capacity) {
      reconcile(scene, rows, Date.now(), capacity);
      sourceRows = rows; sourceCapacity = capacity; lastDraw = -Infinity;
    }
    if (now - lastDraw >= 1000 / 24 || motionless) {
      lastDraw = now;
      paintField(ink, scene, width, height, motionless, Date.now());
      setPresence(scene.actors.size);
    }
    if (!motionless && scene.actors.size > 0) raf = requestAnimationFrame(draw);
    else if (motionless) {
      const remaining = [...scene.actors.values()]
        .map(a => Math.min(a.mail + MAIL_MS / 1000 - scene.elapsed, (a.mailWallUntil - Date.now()) / 1000)).filter(v => v > 0);
      if (remaining.length) timer = setTimeout(wake, Math.ceil(Math.min(...remaining) * 1000) + 20);
    }
  }
  document.addEventListener('visibilitychange', onVisibility);
  measure(); wake();
  return Object.assign(() => {
    if (disposed) return;
    disposed = true; clear(); mq.stop(); observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
  }, { wake });
}

function makeIsland(ctx) {
  const translate = ctx.locale.bind(NAMESPACE);
  const subscribeLocale = ctx.locale.subscribe.bind(ctx.locale);
  const snapshotLocale = ctx.locale.getSnapshot.bind(ctx.locale);
  const selectRows = value => value?.actors ?? EMPTY;
  function Island({ sessionId, useProjection, useSessionStatus, boardWidth }) {
    // No fallback to the globally selected session during a board handoff.
    if (!sessionId || typeof useProjection !== 'function' || typeof useSessionStatus !== 'function') return null;
    return h(SessionIsland, { key: sessionId, useProjection, useSessionStatus, boardWidth });
  }
  function SessionIsland({ useProjection, useSessionStatus, boardWidth }) {
    const catalog = useProjection(PROJECTION, selectRows) ?? EMPTY;
    const flags = useSessionStatus(statuses => catalog.map(row => statuses.get(row.sessionId)?.running === true), sameFlags);
    const [windowWidth, setWindowWidth] = React.useState(() => Number.isFinite(boardWidth) ? boardWidth : window.innerWidth);
    React.useEffect(() => {
      if (Number.isFinite(boardWidth)) return;
      const update = () => setWindowWidth(window.innerWidth);
      update();
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }, [boardWidth]);
    const capacity = capacityFor(boardWidth ?? windowWidth);
    const rows = React.useMemo(() => catalog.map((row, i) => ({ ...row, active: flags?.[i] === true })), [catalog, flags]);
    const liveCount = flags?.reduce((n, active) => n + Number(active), 0) ?? 0;
    React.useSyncExternalStore(subscribeLocale, snapshotLocale, snapshotLocale);
    const [present, setPresence] = React.useState(0);
    const visible = liveCount > 0 || present > 0;
    const overflow = Math.max(0, liveCount - capacity);
    const canvas = React.useRef(null), engine = React.useRef(null), input = React.useRef(null);
    // Publish only committed React 19 snapshots to the running canvas. A suspended
    // render must never leak the next projection into the visible board.
    React.useLayoutEffect(() => { input.current = { rows, capacity }; }, [rows, capacity]);
    React.useLayoutEffect(() => {
      if (!canvas.current) return;
      const scene = newScene(window.crypto.getRandomValues(new Uint32Array(1))[0]);
      engine.current = mountScene(canvas.current, scene, () => input.current, setPresence);
      return () => { engine.current?.(); engine.current = null; };
    }, [visible]);
    React.useLayoutEffect(() => { engine.current?.wake?.(); }, [rows, capacity]);
    if (!visible) return null;
    const countBadge = overflow > 0 ? h('span', { className: 'koishi-familiars-overflow' },
      h('span', { 'aria-hidden': true }, `+${overflow}`),
      h('span', { className: 'koishi-familiars-sr' }, translate(overflow === 1 ? 'hiddenOne' : 'hidden', { count: overflow }))) : null;
    return h('div', { className: 'koishi-familiars-field' },
      h('style', null, css), h('canvas', { ref: canvas, 'aria-hidden': true }), countBadge);
  }
  return Island;
}

return {
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NAMESPACE, dicts), 'floating-familiars: dictionaries');
    const Island = makeIsland(ctx);
    ctx.slots.inject(DESK_SLOT, () => ctx.slots.register({ name: DESK_SLOT, id: NAMESPACE, order: 12 }, Island));
  },
};
}
