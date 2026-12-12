import { DEN_DIRECTORY_EN, DEN_DIRECTORY_ZH } from '../den-directory-view.mjs'
import { DEN_FILE_EN, DEN_FILE_ZH } from '../den-file-view.mjs'
import { DEN_LAUNCHER_TEXT } from '../den-launcher-view.mjs'
import { DEN_NOTE_SETTINGS_I18N } from '../den-note-settings.mjs'
import { DEN_PDF_I18N } from '../den-pdf-view.mjs'
import { DEN_EN, DEN_ZH } from '../den-ui.mjs'
import { SETTINGS_TEXT } from '../settings/text.mjs'
import { MEMORY_TEXT } from '../memory-ui/index.mjs'
import { DEN_WEB_EN, DEN_WEB_ZH } from '../den-web.mjs'

const DEN_LOCALE = 'koishi-den'

export function registerDeskLocale(ctx) {
  ctx.effect(() => ctx.locale.register(DEN_LOCALE, {
    zh: { ...DEN_ZH, ...DEN_WEB_ZH, ...DEN_LAUNCHER_TEXT.zh, ...DEN_FILE_ZH, ...DEN_PDF_I18N.zh, ...DEN_NOTE_SETTINGS_I18N.zh, ...DEN_DIRECTORY_ZH, ...SETTINGS_TEXT.zh, ...MEMORY_TEXT.zh },
    en: { ...DEN_EN, ...DEN_WEB_EN, ...DEN_LAUNCHER_TEXT.en, ...DEN_FILE_EN, ...DEN_PDF_I18N.en, ...DEN_NOTE_SETTINGS_I18N.en, ...DEN_DIRECTORY_EN, ...SETTINGS_TEXT.en, ...MEMORY_TEXT.en },
  }))
  return { locale: () => ctx.locale.getLocale()?.active === 'zh' ? 'zh' : 'en', t: ctx.locale.bind(DEN_LOCALE) }
}

export function registerDeskSlots(slots, { React, DEN_TERMINAL_CSS }, {
  Workspace, EmbeddedSession, BlankSessionDock, Settings, MemorySwitch, WebSurface, QuickOpen, TerminalBody,
}) {
  slots.inject('conversation.input.left', () => slots.register({ name: 'conversation.input.left',
    id: 'koishi-desk-memory', order: 40, locale: DEN_LOCALE }, MemorySwitch))
  slots.inject('plugins.bundle.config', () => slots.register({ name: 'plugins.bundle.config', key: '@koishi/dsh-desk', locale: DEN_LOCALE },
    props => props.view === 'page' ? React.createElement(Settings, { t: props.t }) : null))
  // The root-scoped conversation panel endures Session selection changes;
  // the nested main.conversation would remount the whole Desk.
  slots.inject('main', () => slots.register({ name: 'main', key: 'conversation', priority: -20,
    locale: DEN_LOCALE, children: {
      'koishi.den.session': { kind: 'single', scope: 'session' },
      'koishi.den.session.header.animations': { kind: 'list', scope: 'session' },
      'koishi.den.session.overlay': { kind: 'list', scope: 'session' },
    } }, Workspace))
  slots.inject('koishi.den.session', () => slots.register({ name: 'koishi.den.session', locale: DEN_LOCALE }, EmbeddedSession))
  slots.inject('conversation.input.dock', () => slots.register({ name: 'conversation.input.dock',
    id: 'koishi-den-blank-session-controls', order: -20, locale: DEN_LOCALE }, BlankSessionDock))
  const WebLayer = props => React.createElement(WebSurface, { hidden: props.usePanelInfo(info => info.activePanelId !== null), t: props.t })
  const TerminalSkin = () => React.createElement('style', null, DEN_TERMINAL_CSS)
  slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'koishi-den-web', order: -90, locale: DEN_LOCALE }, WebLayer))
  slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'koishi-session-quick-open', order: 30, locale: DEN_LOCALE }, QuickOpen))
  if (TerminalBody) slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'koishi-den-terminal-style', order: -91 }, TerminalSkin))
}
