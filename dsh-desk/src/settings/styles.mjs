export const SETTINGS_CSS = `
.kden-settings{container-type:inline-size;min-width:0;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.45}
.kden-pref-nav{display:flex;flex-wrap:wrap;gap:4px;padding-block:4px 9px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-pref-btn,.kden-pref-pin button{appearance:none;font:inherit;border:none;border-radius:6px;padding:5px 9px;min-height:28px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary)}
.kden-pref-btn:hover:not(:disabled),.kden-pref-pin button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-pref-btn[aria-pressed=true],.kden-pref-pin button[type=submit]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);font-weight:600}
.kden-pref-btn:disabled,.kden-pref-pin button:disabled{cursor:default;opacity:.55}
.kden-settings :is(input,select,button,textarea):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.kden-pref-panel{min-width:0;padding-block:5px 10px}
.kden-pref-panel[hidden]{display:none}
.kden-pref-row,.kden-pref-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;padding-block:10px;min-width:0}
.kden-pref-row{min-height:30px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-pref-row>span{min-width:0;overflow-wrap:anywhere}
.kden-pref-row select,.kden-pref-pin input{appearance:auto;box-sizing:border-box;min-height:28px;max-width:100%;font:inherit;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:3px 7px}
.kden-pref-range{display:flex;align-items:center;justify-content:flex-end;width:min(100%,230px);gap:10px}
.kden-pref-range input{min-width:0;flex:1;accent-color:var(--dsw-alias-brand-primary);margin:0;cursor:pointer}
.kden-pref-range output{min-width:4em;text-align:end;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
.kden-pref-toggle{appearance:none;border:0;display:inline-flex;align-items:center;flex:none;width:32px;height:19px;padding:2px;border-radius:10px;cursor:pointer;background:var(--dsw-alias-label-tertiary)}
.kden-pref-toggle[aria-checked=true]{justify-content:flex-end;background:var(--dsw-alias-brand-primary)}
.kden-pref-toggle::before{content:'';width:15px;height:15px;border-radius:50%;background:var(--dsw-alias-bg-base)}
.kden-pref-foot{font-size:12px;color:var(--dsw-alias-label-secondary);padding-block:6px}
.kden-pref-foot [role=alert],.kden-pref-pin [role=alert]{color:var(--dsw-alias-state-error-primary)}
.kden-pref-foot button{margin-inline-start:auto}
.kden-pref-pins{margin-block-start:8px;min-width:0}
.kden-pref-pins h3{font-size:14px;font-weight:600;margin:0 0 6px}
.kden-pref-pin form{display:flex;align-items:flex-end;gap:6px;flex-wrap:wrap;padding-block:8px}
.kden-pref-pin form label{display:grid;gap:4px;min-width:0;flex:1 1 125px;color:var(--dsw-alias-label-secondary)}
.kden-pref-pin form label+label{flex:2 1 210px}
.kden-pref-pin form input{width:100%;min-width:0}
.kden-pref-pin .kden-pref-row>span{flex:1;min-width:4em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-settings .kden-math-settings{padding:8px 0 0}
@container (max-width:390px){.kden-pref-range{width:100%}.kden-pref-nav{gap:2px}.kden-pref-btn{padding-inline:6px}.kden-pref-row{gap:6px}}
`
