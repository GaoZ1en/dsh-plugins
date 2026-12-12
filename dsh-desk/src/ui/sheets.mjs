import { denFileSheets } from '../den-state.mjs'
import { denSheetCoreId } from '../den-web.mjs'

export const webSheetLabel = (sheet, tabs, t) => tabs?.get(denSheetCoreId(sheet))?.title || sheet?.title || t('denWebNew')

export function createSheetControls(React, { actions, FileView, DeskContextMenu }, { icon, icons }) {
  const { createElement: h, useState, useLayoutEffect } = React
  return function SheetControls({ board, fileSheet, webTabs, visible, t }) {
    const menuId = React.useId()
    const [request, setRequest] = useState(null)
    const pages = board.kind === 'web' ? board.sheets : []
    const files = denFileSheets(board)
    const page = pages.find(item => item.id === board.sheetId)
    const mixed = pages.length > 0 && files.length > 0
    const entries = [
      ...pages.map(item => ({ id: item.id, key: `web:${item.id}`, name: webSheetLabel(item, webTabs, t), type: t('web') })),
      ...files.map(item => ({ id: item.id, key: `file:${item.id}`, name: item.file.name, type: item.file.type === 'pdf' ? 'PDF' : 'Markdown' })),
    ]
    const activeKey = fileSheet ? `file:${fileSheet.id}` : `web:${page?.id}`
    const activeEntry = entries.find(item => item.key === activeKey)
    const totals = new Map(), ordinals = new Map()
    const labelOf = item => mixed ? `${item.name} · ${item.type}` : item.name
    for (const item of entries) {
      const label = labelOf(item)
      totals.set(label, (totals.get(label) ?? 0) + 1)
    }
    const options = entries.map(item => {
      const label = labelOf(item), ordinal = (ordinals.get(label) ?? 0) + 1
      ordinals.set(label, ordinal)
      return h('option', { key: item.key, value: item.key }, totals.get(label) > 1 ? `${label} · ${ordinal}` : label)
    })
    const open = visible && request?.key === activeKey
    useLayoutEffect(() => { setRequest(null) }, [activeKey, visible])
    const items = [
      ...(pages.length ? [{ key: 'add-web', label: t('denWebNew'), run: () => actions.openSheet(board.id) }]
        : [{ key: 'add-web', label: t('addWebSheet'), run: () => actions.openWebEntry(board.id) }]),
      ...(FileView ? [{ key: 'add-file', label: t('addFileSheet'), run: () => actions.openFileEntry(board.id) }] : []),
      ...(fileSheet && entries.length > 1 ? [{ key: 'close-file', label: t('closeFileSheet'), run: () => actions.closeFileSheet(board.id, fileSheet.id) }]
        : !fileSheet && page ? [{ key: 'close-web', label: t('denWebClose'), disabled: Boolean(page.pinId), run: () => actions.closeSheet(board.id, page.id) }] : []),
    ]
    return h(React.Fragment, null,
      entries.length > 1 ? h('select', {
        className: 'den-web-select kden-sheet-picker kden-sheet-control',
        'aria-label': t('sheetPicker'), title: activeEntry && labelOf(activeEntry), value: activeKey,
        onChange: event => {
          const item = entries.find(entry => entry.key === event.currentTarget.value)
          if (!item) return
          if (item.key.startsWith('file:')) actions.selectFileSheet(board.id, item.id)
          else actions.selectSheet(board.id, item.id)
        },
      }, options) : null,
      h('button', { type: 'button', className: 'den-web-button kden-sheet-control', 'aria-label': t('sheetMenu'), title: t('sheetMenu'),
        'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? menuId : undefined,
        onClick: event => setRequest(open ? null : { key: activeKey, trigger: event.currentTarget }),
      }, icon(icons.more)),
      open ? h(DeskContextMenu, { id: menuId, label: t('sheetMenu'), request, dismiss: () => setRequest(null), items }) : null)
  }
}
