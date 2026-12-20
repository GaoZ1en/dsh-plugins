import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeskPreferences, DESK_DEFAULTS, DESK_PREFS_KEY } from '../src/preferences.mjs'
import { registerDeskAppearance } from '../src/appearance/index.mjs'
import { SETTINGS_TEXT } from '../src/settings/text.mjs'
import { SETTINGS_CSS } from '../src/settings/styles.mjs'

function fixture() {
  const data = new Map()
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  return { data, storage, prefs: createDeskPreferences(storage) }
}

test('Desk defaults are read-only on startup, partial changes merge without erasing other sections', () => {
  const { prefs, data, storage } = fixture()
  assert.equal(data.size, 0)
  assert.deepEqual(prefs.getSnapshot(), { boardWidth: 50, railGap: 12, widthStep: 10, palette: true,
    frame: true, reasoning: true, observatory: true, starfield: true, autosaveMs: 850, completion: true })
  const peer = createDeskPreferences(storage)
  peer.update({ frame: false, autosaveMs: 400 })
  prefs.update({ boardWidth: 100, widthStep: 15, railGap: 6 })
  assert.deepEqual(createDeskPreferences(storage).getSnapshot(), { ...DESK_DEFAULTS, frame: false, autosaveMs: 400,
    boardWidth: 100, widthStep: 15, railGap: 6 })
  assert.deepEqual([...data.keys()], [DESK_PREFS_KEY])
  assert.ok(Object.isFrozen(prefs.getSnapshot()))
})

test('storage changes update active pages and detach with the last subscriber', () => {
  const { storage } = fixture()
  const win = new EventTarget(), prefs = createDeskPreferences(storage)
  let calls = 0
  const off = prefs.subscribe(() => { calls++ })
  const notify = key => win.dispatchEvent(Object.assign(new Event('storage'), { storageArea: storage, key }))
  const live = createDeskPreferences(storage, win)
  const stop = live.subscribe(() => { calls++ })
  storage.setItem(DESK_PREFS_KEY, JSON.stringify({ boardWidth: 90, palette: false, railGap: -1 }))
  notify('koishi.web.pins.v1'); assert.equal(calls, 0)
  notify(DESK_PREFS_KEY); notify(DESK_PREFS_KEY); assert.equal(calls, 1)
  assert.deepEqual(live.getSnapshot(), { ...DESK_DEFAULTS, palette: false, boardWidth: 90 })
  stop(); off(); storage.setItem(DESK_PREFS_KEY, '{}'); notify(null)
  assert.equal(live.getSnapshot().boardWidth, 90)
})

test('invalid, damaged or unwritable preferences never publish uncommitted values', () => {
  const { prefs, storage, data } = fixture()
  for (const bad of [{ boardWidth: 34 }, { widthStep: 25 }, { railGap: 1.2 }, { palette: 1 },
    { completion: null }, { autosaveMs: 0 }, { searchEngine: 'google' }, { frame: false, garbage: true }]) {
    assert.throws(() => prefs.update(bad), /invalidPreference/)
  }
  assert.equal(data.size, 0)
  prefs.update({ frame: false })
  const before = prefs.getSnapshot()
  data.set(DESK_PREFS_KEY, '{broken')
  assert.throws(() => prefs.update({ palette: false }), /settingsInvalid/)
  assert.equal(data.get(DESK_PREFS_KEY), '{broken')
  assert.equal(prefs.getSnapshot(), before)
  prefs.repair(); assert.deepEqual(prefs.getSnapshot(), DESK_DEFAULTS)
  prefs.update({ completion: false }); prefs.repair(); assert.equal(prefs.getSnapshot().completion, false)
  storage.setItem = () => { throw Error('quota') }
  assert.throws(() => prefs.update({ palette: false }), /quota/)
  assert.equal(prefs.getSnapshot().palette, true)
  assert.deepEqual(createDeskPreferences(undefined).getSnapshot(), DESK_DEFAULTS)
})

test('appearance switches release their actual owners and do not churn on layout changes', () => {
  const { prefs } = fixture(), owners = new Set(), releases = [], history = []
  function claim(key) {
    assert.ok(!owners.has(key))
    owners.add(key); history.push(key)
    return () => { assert.ok(owners.delete(key)) }
  }
  const reasoning = 'conversation.chat.reasoning.body', palette = '@koishi/dsh-desk'
  const ctx = { theme: { overrideTokens: claim }, effect: run => releases.push(run()),
    slots: { register: ({ name }) => claim(name), inject(key, run) {
      const release = run()
      if (key === 'shell.overlay') releases.push(release)
      return release
    } } }
  registerDeskAppearance(ctx, {}, prefs)
  prefs.update({ railGap: 24, autosaveMs: 1500, frame: false })
  assert.equal(history.length, 4)
  assert.ok(owners.has('conversation.input.overlay'))
  prefs.update({ observatory: false }); assert.ok(!owners.has('conversation.input.overlay'))
  prefs.update({ reasoning: false }); assert.ok(!owners.has(reasoning) && owners.has(palette))
  prefs.update({ palette: false }); assert.deepEqual([...owners], ['shell.overlay'])
  prefs.update({ reasoning: true, palette: true, observatory: true }); assert.equal(owners.size, 4)
  for (const dispose of releases.reverse()) dispose()
  prefs.update({ reasoning: false, palette: false }); prefs.update(DESK_DEFAULTS)
  assert.equal(owners.size, 0); assert.equal(history.length, 7)
})

test('settings use a complete bilingual label set and native theme tokens', () => {
  assert.deepEqual(Object.keys(SETTINGS_TEXT.en).sort(), Object.keys(SETTINGS_TEXT.zh).sort())
  assert.doesNotMatch(SETTINGS_CSS, /#[a-f\d]{3,8}|rgba?\(|font-family|position:fixed/iu)
  assert.match(SETTINGS_CSS, /:focus-visible/)
  assert.match(SETTINGS_CSS, /@container/)
})
