import { denLocate } from '../den-controller.mjs'
import { denActiveFileSheet, denFileSheets } from '../den-state.mjs'

export function createDeskDialog(React, { store, actions }, { button }) {
  const { createElement: h, useRef, useState, useLayoutEffect } = React
  return function Dialog({ detail, state, t, onDeskDeleted }) {
    const ref = useRef(null)
    const original = state.desks.find(item => item.id === detail.id)
    const otherDesks = state.desks.filter(desk => desk.id !== (detail.kind === 'moveBoard' ? denLocate(state, detail.id)?.desk.id : detail.id))
    const [name, setName] = useState(detail.kind === 'renameDesk' ? original?.name ?? '' : '')
    const [destination, setDestination] = useState(otherDesks[0]?.id ?? '')
    const [bad, setBad] = useState(false)
    const fileDialog = ['closeFile', 'reloadFile'].includes(detail.kind)
    const fileBoard = fileDialog ? denLocate(state, detail.id)?.board : null
    const closeGroup = detail.kind === 'closeFile' && !detail.sheetId
      && (denFileSheets(fileBoard).length > 1 || fileBoard?.kind === 'web')
    const namedFile = !closeGroup ? (detail.sheetId
      ? denFileSheets(fileBoard).find(sheet => sheet.id === detail.sheetId)?.file.name
      : denActiveFileSheet(fileBoard)?.file.name) : null
    const title = t(detail.kind === 'reloadFile' ? 'fileDiscardReload' : closeGroup ? 'closeFileGroup' : detail.kind)
      + (namedFile || (original && ['renameDesk', 'deleteDesk'].includes(detail.kind)) ? ' · ' + (namedFile ?? original.name) : '')
    useLayoutEffect(() => {
      const node = ref.current
      try { if (!node.open) node.showModal() } catch { actions.dismiss() }
      return () => { if (node.open) node.close() }
    }, [])
    const submit = async event => {
      event.preventDefault()
      try {
        const dialog = ref.current
        const focused = dialog?.contains(dialog.ownerDocument.activeElement)
        const ok = detail.kind === 'addDesk' ? actions.addDesk(name)
          : detail.kind === 'renameDesk' ? store.renameDesk(detail.id, name)
          : detail.kind === 'deleteDesk' ? actions.deleteDesk(detail.id, destination)
          : detail.kind === 'moveBoard' ? actions.moveBoard(detail.id, destination)
          : detail.kind === 'closeFile' ? (detail.sheetId ? actions.closeFileSheet(detail.id, detail.sheetId, true) : actions.closeFileBoard(detail.id, true))
          : detail.kind === 'reloadFile' ? await actions.reloadFileSheet(detail.id, detail.sheetId, true) : false
        if (actions.modal.getSnapshot() !== detail) return
        if (ok) {
          actions.dismiss()
          if (focused && detail.kind === 'deleteDesk') onDeskDeleted()
        } else setBad(true)
      } catch { setBad(true) }
    }
    const labeled = (label, node) => h('label', null, t(label), node)
    const grid = fileDialog ? null : ['addDesk', 'renameDesk'].includes(detail.kind) ? labeled('name', h('input', { autoFocus: true, className: 'kden-dialog-input', value: name, onChange: e => setName(e.target.value) }))
      : (detail.kind !== 'deleteDesk' || original?.boards.length) ? labeled('destination', h('select', { value: destination, onChange: e => setDestination(e.target.value) },
        otherDesks.map(desk => h('option', { key: desk.id, value: desk.id }, desk.name)))) : null
    const disabled = (detail.kind === 'moveBoard' && !destination) || (detail.kind === 'deleteDesk' && (state.desks.length <= 1 || original?.boards.length && !destination))
    return h('dialog', { ref, className: 'kden-dialog', 'aria-label': title, onCancel: e => { e.preventDefault(); actions.dismiss() } },
      h('h2', null, title),
      h('form', { onSubmit: submit }, grid,
        bad ? h('span', { className: 'kden-status', role: 'alert' }, t('failed')) : null,
        h('div', { className: 'kden-dialog-actions' }, button(t('cancel'), t('cancel'), () => actions.dismiss()),
            h('button', { type: 'submit', disabled, className: 'kden-btn kden-primary' }, t(fileDialog ? 'fileDiscard' : detail.kind === 'deleteDesk' ? 'deleteDesk' : 'save')))))
  }
}
