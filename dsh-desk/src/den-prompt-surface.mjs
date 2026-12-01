// Desk's launcher geometry in an anchored, non-modal surface: one toolbar,
// one scroll owner. No backdrop, card grid, nested popovers, or global styles.
export const DEN_PROMPT_SURFACE_CSS = `
.kden-prompt-pop{box-sizing:border-box;z-index:1200;display:flex;flex-direction:column;overflow:hidden;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);box-shadow:0 12px 30px -12px color-mix(in srgb,var(--dsw-static-neutral-850) 48%,transparent);font:inherit;font-size:13px;line-height:1.45;-webkit-app-region:no-drag;container-type:inline-size}
.kden-prompt-pop *{box-sizing:border-box}.kden-prompt-pop [hidden]{display:none}
.kden-prompt-bar{flex:none;display:flex;align-items:center;gap:6px;min-width:0;min-height:44px;padding:5px 8px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-prompt-title{flex:1;min-width:0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:13px;font-weight:600;margin:0 1px}
.kden-prompt-search{flex:1;min-width:0;display:flex;align-items:center;gap:7px;margin-inline-start:5px;color:var(--dsw-alias-label-secondary)}
.kden-prompt-search svg,.kden-prompt-icon{flex:none}.kden-prompt-search span{white-space:nowrap;font-size:12px}.kden-prompt-search input{flex:1;width:0;min-width:1em;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;height:30px;padding:0}
.kden-prompt-bar:has(.kden-prompt-search:focus-within){border-bottom-color:var(--dsw-alias-border-l2)}.kden-prompt-search:focus-within svg{color:var(--dsw-alias-brand-primary)}
.kden-prompt-content{flex:0 1 auto;min-height:0;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}.kden-prompt-status{margin:0;padding:14px 15px;color:var(--dsw-alias-label-secondary);font-size:12px}.kden-prompt-alert{padding:7px 12px;color:var(--dsw-alias-state-error-primary);font-size:12px}
.kden-prompt-icons,.kden-prompt-pop .kden-prompt-mini{display:inline-flex;align-items:center;justify-content:center;flex:none}.kden-prompt-pop .kden-prompt-mini{height:28px;min-width:28px;min-height:28px;padding:4px;border-radius:6px}
.kden-prompt-nav,.kden-prompt-library,.kden-prompt-history{padding:5px}.kden-prompt-cap{margin:5px 8px 4px;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500}
.kden-prompt-entry{display:flex;align-items:center;gap:1px;border-radius:7px;padding-inline-end:3px}.kden-prompt-entry:is(:hover,:focus-within),.kden-prompt-entry[data-selected=true]{background:var(--dsw-alias-interactive-bg-hover)}
.kden-prompt-pop .kden-prompt-pick,.kden-prompt-pop .kden-prompt-command{display:flex;justify-content:flex-start;align-items:center;gap:9px;min-width:0;max-width:100%;min-height:34px;text-align:start;font-size:13px;line-height:1.35;padding:6px 8px;border:0;color:var(--dsw-alias-label-primary)}
.kden-prompt-pop .kden-prompt-pick{flex:1;align-self:stretch;background:transparent}.kden-prompt-name,.kden-prompt-excerpt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kden-prompt-name{display:block;font-weight:550}.kden-prompt-copy{display:grid;flex:1;min-width:0;gap:2px}.kden-prompt-previewline{position:sticky;bottom:0;border-top:1px solid var(--dsw-alias-border-l1);padding:8px 13px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-overlay);font-size:12px;pointer-events:none}.kden-prompt-pop svg{flex:none}.kden-prompt-pop .kden-prompt-command{width:100%}.kden-prompt-command>span{min-width:0;text-overflow:ellipsis;overflow:hidden}.kden-prompt-command svg,.kden-prompt-pick svg{color:var(--dsw-alias-label-secondary)}.kden-prompt-command.kden-danger,.kden-prompt-command.kden-danger svg{color:var(--dsw-alias-state-error-primary)}
.kden-prompt-rule{border:0;border-top:1px solid var(--dsw-alias-border-l1);margin:4px 5px}.kden-prompt-footer{position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay)}.kden-prompt-footer small{color:var(--dsw-alias-label-secondary)}
.kden-prompt-history label{display:flex;align-items:flex-start;gap:9px;padding:8px;border-radius:6px;cursor:pointer}.kden-prompt-history label:is(:hover,:focus-within),.kden-prompt-history label:has(:checked){background:var(--dsw-alias-interactive-bg-hover)}.kden-prompt-history input{flex:none;margin:3px 0;accent-color:var(--dsw-alias-brand-primary)}.kden-prompt-history span{white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.kden-prompt-announce{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(hover:hover) and (pointer:fine){.kden-prompt-entry:not(:hover):not(:focus-within) .kden-prompt-manage{opacity:0}.kden-prompt-entry[data-selected=true] .kden-prompt-manage:focus-visible{opacity:1}}
@container(max-width:280px){.kden-prompt-bar{gap:2px;padding-inline:4px}.kden-prompt-search{gap:5px}.kden-prompt-pick svg{display:none}.kden-prompt-pop .kden-prompt-pick{padding-inline:6px}.kden-prompt-footer{flex-wrap:wrap}}
`
const denPromptPaths = {
  bookmark:'M4 2.5h8v11l-4-2.8-4 2.8z', search:'M10.5 6.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 4 4',
  plus:'M8 3v10M3 8h10', close:'m4 4 8 8m0-8-8 8', back:'m10 3-5 5 5 5', next:'m6 4 4 4-4 4',
  more:'M3 8h.5M7.75 8h.5M12.5 8h.5', file:'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
  draft:'M3 3.5h10m-10 4h7m-7 4h5', chat:'M2.5 3.5h11v7h-6l-3.5 2.5v-2.5H2.5z',
  edit:'m3 10 7.5-7.5 3 3L6 13l-3.5.5z',pin:'m6 2 6 3-2 1-1 3 .5 2-6-3 2-1 1-3zM6 9l-3 4',
  trash:'M3 4.5h10M6 4V2.5h4V4M4.3 5l.6 8h6.2l.6-8', note:'M3 2.5h9v11H3zM5 5.5h5m-5 3h4',
}
export function denPromptIcon(h,name,size=15){return h('svg',{width:size,height:size,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:name==='more'?2:1.4,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:denPromptPaths[name]}))}
export function denPromptExcerpt(item){
  // A bounded, text-only index card, not another render of the template language.
  const fields=new Set((item.fields??[]).map(f=>f.name))
  const text=item.body.slice(0,500).replace(/\{\{([?/]?)([^{}\n]{1,64})\}\}/gu,(raw,mark,name)=>fields.has(name)?mark?'':`〈${name}〉`:raw).replace(/\s+/gu,' ').trim()
  return text && text!==item.title.trim() ? text : ''
}
