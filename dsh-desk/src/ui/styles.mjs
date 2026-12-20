export const DEN_STYLE = `
.kden{width:100%;height:100%;flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;position:relative;container-type:inline-size}
.kden-top{box-sizing:border-box;display:flex;flex:0 0 47px;min-width:0;align-items:center;gap:10px;padding:0 14px;padding-inline-start:max(14px,var(--dsh-frame-leading-clearance,0px));border-bottom:1px solid var(--dsw-alias-border-l1);user-select:none;-webkit-app-region:drag}
.kden-top-group{display:flex;align-items:center;gap:3px;min-width:0;-webkit-app-region:no-drag}
.kden-top-fill{flex:1;min-width:4px;-webkit-app-region:drag}
.kden-top-notice{display:flex;align-items:center;gap:4px;-webkit-app-region:no-drag}
.kden-top-notice .kden-btn{flex:none}
.kden-top-notice .kden-status{min-width:0}
.kden-desk-add{flex:none}
[data-platform=darwin] [data-sidebar-collapsed] .kden-sidebar-control{display:none}
.kden-btn,.kden-select,.kden-dialog input{box-sizing:border-box;min-height:30px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px}
.kden-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:30px;padding:2px 6px;cursor:pointer;white-space:nowrap}
.kden-btn:not(:disabled):hover,.kden-btn[aria-pressed=true],.kden-btn[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-btn:disabled{opacity:.42;cursor:default}
.kden-btn:focus-visible,.kden-select:focus-visible,.kden-resize:focus-visible,.kden-strip:focus-visible,.kden-dialog input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.kden-select,.kden-dialog input{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1);padding:3px 8px;max-width:100%}
.kden-tablist{min-width:0;display:flex;align-items:center;gap:3px;overflow:auto hidden;scrollbar-width:none}
.kden-tablist::-webkit-scrollbar{display:none}
.kden-tablist .kden-btn{position:relative;min-height:29px;min-width:0;flex:0 0 auto;text-overflow:ellipsis;overflow:hidden;display:block;padding-inline:10px}
.kden-desk-tabs .kden-btn{max-width:150px;cursor:grab;touch-action:pan-y}
.kden-desk-tabs[data-den-rail-dragging] .kden-btn{cursor:grabbing}
.kden-desk-tabs .kden-btn[data-den-rail-source]{opacity:.58}
.kden-desk-tabs .kden-btn[data-den-rail-drop=before]{box-shadow:inset 2px 0 var(--dsw-alias-brand-primary)}
.kden-desk-tabs .kden-btn[data-den-rail-drop=after]{box-shadow:inset -2px 0 var(--dsw-alias-brand-primary)}
.kden-desk-tabs .kden-btn[aria-selected=true]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.kden-view-tabs{flex:none;min-height:33px;padding-inline:10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-view-tabs .kden-btn{min-height:31px;border-radius:5px 5px 0 0}
.kden-view-tabs .kden-btn[aria-selected=true]{color:var(--dsw-alias-label-primary);font-weight:600;box-shadow:inset 0 -2px var(--dsw-alias-brand-primary)}
.kden-pin{color:var(--dsw-alias-brand-primary);display:inline-flex;align-items:center;font-size:12px}
.kden-primary{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600;padding-inline:10px}
.kden-primary:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsw-alias-interactive-bg-hover))}
.kden-strip{position:relative;isolation:isolate;display:flex;gap:var(--kden-rail-gap);overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;flex:1;min-height:0;padding-block:12px 10px}
/* The native viewport layers must not be trapped below the Desk's own rail. */
.kden[data-den-native-host]{container-type:normal}
.kden[data-den-native-host] .kden-strip{isolation:auto}
/* Tools is a board view switch, not the opening of the app's side column. */
.kden[data-den-native-host] [data-sidebar-right-placement='embedded'] > div > [data-dockkit-surface] > div
  > :is([data-dockkit-host='dock'],[data-dockkit-empty],[data-dockkit-divider]){transition:none}
.kden-top-size{flex:none;min-width:0;container-type:inline-size}
.kden-top-size>.kden-top{height:47px}
.kden-strip::before,.kden-strip::after{content:'';flex:none;pointer-events:none}.kden-strip::before{width:0;order:-1}.kden-strip::after{order:2147483647;width:0}
.kden-board{box-sizing:border-box;flex:0 0 var(--kden-board-w);display:flex;flex-direction:column;min-height:0;min-width:0;position:relative;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-base)}
.kden-board[hidden]{display:none}.kden-board[data-current=true]{border-color:var(--dsw-alias-border-l2)}
/* Outside the strip's scrollable range, inert, and still excluded from
   geometry/drop discovery by [hidden]. No web guest or editor is parked. */
.kden-board[hidden][data-den-parked]{display:flex;position:absolute;inset-block:12px 10px;left:-200%;width:var(--kden-board-w);overflow:clip;opacity:0;pointer-events:none}
.kden-board-head{height:37px;flex:none;display:flex;align-items:center;gap:3px;min-width:0;padding:0 7px 0 9px;border-radius:11px 11px 0 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.kden-board-kind{display:grid;place-items:center;flex:0 0 22px;color:var(--dsw-alias-label-tertiary)}
.kden-board[data-current=true] .kden-board-kind{color:var(--dsw-alias-brand-primary)}
.kden-board-title{flex:1;overflow:hidden;text-overflow:ellipsis;min-width:0;display:block;text-align:left;font-weight:600;color:var(--dsw-alias-label-primary);padding-inline-start:2px}
.kden-head-animations{display:flex;align-items:center;gap:3px;min-inline-size:0;max-inline-size:min(26%,174px);position:relative;-webkit-app-region:no-drag}
.kden-head-animations:empty{display:none}
.kden-board-body{flex:1;min-height:0;min-width:0;position:relative;display:flex;flex-direction:column;overflow:hidden;border-radius:0 0 11px 11px}
.kden-board-body>[data-conversation-content]{flex:1;min-height:0}
.kden-head-tools{display:flex;align-items:center;gap:2px;min-width:0;color:var(--dsw-alias-label-secondary)}
.kden-board-head:has(.kden-sheet-control){container-type:inline-size}
.kden-head-tools .kden-sheet-picker{font-size:12px;flex:none;min-width:48px;width:clamp(48px,21cqi,112px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-sheet-control{font-size:12px;-webkit-app-region:no-drag}
.kden-file-head-target{display:contents}
.kden-board-web-body{display:flex;flex:1;min-width:0;min-height:0}
.kden-board-web-body[hidden]{display:none}
.kden-strip{reading-flow:flex-visual}
.kden-board-title{cursor:grab;touch-action:pan-y;user-select:none}
.kden-strip[data-den-rail-dragging]{cursor:grabbing}
.kden-strip[data-den-rail-dragging] .kden-board-title{cursor:grabbing}
.kden-board[data-den-rail-source] .kden-board-head{background:var(--dsw-alias-interactive-bg-hover)}
.kden-board[data-den-rail-drop]::after{content:'';position:absolute;top:6px;bottom:6px;width:2px;background:var(--dsw-alias-brand-primary);border-radius:1px;pointer-events:none;z-index:3}
.kden-board[data-den-rail-drop=before]::after{left:calc(-1px - var(--kden-rail-gap) / 2)}
.kden-board[data-den-rail-drop=after]::after{right:calc(-1px - var(--kden-rail-gap) / 2)}
.kden-conversation-layer{position:relative;display:flex;flex:1 1 0;flex-direction:column;min-width:0;min-height:0}
.kden-conversation-layer>[data-conversation-content]{flex:1;min-height:0}
.kden-conversation-layer:has(>.kden-starfield){isolation:isolate}
.kden-starfield{position:absolute;inset:0 0 auto;width:100%;height:max(0px,calc(100% - 112px));pointer-events:none;user-select:none;z-index:-1;color:var(--dsw-alias-bg-base);mask-image:linear-gradient(transparent,#000 32px,#000 calc(100% - 56px),transparent)}
.kden-conversation-layer[data-den-native-tools]{visibility:hidden;pointer-events:none}
.kden-session-overlay{position:absolute;top:0;left:0;width:0;height:50%;overflow:clip;contain:paint;z-index:1;pointer-events:none}
.kden-board-meta{max-width:min(56%,280px);display:flex;align-items:center;gap:9px;min-width:0;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.kden-board-meta span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The setup row already names the preset while the blank Chat is displayed. */
.kden-board:has(.kden-conversation-layer:not([inert]) .kden-blank-controls) .kden-preset-name{display:none}
/* Match the native InputBar's padded root and centered card. The percentage
   in the embedded card's max-width resolves against the padded content box. */
.kden-blank-controls-inset{box-sizing:border-box;min-inline-size:0;padding-inline:var(--dsh-composer-side-clearance, 8px)}
.kden-blank-controls{display:flex;align-items:center;gap:4px;min-width:0;inline-size:100%;max-inline-size:var(--dsh-composer-card-max-width, 952px);margin-inline:auto}
.kden-blank-controls > .kden-btn{justify-content:flex-start;min-width:0;max-width:50%;white-space:nowrap}
.kden-blank-controls > .kden-btn:disabled{opacity:1;color:var(--dsw-alias-label-tertiary)}
.kden-blank-controls > .kden-btn[aria-disabled=true]{opacity:.6;cursor:default}
.kden-blank-controls > .kden-btn svg{flex:none}
.kden-blank-controls > .kden-btn span{overflow:hidden;text-overflow:ellipsis}
.kden-menu:not(.kden-choice-menu) .kden-btn[aria-checked=true]{color:var(--dsw-alias-label-primary);font-weight:600}
.kden-resize{position:absolute;z-index:2;top:29px;bottom:8px;right:max(-6px,calc(0px - var(--kden-rail-gap)));width:8px;cursor:col-resize;touch-action:none;border-radius:5px}
.kden-resize:hover,.kden-resize:focus-visible{background:var(--dsw-alias-border-l2)}
.kden-empty{display:flex;align-items:center;justify-content:center;gap:8px;align-self:stretch;min-width:0;flex:1;color:var(--dsw-alias-label-secondary);font-size:13px}
.kden-status{color:var(--dsw-alias-state-error-primary);font-size:12px;white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis}
.kden-menu,.kden-dialog{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);font:inherit;box-shadow:0 14px 40px -20px var(--dsw-static-neutral-850)}
.kden-menu{inset:auto;position:fixed;margin:0;width:min(158px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;padding:4px;border-radius:8px;-webkit-app-region:no-drag}
.kden-menu .kden-btn{display:block;text-align:start;width:100%;min-width:0;min-height:28px;overflow:hidden;text-overflow:ellipsis;padding-inline:8px}
.kden-menu.kden-choice-menu{width:max-content;min-width:min(144px,calc(100vw - 24px));max-width:min(360px,calc(100vw - 24px));overflow-x:hidden;padding:4px;border:0;border-radius:var(--dsw-radius-lg, 14px);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent)}
.kden-choice-menu .kden-btn{display:grid;grid-template-columns:minmax(0,1fr) 14px;align-items:center;gap:6px;min-height:34px;padding:6px 8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);border-radius:var(--dsw-radius-md, 8px)}
.kden-choice-menu .kden-choice-menu-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kden-choice-menu .kden-choice-menu-check{display:grid;place-items:center}
.kden-choice-menu .kden-btn[data-choice-divider]{margin-block-start:4px;border-block-start:1px solid var(--dsw-alias-border-l2);border-start-start-radius:0;border-start-end-radius:0}
.kden-choice-menu .kden-choice-menu-icon,.kden-choice-menu .kden-choice-menu-main{display:flex;align-items:center;gap:7px;min-width:0}
.kden-menu:not(:has(.kden-btn:hover)) .kden-btn:focus-visible{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kden-menu .kden-danger,.kden-dialog .kden-danger{color:var(--dsw-alias-state-error-primary)}
.kden-dialog{max-width:min(430px,calc(100vw - 28px));width:100%;padding:20px;border-radius:16px}
.kden-dialog::backdrop{background:var(--dsw-alias-bg-base);opacity:.4}
.kden-dialog h2{font-size:16px;font-weight:650;margin:0 0 16px}
.kden-dialog form,.kden-dialog label{display:grid;gap:12px}.kden-dialog label{font-size:12px;color:var(--dsw-alias-label-secondary)}.kden-dialog-input{width:100%;min-width:0}.kden-dialog input,.kden-dialog select{height:34px;color:var(--dsw-alias-label-primary)}
.kden-dialog-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px}.kden-dialog-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;margin-bottom:15px;padding:3px;border-radius:9px;background:var(--dsw-alias-bg-layer-1)}
.kden-dialog-modes .kden-btn[aria-pressed=true]{background:var(--dsw-alias-bg-layer-2)}
.kden-workspace-line{display:flex;align-items:center;gap:3px}.kden-workspace-line select{flex:1}
@container (max-width:650px){.kden-top{gap:4px;padding-inline-end:7px}.kden-status{max-width:70px}.kden-desk-tabs .kden-btn{max-width:106px}}
@container (max-width:460px){.kden-top-group{gap:0}.kden-desk-tabs .kden-btn{padding-inline:6px}}
`
