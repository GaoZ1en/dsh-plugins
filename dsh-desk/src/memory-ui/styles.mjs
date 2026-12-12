export const MEMORY_CSS = `
.kden-mem{min-width:0;overflow-wrap:anywhere}
.kden-mem :is(.kden-mem-line,.kden-mem-actions){display:flex;flex-wrap:wrap;align-items:center;min-width:0;gap:5px 8px}
.kden-mem .kden-mem-line{justify-content:space-between;padding-block:6px}
.kden-mem .kden-mem-actions{gap:4px}
.kden-mem .kden-mem-scopes{padding-top:10px}
.kden-mem :is(input,select,textarea){appearance:auto;box-sizing:border-box;min-height:28px;min-width:0;max-width:100%;font:inherit;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:3px 7px}
.kden-mem .kden-mem-search{display:flex;gap:6px;align-items:center;white-space:nowrap;min-width:0;flex:1 1 124px}
.kden-mem-search input{width:100%}
.kden-mem textarea{display:block;width:100%;padding:7px 9px;resize:vertical;min-height:74px;line-height:1.55}
.kden-mem .kden-mem-session select{flex:1 1 136px;text-overflow:ellipsis}
.kden-mem .kden-mem-meta,.kden-mem .kden-mem-msg{font-size:12px;color:var(--dsw-alias-label-secondary)}
.kden-mem .kden-mem-msg{padding:5px 0}
.kden-mem .kden-mem-msg:empty{display:none}
.kden-mem .kden-mem-primary{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.kden-mem :is([role=alert],.kden-mem-remove,.kden-mem-remove:hover:not(:disabled)){color:var(--dsw-alias-state-error-primary)}
.kden-mem .kden-mem-record{min-width:0;border-top:1px solid var(--dsw-alias-border-l1);padding-block:3px}
.kden-mem .kden-mem-preview{appearance:none;display:block;min-width:0;width:100%;box-sizing:border-box;cursor:pointer;background:transparent;border:none;color:inherit;padding:6px;border-radius:6px;text-align:start;font:inherit;overflow-wrap:anywhere}
.kden-mem .kden-mem-preview:hover{background:var(--dsw-alias-interactive-bg-hover)}
.kden-mem .kden-mem-preview>.kden-mem-line{padding:0 0 4px;gap:2px 8px}
.kden-mem .kden-mem-copy,.kden-mem .kden-mem-quote{display:block;white-space:pre-wrap;word-break:break-word;user-select:text}
.kden-mem .kden-mem-preview[aria-expanded=false] .kden-mem-copy{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.kden-mem .kden-mem-chevron{display:inline-block;width:5px;height:5px;border:solid currentColor;border-width:0 1px 1px 0;transform:translateY(-1px) rotate(-45deg);margin-inline:0 7px}
.kden-mem [aria-expanded=true] .kden-mem-chevron{transform:translateY(-2px) rotate(45deg)}
.kden-mem .kden-mem-source{padding:4px 6px;min-width:0}
.kden-mem .kden-mem-quote{margin:5px 0 0;padding-inline-start:9px;border-inline-start:2px solid var(--dsw-alias-border-l2);max-height:10em;overflow:auto}
.kden-mem .kden-mem-kind{font-weight:600}
.kden-mem .kden-mem-status{color:var(--dsw-alias-brand-primary)}
.kden-mem .kden-mem-edit{border-top:1px solid var(--dsw-alias-border-l1);margin-top:4px;padding-top:3px;min-width:0}
.kden-mem .kden-mem-body{display:block}
.kden-mem .kden-mem-count{font-variant-numeric:tabular-nums}
.kden-mem .kden-mem-end{justify-content:flex-end;padding-top:4px}
@container (max-width:390px){.kden-mem .kden-mem-line{gap:5px}.kden-mem .kden-mem-filter select{flex:1 1 105px}.kden-mem .kden-mem-actions{gap:2px}}
`
