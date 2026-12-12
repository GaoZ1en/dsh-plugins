export function createDeskControls(React) {
  const { createElement: h, Component } = React
  const icon = (d, size = 15) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d }))
  const icons = { left: 'M10 3 5 8l5 5', right: 'm6 3 5 5-5 5', plus: 'M8 3v10M3 8h10', close: 'm4 4 8 8m0-8-8 8',
    search: 'M10.5 6.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-1 3 4 4', sidebar: 'M2 3h12v10H2zm4 0v10', more: 'M4 8h.1M8 8h.1M12 8h.1',
    desk: 'M2 3.5h12v7H2zm4 9h4m-2-2v2', file: 'M4 2.5h5l3 3v8H4zm5 0v3h3', session: 'M3 3.5h10v7H7l-3 2v-2H3z', web: 'M2.5 4h11v8h-11zm0 2.5h11M4 5.3h.1', terminal: 'M2.5 3.5h11v9h-11zM5 6l2 2-2 2m3 0h3',
    folder: 'M2 4.5h4l1.5 1.5H14v6.5H2z', preset: 'M8 2.5 13 5.3v5.4L8 13.5l-5-2.8V5.3zM5.5 8h5M8 5.5v5', down: 'm4 6 4 4 4-4' }
  const button = (text, label, run, opts = {}) => h('button', { type: 'button', className: 'kden-btn', title: label, 'aria-label': label, onClick: run, ...opts }, text)
  const glyph = (key, label, run, opts) => button(icon(icons[key]), label, run, opts)

  class PaneBoundary extends Component {
    state = { failed: false }
    static getDerivedStateFromError() { return { failed: true } }
    componentDidCatch(error) {
      console.error(this.props.onFailure ? 'koishi-desk: Desk dialog failed' : 'koishi-desk: Desk board failed', error)
      this.props.onFailure?.()
    }
    render() {
      if (this.state.failed) return this.props.onFailure ? null : h('div', { className: 'kden-empty', role: 'alert' }, this.props.t('failed'),
        button(this.props.t('retry'), this.props.t('retry'), () => this.setState({ failed: false })))
      return this.props.children
    }
  }

  return { icon, icons, button, glyph, PaneBoundary }
}
