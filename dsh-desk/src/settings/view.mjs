import { DESK_DEFAULTS, LAYOUT_LIMITS, SAVE_DELAYS } from '../preferences.mjs'
import { WEB_ENGINE_CHOICES } from '../den-web.mjs'
import { SETTINGS_CSS } from './styles.mjs'

const sections = ['settingsLayout', 'settingsLook', 'settingsWeb', 'settingsEditor']
const layout = ['boardWidth', 'railGap', 'widthStep']
const appearance = ['palette', 'frame', 'reasoning', 'observatory', 'starfield']
const editor = ['autosaveMs', 'completion']

export function createDeskSettings(React, { deskPrefs, web, PinForm, SnippetConfig }) {
  const { createElement: h, useState, useSyncExternalStore } = React
  const button = (label, onClick, props) => h('button', { type: 'button', className: 'kden-pref-btn', onClick, ...props }, label)
  const row = (label, control) => h('label', { className: 'kden-pref-row' }, h('span', null, label), control)
  const toggle = (label, checked, set) => row(label, h('button', {
    type: 'button', className: 'kden-pref-toggle', role: 'switch', 'aria-label': label, 'aria-checked': checked,
    onClick: () => set(!checked),
  }))
  const select = (label, value, choices, set) => row(label, h('select', {
    value, 'aria-label': label, onChange: e => set(e.target.value),
  }, choices.map(([id, title]) => h('option', { key: id, value: id }, title))))

  // Share the web board's controller and form. Editing a homepage never opens
  // a carrier and the existing URL policy runs before any change is persisted.
  function Browsing({ t, commit, footer }) {
    const { preferences, tabs, storageError } = useSyncExternalStore(web.subscribe, web.getSnapshot)
    const pins = tabs.filter(tab => tab.pinned)
    const [editing, edit] = useState(null)
    const [pinError, setError] = useState('')
    const close = () => { edit(null); setError('') }
    const currentPin = editing && pins.find(pin => pin.id === editing.id)
    React.useEffect(() => { if (editing && !currentPin) close() }, [editing, currentPin])
    function save(input) {
      const live = web.getSnapshot().tabs.find(tab => tab.id === editing.id && tab.pinned)
      if (!live || live.title !== editing.title || live.startUrl !== editing.startUrl) { setError(t('settingsPinChanged')); return }
      try { web.updatePinned(editing.id, input); close() }
      catch (error) { setError(error.message || t('denWebInvalidUrl')) }
    }
    return h(React.Fragment, null,
      select(t('denWebSearch'), preferences.searchEngine, WEB_ENGINE_CHOICES,
        value => commit(() => web.setSearchEngine(value))),
      toggle(t('denWebBar'), preferences.toolbarAutoHide, value => commit(() => web.setToolbarAutoHide(value))),
      footer(() => web.resetPreferences(), storageError),
      pins.length ? h('div', { className: 'kden-pref-pins' }, h('h3', null, t('settingsPins')),
        pins.map(pin => h('div', { key: pin.id, className: 'kden-pref-pin' },
          editing?.id === pin.id ? h(React.Fragment, null,
            h(PinForm, { active: editing, onSave: save, onCancel: close, t }),
            pinError && !storageError ? h('span', { role: 'alert' }, pinError) : null)
            : h('div', { className: 'kden-pref-row' }, h('span', { title: pin.title }, pin.title),
              button(t('denWebEditPin'), () => edit({ id: pin.id, title: pin.title, startUrl: pin.startUrl }), {
                disabled: !!editing, 'aria-label': `${t('denWebEditPin')} · ${pin.title}`,
              }))))) : null)
  }

  return function DeskSettings({ t }) {
    const prefs = useSyncExternalStore(deskPrefs.subscribe, deskPrefs.getSnapshot)
    const [current, setCurrent] = useState(sections[0])
    const [visited, setVisited] = useState({})
    const [notice, setNotice] = useState('')
    React.useEffect(() => {
      if (notice !== 'settingsSaved') return
      const timer = setTimeout(() => setNotice(''), 1800)
      return () => clearTimeout(timer)
    }, [notice])
    const activate = key => {
      setVisited(previous => ({ ...previous, [key]: true }))
      setNotice('')
      setCurrent(key)
    }
    function commit(save) {
      try { save(); setNotice('settingsSaved') }
      catch (error) { setNotice(error?.message === 'settingsInvalid' ? 'settingsBroken' : 'settingsFailed') }
    }
    const set = key => value => commit(() => deskPrefs.update({ [key]: value }))
    const reset = keys => () => deskPrefs.update(Object.fromEntries(keys.map(key => [key, DESK_DEFAULTS[key]])))
    const footer = (restore, error) => h('div', { className: 'kden-pref-foot' },
      error || notice ? h('span', { role: error || notice !== 'settingsSaved' ? 'alert' : 'status' }, error || t(notice)) : null,
      notice === 'settingsBroken' ? button(t('settingsRepair'), () => commit(deskPrefs.repair))
        : button(t('settingsReset'), () => commit(restore)))
    const slider = (key, label, unit) => {
      const [min, max] = LAYOUT_LIMITS[key]
      const value = prefs[key]
      return row(t(label), h('span', { className: 'kden-pref-range' },
        h('input', { type: 'range', min, max, step: 1, value, 'aria-label': t(label), 'aria-valuetext': value + unit,
          onChange: e => set(key)(Number(e.target.value)) }), h('output', null, value + unit)))
    }
    // Visit lazily, then hide rather than unmount: changing sections must not
    // discard an in-progress rule, imported profile or pinned page edit.
    const panel = (key, ...content) => h('section', { className: 'kden-pref-panel', 'aria-label': t(key), hidden: current !== key }, ...content)
    return h('div', { className: 'kden-settings' }, h('style', null, SETTINGS_CSS),
      h('nav', { className: 'kden-pref-nav', 'aria-label': t('deskSettings') }, sections.map(key =>
        button(t(key), () => activate(key), { key, 'aria-pressed': current === key }))),
      panel('settingsLayout', slider('boardWidth', 'settingsWidth', '%'), slider('railGap', 'settingsGap', ' px'),
        slider('widthStep', 'settingsStep', '%'), footer(reset(layout))),
      panel('settingsLook', select(t('settingsPalette'), prefs.palette ? 'desk' : 'native',
        [['desk', t('settingsBlue')], ['native', t('settingsNative')]], value => set('palette')(value === 'desk')),
      toggle(t('settingsFrame'), prefs.frame, set('frame')),
      toggle(t('settingsReasoning'), prefs.reasoning, set('reasoning')),
      toggle(t('settingsObservatory'), prefs.observatory, set('observatory')),
      toggle(t('settingsStarfield'), prefs.starfield, set('starfield')), footer(reset(appearance))),
      panel('settingsWeb', visited.settingsWeb ? h(Browsing, { t, commit, footer }) : null),
      panel('settingsEditor', select(t('settingsSaveDelay'), prefs.autosaveMs, SAVE_DELAYS.map(ms => [ms, `${ms} ms`]),
        value => set('autosaveMs')(Number(value))),
      toggle(t('settingsCompletion'), prefs.completion, set('completion')), footer(reset(editor)),
      visited.settingsEditor ? h(SnippetConfig, { t, embedded: true }) : null))
  }
}
