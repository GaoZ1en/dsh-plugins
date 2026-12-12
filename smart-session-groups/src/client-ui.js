import { SMART_GROUPS_MIME, createSmartWorkspaceController, smartGroupTree, smartGroupOptions, smartDropOperation, smartBatchRequest, smartVisibleSessions, loadSmartViewState, saveSmartViewState } from './client-runtime.js';

// Shared with the offline preview. Native row changes are limited to left padding
// inside the grouping wrapper; the shell and composer remain untouched.
export const SMART_GROUP_INDENT = 10;
export const SMART_GROUPS_CSS = `
.dsh-smart-groups{min-width:0;font:inherit;color:var(--dsw-alias-label-primary,inherit)}
.dsh-sg-toolbar,.dsh-sg-folder{display:flex;align-items:center;gap:4px;min-width:0;height:34px;box-sizing:border-box;padding:0 8px;border-radius:var(--dsw-radius-md,6px)}
.dsh-sg-toolbar{height:28px;color:var(--dsw-alias-label-tertiary,#888);font-size:12px}
.dsh-sg-toolbar-label{flex:1;min-width:0}.dsh-sg-folder:hover{background:var(--dsw-alias-interactive-bg-hover,#8881)}
.dsh-sg-button,.dsh-sg-icon-button,.dsh-sg-folder-toggle,.dsh-sg-command{font:inherit;color:inherit;border:0;background:transparent;cursor:pointer}
.dsh-sg-icon{width:16px;height:16px;display:block;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.dsh-sg-icon-button{width:24px;height:24px;padding:4px;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:var(--dsw-radius-sm,4px)}
.dsh-sg-icon-button:hover,.dsh-sg-button:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}
.dsh-sg-hover-action{opacity:0;pointer-events:none}.dsh-sg-folder:has(:focus-visible) .dsh-sg-hover-action,.dsh-sg-session:has(:focus-visible)>.dsh-sg-hover-action,.dsh-sg-toolbar:has(:focus-visible)>.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}
@media(hover:hover){.dsh-sg-folder:hover .dsh-sg-hover-action,.dsh-sg-session:hover>.dsh-sg-hover-action,.dsh-sg-toolbar:hover>.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
@media(hover:none){.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
.dsh-sg-folder-toggle{display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap,6px);min-width:0;flex:1;height:34px;padding:0;text-align:start}
.dsh-sg-glyph-slot{width:16px;height:20px;color:var(--dsw-alias-label-tertiary,#888);flex:none;display:inline-flex;align-items:center;justify-content:center}.dsh-sg-folder .dsh-sg-chevron-slot{display:none;color:var(--dsw-alias-label-caption,#888)}
@media(hover:hover){.dsh-sg-folder:hover .dsh-sg-chevron-slot{display:inline-flex}.dsh-sg-folder:hover .dsh-sg-folder-glyph{display:none}}
.dsh-sg-chevron{width:16px;height:16px;transform:rotate(0deg);transition:transform .15s var(--ds-ease-in-out,ease-in-out)}.dsh-sg-chevron[data-expanded=true],.dsh-sg-chevron-expanded{transform:rotate(90deg)}
@media(prefers-reduced-motion:reduce){.dsh-sg-chevron{transition:none;animation:none}}
.dsh-sg-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-sg-children{padding:0}.dsh-sg-lock-button{display:inline-flex;flex:none;align-items:center;justify-content:center;width:16px;height:24px;padding:0;border:0;border-radius:var(--dsw-radius-sm,4px);background:transparent;color:var(--dsw-alias-label-tertiary,#888);cursor:pointer}.dsh-sg-lock-button>.dsh-sg-icon{width:14px;height:14px}.dsh-sg-lock-button:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-lock-button:disabled{--dsh-sg-action-opacity:.4;cursor:default}.dsh-sg-lock-button:not(.dsh-sg-hover-action):disabled{opacity:.4}
.dsh-sg-session:has(:focus-visible) .dsh-sg-lock-button.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}@media(hover:hover){.dsh-sg-session:hover .dsh-sg-lock-button.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
.dsh-sg-session{display:flex;align-items:center;min-width:0;position:relative;gap:2px}.dsh-sg-native{flex:1;min-width:0}.dsh-sg-folder{position:relative;border-inline-start:var(--dsh-sidebar-paint-inset,3px) solid transparent;padding-inline-start:calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px) + var(--dsh-workspace-indent,0px) + var(--dsh-sg-offset,${SMART_GROUP_INDENT}px));padding-inline-end:0;gap:2px}.dsh-sg-folder-actions{display:flex;align-items:center;gap:2px;width:50px;flex:0 0 50px}.dsh-sg-lock-slot{display:inline-flex;align-items:center;justify-content:center;width:16px;flex:0 0 16px}
.dsh-sg-more{display:block;margin:2px 0 2px 28px;padding:3px 6px;font-size:12px;color:var(--dsw-alias-label-tertiary,#888);border-radius:4px}
.dsh-sg-button{padding:5px 10px;border-radius:var(--dsw-radius-md,6px)}.dsh-sg-button:disabled,.dsh-sg-command:disabled{opacity:.4;cursor:default}.dsh-sg-icon-button:disabled{--dsh-sg-action-opacity:.4;cursor:default}.dsh-sg-icon-button:not(.dsh-sg-hover-action):disabled{opacity:.4}
.dsh-sg-error{font-size:12px;color:var(--dsw-alias-state-error-primary,#bc6464);padding:5px 8px;overflow-wrap:anywhere}
.dsh-smart-groups :where(.dsh-sg-button,.dsh-sg-icon-button,.dsh-sg-folder-toggle,.dsh-sg-lock-button,.dsh-sg-selection):focus-visible,.dsh-sg-panel :where(button,input,summary):focus-visible{outline:2px solid var(--dsw-focus-ring-color,#8998cc);outline-offset:2px}
.dsh-sg-form{display:flex;flex-direction:column;gap:14px}.dsh-sg-field{display:flex;flex-direction:column;gap:6px;font-size:13px}.dsh-sg-field>input,.dsh-sg-choice-trigger,.dsh-sg-choice-search{box-sizing:border-box;width:100%;min-width:0;height:32px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l4,#8885);border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-bg-layer-1,#8881);color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;line-height:22px}.dsh-sg-field>input:focus-visible{outline:none;border-color:var(--dsw-alias-state-business-primary,#7884b5)}.dsh-sg-choice :where(button,input):focus-visible{outline:2px solid var(--dsw-focus-ring-color,#8998cc);outline-offset:2px;border-color:var(--dsw-alias-state-business-primary,#7884b5)}
.dsh-sg-choice,.dsh-sg-choice-content,.dsh-sg-choice-list{position:static;min-width:0}.dsh-sg-choice-trigger{text-align:start;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dsh-sg-choice-trigger:disabled,.dsh-sg-choice-option:disabled{opacity:.4;cursor:default}.dsh-sg-choice-content{display:flex;flex-direction:column;gap:6px;margin-top:6px}.dsh-sg-choice-list{display:flex;flex-direction:column;max-height:160px;overflow:auto;border:.5px solid var(--dsw-alias-border-l4,#8885);border-radius:var(--dsw-radius-md,6px)}.dsh-sg-choice-option{position:static;flex:none;min-height:32px;padding:5px 8px;border:0;background:transparent;color:inherit;font:inherit;text-align:start;overflow-wrap:anywhere;cursor:pointer}.dsh-sg-choice-option:hover,.dsh-sg-choice-option[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-choice-more{position:static;align-self:flex-start}
.dsh-sg-note{font-size:12px;line-height:1.6;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#aaa);margin:0}.dsh-sg-footer{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;margin-top:6px}.dsh-sg-footer>.dsh-sg-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border:.5px solid transparent;font-size:14px;line-height:22px}.dsh-sg-footer>.dsh-sg-button:not(.dsh-sg-primary){box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsh-button-outline-color,var(--dsw-alias-border-l3,#8885))}.dsh-sg-primary{background:var(--dsw-alias-button-primary-fill,#7884b5);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dsh-sg-check{display:flex;align-items:center;gap:6px;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary,inherit);cursor:pointer}.dsh-sg-check>input{flex:0 0 auto;width:16px;height:16px;margin:0;accent-color:var(--dsw-alias-brand-primary,#7884b5);cursor:inherit}.dsh-sg-check>input:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#7884b5));outline-offset:2px}.dsh-sg-check:has(input:disabled){cursor:default;opacity:.5}
.dsh-sg-advanced{font-size:12px;color:var(--dsw-alias-label-secondary,#aaa)}.dsh-sg-advanced>summary{cursor:pointer;padding:4px 0}.dsh-sg-advanced-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
.dsh-sg-list{display:flex;flex-direction:column;gap:10px;max-height:240px;overflow:auto;padding:4px 0}.dsh-sg-list-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dsh-sg-command-list{display:flex;flex-direction:column;gap:2px}.dsh-sg-command{text-align:start;padding:9px 10px;border-radius:var(--dsw-radius-md,6px);font-size:13px}.dsh-sg-command:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-command[data-danger=true]{color:var(--dsw-alias-state-error-primary,#bc6464)}.dsh-sg-command[data-separator-before=true]{border-top:.5px solid var(--dsw-alias-border-l4,#8885);margin-top:4px}
.dsh-sg-selection-group{display:flex;flex-direction:column;gap:8px}.dsh-sg-selection-group>.dsh-sg-children{display:flex;flex-direction:column;gap:8px}.dsh-sg-review-list{max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:12px}.dsh-sg-review-item{font-size:13px;overflow-wrap:anywhere}.dsh-sg-progress{display:flex;align-items:center;gap:4px;font-size:12px}.dsh-sg-progress>button:first-child{flex:1;min-width:0;text-align:start}.dsh-sg-usage{margin:0;display:grid;grid-template-columns:1fr auto;gap:10px;font-size:13px}.dsh-sg-usage dd{margin:0;font-variant-numeric:tabular-nums}.dsh-sg-empty{padding:4px 8px;font-size:12px;color:var(--dsw-alias-label-tertiary,#888)}
.dsh-sg-settings{box-sizing:border-box;width:100%;max-width:720px;padding:0;display:flex;flex-direction:column;gap:16px;font-size:13px;line-height:1.45;container-type:inline-size}
.dsh-sg-settings .dsh-sg-settings-title{font:inherit;font-size:18px;font-weight:600;line-height:1.5;margin:0}
.dsh-sg-settings .dsh-sg-form{gap:14px;min-width:0}
.dsh-sg-settings .dsh-sg-settings-list{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.dsh-sg-settings .dsh-sg-settings-row{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;padding:10px 16px;min-height:30px;min-width:0;font-size:13px}
.dsh-sg-settings .dsh-sg-settings-row+.dsh-sg-settings-row{border-top:1px solid var(--dsw-alias-border-l1)}
.dsh-sg-settings .dsh-sg-settings-label{flex:1;min-width:0;overflow-wrap:anywhere}
.dsh-sg-settings .dsh-sg-settings-control{flex:0 1 280px;min-width:0;width:100%}
.dsh-sg-settings .dsh-sg-settings-number{flex-basis:120px;max-width:120px}
.dsh-sg-settings .dsh-sg-settings-number input{min-width:0;text-align:end;font-variant-numeric:tabular-nums}
.dsh-sg-settings .dsh-sg-settings-number>span{box-sizing:border-box;max-width:100%}
.dsh-sg-settings .dsh-sg-settings-number:has(input[aria-invalid=true]){outline:1px solid var(--dsw-alias-state-error-primary);border-radius:6px}
.dsh-sg-settings .dsh-sg-settings-control>input{box-sizing:border-box;width:100%;min-width:0;height:32px;padding:3px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsh-sg-settings .dsh-sg-choice-trigger,.dsh-sg-settings .dsh-sg-choice-search{font-size:13px;border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsh-sg-settings .dsh-sg-choice-trigger{border-width:1px;border-radius:6px;height:auto;min-height:32px;white-space:normal;overflow-wrap:anywhere;padding-block:4px}
.dsh-sg-settings .dsh-sg-choice-trigger::before{content:"";float:inline-end;margin:6px 3px 0 8px;width:5px;height:5px;border-inline-end:1px solid currentColor;border-bottom:1px solid currentColor;transform:rotate(45deg)}
.dsh-sg-settings .dsh-sg-choice-trigger[aria-expanded=true]::before{margin-top:9px;transform:rotate(225deg)}
.dsh-sg-settings .dsh-sg-choice-trigger:hover:not(:disabled),.dsh-sg-settings .dsh-sg-choice-trigger[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sg-settings .dsh-sg-settings-advanced{border-bottom:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-sg-settings .dsh-sg-settings-advanced>summary{padding:10px 0;cursor:pointer}
.dsh-sg-settings .dsh-sg-settings-advanced>.dsh-sg-settings-list{margin:4px 0 14px;color:var(--dsw-alias-label-primary)}
.dsh-sg-settings .dsh-sg-error{margin:0;padding:0;color:var(--dsw-alias-state-error-primary);font-size:12px}
.dsh-sg-settings .dsh-sg-note{color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-sg-settings .dsh-sg-footer{margin:0}
.dsh-sg-settings>.dsh-sg-button{align-self:flex-start}
.dsh-sg-settings :where(button,input,summary):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
@container(max-width:460px){.dsh-sg-settings .dsh-sg-settings-row{flex-direction:column;align-items:stretch;gap:8px;padding:12px}.dsh-sg-settings .dsh-sg-settings-control{flex-basis:auto}.dsh-sg-settings .dsh-sg-settings-number{align-self:flex-end}}

.dsh-sg-panel{position:static;min-width:0;margin:4px 8px 8px;padding:10px 0;border-block:1px solid var(--dsw-alias-border-l4,#8884);font-size:13px}
.dsh-sg-panel-header{display:flex;align-items:center;gap:8px;margin-bottom:10px}.dsh-sg-panel-header h3{flex:1;min-width:0;margin:0;font:inherit;font-weight:500;overflow-wrap:anywhere}
.dsh-sg-native .dshSgRows_sessionRow{padding-inline-start:calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px) + var(--dsh-workspace-indent,0px) + var(--dsh-sg-offset,${SMART_GROUP_INDENT}px))}
.dsh-sg-name{font-size:14px;line-height:20px}
`;

export function createSmartGroupsComponents(React, WorkspaceBrowser, nativeIcons = {}) {
  const h = React.createElement, Context = React.createContext(null);
  const safely = task => { void task().catch(() => {}); }; // controller retains errors; inline surfaces display them
  const ignoredDrag = { start() {}, end() {}, hover() {}, drop() {}, active: false, marker: null };
  // Native primitives own appearance; fallback CSS is only for the offline preview.
  const actionButton = (label, { variant = 'outline', ...props } = {}) => h(nativeIcons.Button || 'button', { type: 'button', ...(nativeIcons.Button ? { variant } : { className: `dsh-sg-button${variant === 'primary' ? ' dsh-sg-primary' : ''}` }), 'data-smart-action': label, ...props }, label);
  const button = (label, onClick, disabled = false, extra = {}) => {
    if (!nativeIcons.Button || /dsh-sg-(more|command)\b/.test(extra.className || '')) return h('button', { type: 'button', className: 'dsh-sg-button', onClick, disabled, 'data-smart-action': label, ...extra }, label);
    const { className, ...props } = extra;
    return actionButton(label, { variant: className?.includes('dsh-sg-primary') ? 'primary' : 'ghost', size: 'sm', onClick, disabled, ...props });
  };
  const icon = (name, extra = {}) => name === 'more' && nativeIcons.IconEllipsisOutlineRegular ? h(nativeIcons.IconEllipsisOutlineRegular, {}) : name === 'plus-circle' && nativeIcons.IconNewChatOutlineRegular ? h(nativeIcons.IconNewChatOutlineRegular, { size: 14 }) :
    name === 'folder' && nativeIcons.IconFolderCloseRegular ? h(nativeIcons.IconFolderCloseRegular, {}) :
    name === 'folder-open' && nativeIcons.IconFolderOpenRegular ? h(nativeIcons.IconFolderOpenRegular, {}) :
    name === 'chevron' && nativeIcons.IconTriangleRightFillRegular ? h(nativeIcons.IconTriangleRightFillRegular, { className: `dsh-sg-chevron${extra['data-expanded'] ? ' dsh-sg-chevron-expanded' : ''}` }) :
    name === 'close' && nativeIcons.IconCloseOutlineRegular ? h(nativeIcons.IconCloseOutlineRegular, {}) : h('svg', { viewBox: '0 0 20 20', className: 'dsh-sg-icon', 'aria-hidden': true, ...extra },
    name === 'folder' || name === 'folder-open' ? h('path', { d: 'M2.5 5.5h5l2-2h3l2 2h3v10.5h-15z' }) :
    name === 'lock' || name === 'unlock' ? h(React.Fragment, null, h('rect', { x: 5, y: 9, width: 10, height: 8, rx: 2 }), h('path', { d: name === 'lock' ? 'M7 9V6a3 3 0 0 1 6 0v3' : 'M7 9V6a3 3 0 0 1 5.5-1.7' })) :
    name === 'chevron' ? h('path', { d: 'm8 5 5 5-5 5' }) :
    name === 'close' ? h('path', { d: 'm5 5 10 10M15 5 5 15' }) :
    name === 'plus-circle' ? h(React.Fragment, null, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 8v8M8 12h8' })) :
    h(React.Fragment, null, [4, 10, 16].map(cx => h('circle', { key: cx, cx, cy: 10, r: 1, fill: 'currentColor', stroke: 'none' }))));
  const iconButton = (label, onClick, disabled = false, extra = {}) => h('button', { type: 'button', className: 'dsh-sg-icon-button dsh-sg-hover-action', 'aria-label': label, 'aria-expanded': false, onClick, disabled, ...extra }, icon('more'));
  const newSessionIconButton = props => h('button', { type: 'button', className: 'dsh-sg-icon-button dsh-sg-hover-action', ...props }, icon('plus-circle', { viewBox: '0 0 24 24' }));
  const folderGlyph = expanded => h(React.Fragment, null,
    h('span', { className: 'dsh-sg-glyph-slot dsh-sg-folder-glyph', 'aria-hidden': true }, icon(expanded ? 'folder-open' : 'folder')),
    h('span', { className: 'dsh-sg-glyph-slot dsh-sg-chevron-slot', 'aria-hidden': true }, icon('chevron', { className: 'dsh-sg-icon dsh-sg-chevron', 'data-expanded': expanded })));
  // Both lock states share the same hover/keyboard/touch visibility and gutter.
  const lockSlot = (locked, subject, onToggle, disabled = false) => {
    const label = `${locked ? '解锁' : '锁定'}${subject || ''}`;
    return h('span', { className: 'dsh-sg-lock-slot', 'aria-hidden': onToggle ? undefined : true }, onToggle && h('button', { type: 'button', className: 'dsh-sg-lock-button dsh-sg-hover-action', 'aria-label': label, 'aria-pressed': Boolean(locked), disabled, onClick: event => { event.stopPropagation(); if (!disabled) onToggle(); } }, icon(locked ? 'lock' : 'unlock')));
  };
  const errorMessage = error => ({ 'privacy-changed': '记忆权限已变更，请重新选择会话。', 'preview-expired': '预览已失效，请重新选择会话。', 'revision-conflict': '分组已在其他位置更新，请刷新后重试。', 'storage-unavailable': '分组存储暂不可用。', 'created-session-needs-group-review': '会话已创建，分组结果待核对，请检查会话位置。', 'created-session-open-failed': '会话已创建并移入分组，但未能打开，请从分组中选择会话。', 'session-create-failed': '新建会话未完成，请稍后重试。', 'session-create-pending': '正在新建会话，请稍候。', 'session-create-unavailable': '当前无法新建会话。', 'group-not-found': '目标分组已不存在，请刷新后重试。', 'invalid-input': '请检查名称、层级或排序位置。', 'session-locked': '该会话已锁定，请先明确解锁。', 'model-required': '请先在「设置 → 会话分组」选择服务商和模型。', 'global-settings-changed': '全局分组设置已更新，请重新核对后确认。', 'settings-changed': '全局分组设置正在更新，请稍后重试。', 'global-settings-choice-required': '请先在「设置 → 会话分组」选择全局配置。', 'global-settings-required': '请在「设置 → 会话分组」修改共享配置。', 'global-group-limit': '分组数量上限低于现有分组数量。', 'batch-active': '已有待处理建议，请先查看进度、应用或放弃本批建议。', 'batch-stale': '分组已更新，本批建议已失效；请放弃后重新选择。', 'batch-not-found-or-expired': '本批建议不存在或已过期，请重新选择会话。', 'batch-applying': '正在应用本批建议，请勿重复提交。', 'batch-already-applied': '本批建议已经应用。' }[error] || '操作未完成，请刷新分组后重试。');

  function SmartWorkspaceBrowser({ smartGroupsApi, ...props }) {
    return h(Context.Provider, { value: smartGroupsApi }, h('style', null, SMART_GROUPS_CSS), h(WorkspaceBrowser, props));
  }

  // Plugin surfaces stay in normal document flow; no portals or top-layer UI.
  function InlinePanel({ title, onClose, children, error = '' }) {
    const ref = React.useRef(null), headingId = React.useId();
    React.useEffect(() => { (ref.current?.querySelector('input,select') || ref.current?.querySelector('button'))?.focus({ preventScroll: true }); }, []);
    return h('section', { ref, className: 'dsh-sg-panel', 'aria-labelledby': headingId,
      onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } } },
      h('div', { className: 'dsh-sg-panel-header' }, h('h3', { id: headingId }, title),
        h('button', { type: 'button', className: 'dsh-sg-icon-button', 'aria-label': '收起操作', onClick: onClose }, icon('close'))),
      error && h('div', { className: 'dsh-sg-error', role: 'alert' }, errorMessage(error)), children);
  }
  function Commands({ title, items, onClose, error }) {
    return h(InlinePanel, { title, onClose, error }, h('div', { className: 'dsh-sg-command-list' },
      items.filter(Boolean).map(item => button(item.label, item.run, item.disabled, {
        key: item.label, className: 'dsh-sg-command', 'data-danger': Boolean(item.danger), 'data-separator-before': Boolean(item.separatorBefore)
      }))));
  }
  function InlineChoice({ 'aria-label': label, value = '', disabled = false, onChange, options = [] }) {
    const [open, setOpen] = React.useState(false), [query, setQuery] = React.useState(''), [limit, setLimit] = React.useState(50);
    const [activeOption, setActiveOption] = React.useState(null);
    const ref = React.useRef(null), trigger = React.useRef(null), expanded = React.useRef(false), current = React.useRef(null), listId = React.useId();
    current.current = { disabled, onChange, options };
    const close = (restoreFocus = false) => {
      expanded.current = false; setOpen(false); setQuery(''); setLimit(50); setActiveOption(null);
      if (restoreFocus && !current.current.disabled && ref.current?.contains(ref.current.ownerDocument.activeElement)) trigger.current?.focus({ preventScroll: true });
    };
    React.useEffect(() => { if (disabled) close(); }, [disabled]);
    React.useEffect(() => {
      if (!open) return;
      const document = ref.current?.ownerDocument;
      const outside = event => { if (!ref.current?.contains(event.target)) close(); };
      document?.addEventListener('pointerdown', outside);
      return () => document?.removeEventListener('pointerdown', outside);
    }, [open]);
    const selected = options.find(option => String(option.value) === String(value ?? ''));
    const search = query.trim().toLocaleLowerCase();
    const matches = options.filter(option => !search || `${option.label} ${option.value}`.toLocaleLowerCase().includes(search));
    const page = matches.slice(0, limit), valueId = listId + '-value';
    const tabStop = page.find(item => !item.disabled && item.value === activeOption)
      || page.find(item => !item.disabled && item === selected) || page.find(item => !item.disabled);
    const choose = next => {
      const latest = current.current, option = latest.options.find(item => String(item.value) === next);
      if (latest.disabled || !expanded.current || !option || option.disabled) return;
      close(true);
      const target = { value: String(option.value) };
      latest.onChange?.({ target, currentTarget: target });
    };
    return h('div', { ref, className: 'dsh-sg-choice',
      onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); },
      onKeyDown: event => { if (event.key === 'Escape' && expanded.current) { event.preventDefault(); event.stopPropagation(); close(true); } } },
      h('button', { ref: trigger, type: 'button', className: 'dsh-sg-choice-trigger', 'aria-label': label, 'aria-expanded': open && !disabled, 'aria-controls': listId, 'aria-describedby': valueId, disabled,
        onClick: () => { if (current.current.disabled) return; if (expanded.current) close(true); else { expanded.current = true; setOpen(true); } } }, h('span', { id: valueId }, selected?.label ?? String(value ?? ''))),
      open && !disabled && h('div', { className: 'dsh-sg-choice-content' },
        h(nativeIcons.Input || 'input', { className: 'dsh-sg-choice-search', 'aria-label': `搜索${label}`, value: query,
          onKeyDown: event => { if (event.key === 'Enter') event.preventDefault(); },
          onChange: event => { if (!current.current.disabled && expanded.current) { setQuery(event.target.value); setLimit(50); setActiveOption(null); } } }),
        h('div', { id: listId, role: 'listbox', 'aria-label': `${label}选项`, className: 'dsh-sg-choice-list',
          onKeyDown: event => {
            if (current.current.disabled || !expanded.current || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const buttons = Array.from(event.currentTarget.querySelectorAll('button[role="option"]:not(:disabled)'));
            if (!buttons.length) return;
            const index = buttons.indexOf(event.currentTarget.ownerDocument.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index < 0 ? buttons.length - 1 : (index + buttons.length - 1) % buttons.length);
            buttons[next].focus({ preventScroll: true });
            const bounds = event.currentTarget.getBoundingClientRect(), optionBounds = buttons[next].getBoundingClientRect();
            if (optionBounds.top < bounds.top) event.currentTarget.scrollTop -= bounds.top - optionBounds.top;
            else if (optionBounds.bottom > bounds.bottom) event.currentTarget.scrollTop += optionBounds.bottom - bounds.bottom;
          } }, page.map(option => h('button', {
          key: String(option.value), type: 'button', role: 'option', className: 'dsh-sg-choice-option', 'aria-selected': String(option.value) === String(value ?? ''), disabled: Boolean(option.disabled),
          tabIndex: option === tabStop ? 0 : -1, onFocus: () => setActiveOption(option.value),
          onClick: () => choose(String(option.value))
        }, option.label))),
        matches.length > limit && h('button', { type: 'button', className: 'dsh-sg-button dsh-sg-choice-more', 'aria-label': `显示更多${label}选项`,
          onClick: () => { if (!current.current.disabled && expanded.current) setLimit(old => old + 50); } }, '显示更多')));
  }
  function GroupSelect({ document, value, onChange, label = '目标分组', disabled = false, exclude = [], rootLabel = '未分组' }) {
    return h('label', { className: 'dsh-sg-field' }, label, h(InlineChoice, { 'aria-label': label, value: value ?? '', disabled, onChange: event => onChange(event.target.value || null),
      options: [{ value: '', label: rootLabel }, ...smartGroupOptions(document).filter(option => !exclude.includes(option.id)).map(option => ({ value: option.id, label: option.label }))] }));
  }
  function footer(onClose, submitLabel, disabled) {
    return h('div', { className: 'dsh-sg-footer' }, actionButton('取消', { onClick: onClose }), actionButton(submitLabel, { type: 'submit', variant: 'primary', disabled }));
  }
  function NameForm({ mode = 'create', group, parentId = null, mutate, busy, onClose }) {
    const [name, setName] = React.useState(group?.name || '');
    const submit = event => { event.preventDefault(); if (busy || !name.trim()) return; safely(async () => {
      await mutate(mode === 'rename' ? { type: 'renameGroup', groupId: group.id, name } : { type: 'createGroup', name, parentId }); onClose();
    }); };
    return h('form', { className: 'dsh-sg-form', onSubmit: submit },
      h('label', { className: 'dsh-sg-field' }, '分组名称', h(nativeIcons.Input || 'input', { 'aria-label': '分组名称', value: name, maxLength: 80, autoFocus: true, onChange: event => setName(event.target.value) })),
footer(onClose, mode === 'rename' ? '保存名称' : '新建分组', busy || !name.trim()));
  }
  function MoveGroupForm({ document, group, mutate, busy, onClose }) {
    const [parentId, setParentId] = React.useState(group.parentId), [beforeGroupId, setBeforeGroupId] = React.useState(null);
    const descendants = [group.id];
    for (let i = 0; i < descendants.length; i++) for (const child of document.groups) if (child.parentId === descendants[i]) descendants.push(child.id);
    return h('form', { className: 'dsh-sg-form', onSubmit: event => { event.preventDefault(); if (!busy) safely(async () => { await mutate({ type: 'moveGroup', groupId: group.id, parentId, beforeGroupId }); onClose(); }); } },
      h(GroupSelect, { document, value: parentId, onChange: value => { setParentId(value); setBeforeGroupId(null); }, label: '父分组', rootLabel: '工作区顶层', exclude: descendants, disabled: busy }),
      h('label', { className: 'dsh-sg-field' }, '排序位置', h(InlineChoice, { 'aria-label': '排序位置', value: beforeGroupId ?? '', disabled: busy, onChange: event => setBeforeGroupId(event.target.value || null),
        options: [{ value: '', label: '放在最后' }, ...document.groups.filter(item => item.parentId === parentId && !descendants.includes(item.id)).map(item => ({ value: item.id, label: `放在“${item.name}”之前` }))] })), 
footer(onClose, '移动分组', busy));
  }
  function ConfirmForm({ message, label, apply, busy, onClose }) {
    return h('form', { className: 'dsh-sg-form', onSubmit: event => { event.preventDefault(); if (!busy) safely(async () => { await apply(); onClose(); }); } }, message && h('p', { className: 'dsh-sg-note' }, message), footer(onClose, label, busy));
  }
  const sharedSettingKeys = ['provider', 'model', 'dailyLimit', 'cooldownMs', 'maxContextChars', 'confidenceThreshold', 'maxGroups'];
  const sharedSettings = value => Object.fromEntries(sharedSettingKeys.map(key => [key, value[key]]));
  const settingFields = [['dailyLimit', '每日整理额度', 1, 1000, 1], ['cooldownMs', '自动整理间隔（分钟）', 60000, 86400000, 1], ['maxContextChars', '上下文字符上限', 1000, 24000, 1], ['confidenceThreshold', '最低置信度', 0, 1, 'any'], ['maxGroups', '每个工作区的分组数量上限', 1, 1000, 1]];
  // Store only local differences; provider/model identify one route, never a mixed pair.
  const editValues = edits => Object.fromEntries(Object.entries(edits).map(([key, edit]) => [key, edit.value]));
  function settingsEdits(base, values, previous = {}) {
    const routeChanged = values.provider !== base.provider || values.model !== base.model;
    return Object.fromEntries(sharedSettingKeys.filter(key => key === 'provider' || key === 'model'
      ? routeChanged : values[key] !== base[key]).map(key => [key, { from: previous[key]?.from ?? base[key], value: values[key] }]));
  }
  function Settings({ config, providers = [], onSave, onReload, onEdit, busy = false, needsReload = false }) {
    const [edits, setEdits] = React.useState({}), [source, setSource] = React.useState('');
    const base = config.settings, draft = { ...base, ...editValues(edits) }, revision = config.revision;
    const needsChoice = config.migration?.state === 'choice-required', choices = config.migration?.choices || [];
    React.useEffect(() => {
      // If a refresh adopted a local value, later refreshes should follow the server again.
      setEdits(old => settingsEdits(base, { ...base, ...editValues(old) }, old));
    }, [base]);
    const change = values => {
      onEdit?.(); setEdits(old => settingsEdits(base, { ...base, ...editValues(old), ...values }, old));
    };
    const overlaps = Object.entries(edits).filter(([key, { from, value }]) => base[key] !== from && base[key] !== value);
    const labelOf = key => ({ provider: '服务商', model: '模型' }[key] || settingFields.find(field => field[0] === key)[1]);
    const showValue = (key, value) => value === '' ? '（空）' : key === 'cooldownMs' ? value / 60000 : value;
    const patch = (key, value) => change({ [key]: value });
    const provider = providers.find(item => item.id === draft.provider), model = provider?.models.find(item => item.id === draft.model);
    const invalidFields = settingFields.filter(([key, , min, max]) => !Number.isFinite(draft[key]) || draft[key] < min || draft[key] > max || (key !== 'confidenceThreshold' && !Number.isInteger(draft[key])));
    const validationId = React.useId();
    const catalogIssue = needsChoice && !source ? '' : !providers.length ? '暂无可用服务商。'
      : !draft.provider ? '尚未选择服务商。' : !provider ? '已选服务商不可用。'
      : provider.error ? '模型目录读取失败。' : !provider.models.length ? '当前服务商没有可用模型。'
      : !draft.model ? '尚未选择模型。' : !model ? '已选模型不可用。' : '';
    const invalid = busy || needsReload || !model || Boolean(catalogIssue) || invalidFields.length > 0 || (needsChoice && !source);
    const numberRow = ([key, label, min, max, step]) => h('label', { key, className: 'dsh-sg-settings-row' },
      h('span', { className: 'dsh-sg-settings-label' }, label), h('span', { className: 'dsh-sg-settings-control dsh-sg-settings-number' },
        h(nativeIcons.Input || 'input', { type: 'number', 'aria-label': label, 'aria-invalid': invalidFields.some(([name]) => name === key) || undefined,
          'aria-describedby': invalidFields.some(([name]) => name === key) ? validationId : undefined,
          min: key === 'cooldownMs' ? 1 : min, max: key === 'cooldownMs' ? 1440 : max, step: key === 'cooldownMs' ? 'any' : step,
          value: key === 'cooldownMs' && draft[key] !== '' ? draft[key] / 60000 : draft[key], disabled: busy || (needsChoice && !source),
          onChange: event => patch(key, event.target.value === '' ? '' : key === 'cooldownMs' ? Math.round(Number(event.target.value) * 60000) : Number(event.target.value)) })));
    return h('form', { className: 'dsh-sg-form', 'aria-label': '全局会话分组设置', onSubmit: event => { event.preventDefault(); if (!invalid) safely(() => onSave({ expectedRevision: revision, settings: sharedSettings(draft), confirmed: true })); } },
      needsChoice && h('div', { className: 'dsh-sg-form' },
        h('div', { className: 'dsh-sg-field' }, '沿用配置', h(InlineChoice, { 'aria-label': '沿用配置', value: source, disabled: busy, onChange: event => {
          const value = event.target.value; setSource(value);
          const choice = choices.find(item => item.workspaceId === value);
          setEdits(settingsEdits(base, choice?.settings || base));
        }, options: [{ value: '', label: '请选择配置来源' }, ...choices.map(choice => ({ value: choice.workspaceId, label: `${choice.title || choice.workspaceId} · ${choice.settings.provider || '未选择服务商'} / ${choice.settings.model || '未选择模型'}` })), { value: '__custom__', label: '重新设置' }] }))),
      h('div', { className: 'dsh-sg-settings-list' },
        h('div', { className: 'dsh-sg-settings-row' }, h('span', { className: 'dsh-sg-settings-label' }, '服务商'), h('div', { className: 'dsh-sg-settings-control' }, h(InlineChoice, { 'aria-label': '服务商', value: draft.provider, disabled: busy || (needsChoice && !source), onChange: event => change({ provider: event.target.value, model: '' }), options: [{ value: '', label: '请选择服务商' }, ...providers.map(item => ({ value: item.id, label: item.name || item.id }))] }))),
        h('div', { className: 'dsh-sg-settings-row' }, h('span', { className: 'dsh-sg-settings-label' }, '模型'), h('div', { className: 'dsh-sg-settings-control' }, h(InlineChoice, { 'aria-label': '模型', value: draft.model, disabled: busy || !provider?.models.length || Boolean(provider.error) || (needsChoice && !source), onChange: event => patch('model', event.target.value), options: [{ value: '', label: '请选择模型' }, ...(provider?.models || []).map(item => ({ value: item.id, label: item.name || item.id }))] }))),
        numberRow(settingFields[0])),
      catalogIssue && !needsReload && h('p', { className: provider?.error ? 'dsh-sg-error' : 'dsh-sg-note', role: provider?.error ? 'alert' : 'status' }, catalogIssue),
      h('details', { className: 'dsh-sg-settings-advanced' }, h('summary', null, '高级选项'), h('div', { className: 'dsh-sg-settings-list' }, settingFields.slice(1).map(numberRow))),
      invalidFields.length > 0 && h('p', { id: validationId, className: 'dsh-sg-error', role: 'alert' }, `请检查：${invalidFields.map(([, label]) => label).join('、')}。`),
      overlaps.length > 0 && h('div', { className: 'dsh-sg-note', role: 'status' }, overlaps.map(([key, { value }]) =>
        h('div', { key }, `${labelOf(key)}：最新 ${showValue(key, base[key])}；保留输入 ${showValue(key, value)}`))),
      h('div', { className: 'dsh-sg-footer' }, (Object.keys(edits).length > 0 || (needsChoice && source)) &&
        actionButton('放弃修改', { onClick: () => { setEdits({}); setSource(''); }, disabled: busy }),
        onReload && actionButton('重新加载设置', { onClick: onReload, disabled: busy }), actionButton('保存设置', { type: 'submit', variant: 'primary', disabled: Boolean(invalid) })));
  }
  function SmartGroupsSettings({ smartGroupsApi, settingsCss = SMART_GROUPS_CSS }) {
    const initial = { config: null, providers: [], loading: true, busy: false, needsReload: false, error: '', saved: false, version: 0 };
    const [state, setState] = React.useState(initial), owner = React.useRef(null), active = React.useRef(null), headingId = React.useId();
    const request = async payload => {
      const saving = payload !== undefined;
      if (owner.current !== smartGroupsApi || active.current || (saving && (state.needsReload || payload.expectedRevision !== state.config?.revision))) return;
      const abort = new AbortController(); active.current = abort;
      setState(old => ({ ...old, loading: !saving, busy: true, error: '', saved: false }));
      try {
        if (saving) {
          const config = await smartGroupsApi('updateGlobalSettings', payload, abort.signal);
          // Only a successful explicit save resets the editor to its committed values.
          if (active.current === abort) setState(old => ({ ...old, config, saved: true, version: old.version + 1 }));
        } else {
          const [config, catalog] = await Promise.all([smartGroupsApi('globalSettings', {}, abort.signal), smartGroupsApi('models', {}, abort.signal)]);
          if (active.current === abort) setState(old => ({ ...old, config, providers: catalog.providers, needsReload: false }));
        }
      } catch (error) {
        const code = error.code || error.message;
        if (active.current === abort) setState(old => ({ ...old, error: code, needsReload: !saving || code === 'revision-conflict' || code === 'global-settings-changed' || code === 'settings-changed' }));
      } finally {
        if (active.current === abort) {
          active.current = null; setState(old => ({ ...old, loading: false, busy: false }));
        }
      }
    };
    React.useEffect(() => {
      owner.current = smartGroupsApi; setState(initial); void request();
      return () => { owner.current = null; active.current?.abort(); active.current = null; };
    }, [smartGroupsApi]);
    const message = { 'revision-conflict': '设置已在其他位置更新，请重新加载后核对。', 'global-settings-changed': '全局设置已更新，请重新加载后核对。', 'settings-changed': '全局设置正在更新，请重新加载后重试。', 'global-settings-choice-required': '请选择要沿用的全局配置。', 'global-group-limit': '分组数量上限低于现有工作区的分组数量，请提高上限。', 'model-required': '请选择可用的服务商和模型。' }[state.error] || '读取或保存设置未完成，请重新加载后重试。';
    return h('section', { className: 'dsh-smart-groups dsh-sg-settings', 'aria-labelledby': headingId }, h('style', null, settingsCss),
      h('h2', { id: headingId, className: 'dsh-sg-settings-title' }, '会话分组'),
      state.loading && h('p', { className: 'dsh-sg-note', role: 'status' }, '正在读取全局设置…'),
      state.error && h('p', { className: 'dsh-sg-error', role: 'alert' }, message),
      state.saved && h('p', { className: 'dsh-sg-note', role: 'status' }, '全局设置已保存。'),
      state.config && h(Settings, { key: state.version, config: state.config, providers: state.providers, onSave: request, onReload: () => request(),
        onEdit: state.saved ? () => setState(old => ({ ...old, saved: false })) : undefined, busy: state.busy, needsReload: state.needsReload }),
      !state.loading && !state.config && button('重新加载设置', () => request(), state.busy));
  }
  function AutoGrouping({ document, controller, busy, onClose, configRevision = 0 }) {
    const captured = React.useRef(Object.freeze({ provider: document.settings.provider, model: document.settings.model, configRevision })).current, changed = React.useRef(false);
    if (captured.provider !== document.settings.provider || captured.model !== document.settings.model || captured.configRevision !== configRevision) changed.current = true;
    const configured = Boolean(captured.provider && captured.model), invalid = busy || !configured || changed.current;
    return h('form', { className: 'dsh-sg-form', 'aria-label': '启用本工作区自动分组', onSubmit: event => { event.preventDefault(); if (!invalid) safely(async () => { await controller.execute('mutate', { operation: { type: 'settings', patch: { enabled: true } }, configRevision: captured.configRevision }); onClose(); }); } },
      h('p', { className: 'dsh-sg-note' }, configured ? `${captured.provider} / ${captured.model}` : '请先在「设置 → 会话分组」选择全局服务商和模型。'),
      changed.current && h('p', { className: 'dsh-sg-note', role: 'alert' }, '配置已更新。'),
      footer(onClose, '启用自动分组', Boolean(invalid)));
  }
  function SelectionCheck({ label, ids, selected, onChange, disabled = false }) {
    const ref = React.useRef(null), count = ids.filter(id => selected.includes(id)).length;
    const mixed = count > 0 && count < ids.length;
    React.useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
    return h('label', { className: 'dsh-sg-check' }, h('input', { ref, type: 'checkbox', 'aria-label': label, 'aria-checked': mixed ? 'mixed' : count > 0, checked: ids.length > 0 && count === ids.length, disabled: disabled || !ids.length, onChange: event => onChange(ids, event.target.checked) }), h('span', { className: 'dsh-sg-list-label' }, label));
  }
  function BatchPreview({ preview: initialPreview, document, nodes, controller, busy, onClose, onGenerated = () => {}, orderBy = 'updated', configRevision = 0 }) {
    const [includeGrouped, setIncludeGrouped] = React.useState(false), [preview, setPreview] = React.useState(initialPreview);
    const scope = JSON.stringify([document.workspaceId, document.revision, configRevision, ...sharedSettingKeys.map(key => document.settings[key]), includeGrouped]);
    const initialScope = initialPreview.configRevision === configRevision ? scope : null;
    const scopeRef = React.useRef(initialScope), desiredScope = React.useRef(scope), mounted = React.useRef(true), [loadedScope, setLoadedScope] = React.useState(initialScope);
    desiredScope.current = scope;
    React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const eligible = value => (value?.sessionIds || []).filter(id => !document.assignments[id]?.manualLock && (includeGrouped || !document.assignments[id]?.groupId));
    const [maxCalls, setMaxCalls] = React.useState(Math.min(50, initialPreview.limit, initialPreview.count)), [selected, setSelected] = React.useState(() => eligible(initialPreview).filter(id => !document.assignments[id]?.groupId));
    const ticket = React.useRef(initialPreview), generation = React.useRef(0);
    const reset = () => { ticket.current = null; setSelected([]); setPreview(null); setMaxCalls(0); };
    const reload = () => {
      if (busy || desiredScope.current !== scope || !mounted.current) return;
      const attempt = ++generation.current;
      scopeRef.current = scope; reset(); setLoadedScope(null);
      safely(async () => {
        try {
          const result = await controller.execute('preview', { includeGrouped });
          if (mounted.current && attempt === generation.current && desiredScope.current === scope && result.configRevision === configRevision) {
            ticket.current = result; setPreview(result); setMaxCalls(Math.min(50, result.limit, result.count));
          }
        } finally {
          // A failed or obsolete preview is not a pending request. The user can
          // retry the current scope without resubmitting any model request.
          if (mounted.current && attempt === generation.current && desiredScope.current === scope) setLoadedScope(scope);
        }
      });
    };
    React.useEffect(() => {
      if (scopeRef.current === scope) return;
      if (busy) { reset(); return; }
      reload();
    }, [scope, controller, busy]);
    const loading = loadedScope !== scope, unavailable = loading || !preview;
    const ids = unavailable ? [] : eligible(preview), allowed = new Set(ids), selection = selected.filter(id => allowed.has(id));
    const limit = Math.min(50, preview?.limit ?? 0, preview?.count ?? 0);
    const candidates = nodes.filter(node => allowed.has(node.id));
    const present = new Set(candidates.map(node => node.id));
    for (const id of ids) if (!present.has(id)) candidates.push({ id, title: '无标题会话' });
    const tree = smartGroupTree(document, candidates, orderBy);
    const change = (changed, checked) => setSelected(old => checked ? [...new Set([...old, ...changed])] : old.filter(id => !changed.includes(id)));
    const descendants = group => [...group.children.flatMap(descendants), ...group.sessions.map(node => node.id)];
    const renderMembers = group => group.sessions.map(node => h(SelectionCheck, { key: node.id, label: `选择会话：${node.title || '无标题会话'}`, ids: [node.id], selected: selection, onChange: change, disabled: loading || busy }));
    const renderGroup = group => group.count > 0 && h('div', { key: group.id, className: 'dsh-sg-selection-group', 'data-group-id': group.id },
      h(SelectionCheck, { label: `${group.name}（${group.count}）`, ids: descendants(group), selected: selection, onChange: change, disabled: loading || busy }),
      h('div', { className: 'dsh-sg-children' }, group.children.map(renderGroup), renderMembers(group)));
    const invalid = busy || unavailable || !document.settings.provider || !document.settings.model || !selection.length || selection.length > maxCalls || !Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > limit;
    const generate = event => {
      event.preventDefault();
      if (invalid || ticket.current !== preview || desiredScope.current !== scope || !mounted.current) return;
      const payload = smartBatchRequest(preview, selection, maxCalls, includeGrouped);
      // Any start attempt can consume the one-use Host reference, even if the
      // response is lost. Never keep its selection or replay on refresh.
      reset();
      safely(async () => {
        const result = await controller.execute('classify', payload);
        if (mounted.current && desiredScope.current === scope) onGenerated(result);
      });
    };
    return h('form', { className: 'dsh-sg-form', 'aria-label': '选择要整理的会话', onSubmit: generate },
      nativeIcons.Checkbox ? h(nativeIcons.Checkbox, { label: '包含已分组会话', checked: includeGrouped, disabled: busy, onChange: checked => { setIncludeGrouped(checked); setSelected([]); } }) : h('label', { className: 'dsh-sg-check' }, h('input', { type: 'checkbox', 'aria-label': '包含已分组会话', checked: includeGrouped, disabled: busy, onChange: event => { setIncludeGrouped(event.target.checked); setSelected([]); } }), '包含已分组会话'),
      h('p', { className: 'dsh-sg-note', role: 'status' }, loading ? '正在获取可整理会话…' : !preview ? (busy ? '正在提交…' : '预览不可用。') : `可选 ${ids.length} 个会话 · 已选择 ${selection.length} 个${preview.privacySkipped > 0 ? ` · 已按记忆权限跳过 ${preview.privacySkipped} 个` : ''}`),
      h('div', { className: 'dsh-sg-footer' }, button('全选', () => setSelected(ids), loading || busy || !ids.length), button('清空选择', () => setSelected([]), loading || busy || !selection.length)),
      h('div', { className: 'dsh-sg-list', 'aria-label': '可整理会话分组' }, !loading && tree.children.map(renderGroup), !loading && tree.sessions.length > 0 && h('div', { className: 'dsh-sg-selection-group', 'data-group-id': '__ungrouped__' }, h(SelectionCheck, { label: `未分组（${tree.sessions.length}）`, ids: tree.sessions.map(node => node.id), selected: selection, onChange: change, disabled: busy }), h('div', { className: 'dsh-sg-children' }, renderMembers(tree)))),
      !loading && !preview && button('重新获取预览', reload, busy),
      !unavailable && !ids.length && h('p', { className: 'dsh-sg-note' }, '没有可整理会话。'),
      h('label', { className: 'dsh-sg-field' }, '本次最多整理的会话数', h(nativeIcons.Input || 'input', { type: 'number', 'aria-label': '本次最多整理的会话数', min: limit > 0 ? 1 : 0, max: limit, value: maxCalls, disabled: loading || busy || !limit, onChange: event => setMaxCalls(Number(event.target.value)) })),
      !unavailable && preview.limit === 0 && h('p', { className: 'dsh-sg-error', role: 'alert' }, '当前可用额度为零，暂时不能生成建议。'),
      selection.length > maxCalls && h('p', { className: 'dsh-sg-error', role: 'alert' }, `已选 ${selection.length} 个，超过本次上限 ${maxCalls} 个。请减少选择或提高上限。`),
      h('p', { className: 'dsh-sg-note' }, `服务商：${document.settings.provider || '未选择'}；模型：${document.settings.model || '未选择'}。本次可整理上限 ${limit} 个。`),
      footer(onClose, '生成分组建议', Boolean(invalid)));
  }
  const batchLabels = { preparing: '正在准备', queued: '排队中', running: '生成中', ready: '待核对', applying: '正在应用', applied: '已应用', skipped: '保持不变', failed: '失败，保持不变', error: '失败，保持不变', cancelled: '已停止', stale: '分组已变更，建议失效', expired: '建议已过期', discarded: '已放弃建议', 'needs-review': '不确定，保持不变' };
  const batchReasons = { 'privacy-changed': '记忆权限已变更', 'privacy-off': '记忆权限未开启或不可用', 'empty-session': '当前记忆区间没有可整理的对话', 'low-confidence': '置信度不足', 'session-locked': '会话已锁定', 'daily-limit': '已达今日额度', 'revision-conflict': '分组已更新', 'settings-changed': '全局分组设置已变更', 'global-settings-changed': '全局分组设置已变更', 'global-settings-choice-required': '需要选择全局分组配置', 'batch-expired': '建议已过期', 'empty-context': '没有足够的会话内容', 'no-dialogue': '没有可供整理的对话', 'model-required': '尚未选择模型', 'classification-failed': '生成建议失败', 'source-changed': '会话内容已变更', disabled: '自动分组已关闭', busy: '会话正在运行', ineligible: '会话暂不可整理', unchanged: '会话内容未变', cooldown: '等待整理冷却时间', cancelled: '用户停止', 'no-change': '无需调整' };
  const displayPath = path => Array.isArray(path) ? path.join(' / ') || '未分组' : path || '未分组';
  function BatchProgress({ status = {}, nodes = [], controller, busy, onClose, onRestart }) {
    const batch = status.batch, titles = new Map(nodes.map(node => [node.id, node.title || '无标题会话']));
    if (!batch) return h('div', { className: 'dsh-sg-form' }, h('p', { className: 'dsh-sg-note', role: 'status' }, '正在读取分组建议状态…'), button('刷新进度', () => safely(controller.refresh), busy));
    const items = batch.items || [], running = ['preparing', 'running', 'queued', 'applying'].includes(batch.state), finished = items.filter(item => !['running', 'queued'].includes(item.status)).length;
    return h('div', { className: 'dsh-sg-form' },
      h('p', { className: 'dsh-sg-note', role: 'status', 'aria-live': 'polite' }, `${batch.reason === 'privacy-changed' ? '记忆权限已变更，建议失效' : batchLabels[batch.state] || batch.state} · ${finished} / ${items.length} 个会话`),
      h('div', { className: 'dsh-sg-review-list' }, items.map(item => h('div', { key: item.sessionId, className: 'dsh-sg-review-item' },
        h('strong', null, titles.get(item.sessionId) || '无标题会话'), h('span', { className: 'dsh-sg-note' }, ` · ${batchLabels[item.status] || item.status}`),
        h('p', { className: 'dsh-sg-note' }, `${displayPath(item.fromPath)} → ${['ready', 'applied'].includes(item.status) ? displayPath(item.toPath) : '保持原分组'}`),
        item.reason && h('p', { className: 'dsh-sg-note' }, batchReasons[item.reason] || item.reason),
        item.confidence != null && h('p', { className: 'dsh-sg-note' }, `置信度 ${Math.round(item.confidence * 100)}%`),
        item.newGroups?.length > 0 && h('p', { className: 'dsh-sg-note' }, `拟新建分组：${item.newGroups.map(group => typeof group === 'string' ? group : displayPath(group.path || group.name)).join('、')}`)))),
      running && batch.state !== 'applying' && button('停止生成建议', () => safely(() => controller.execute('cancel')), busy),
      !running && batch.state !== 'applied' && h('div', { className: 'dsh-sg-footer' },
        button('放弃本批建议', () => safely(async () => { await controller.execute('discardBatch', { batchId: batch.id }); onClose(); }), busy),
        onRestart && button('重新选择会话', () => safely(async () => { await controller.execute('discardBatch', { batchId: batch.id }); onRestart(); }), busy),
        batch.canApply && button('确认应用分组建议', () => { if (!busy) safely(() => controller.execute('applyBatch', { batchId: batch.id, confirmed: true })); }, busy, { className: 'dsh-sg-button dsh-sg-primary' })));
  }
  function Activity({ status = {}, controller, busy }) {
    const usage = status.usage || {}, labels = { queued: '排队中', running: '处理中', applied: '已应用', 'needs-review': '待确认', cancelled: '已取消', failed: '失败', skipped: '已跳过', deferred: '已延期' };
    return h('div', { className: 'dsh-sg-form' }, h('dl', { className: 'dsh-sg-usage' }, h('dt', null, '排队任务'), h('dd', null, status.queued || 0), h('dt', null, '今日调用（全局 UTC）'), h('dd', null, usage.calls || 0), h('dt', null, '已报告输入 / 输出用量'), h('dd', null, `${usage.inputTokens || 0} / ${usage.outputTokens || 0}`)),
      usage.unreportedCalls > 0 && h('p', { className: 'dsh-sg-note' }, `${usage.unreportedCalls} 次调用未报告用量。`),
      h('div', { className: 'dsh-sg-list' }, (status.items || []).map((item, index) => h('p', { key: index, className: 'dsh-sg-note' }, `${labels[item.status] || '状态已更新'}${item.reason ? ' · ' + (batchReasons[item.reason] || errorMessage(item.reason)) : ''}`))),
      button('取消排队任务', () => safely(() => controller.execute('cancel')), busy || !(status.queued || status.running)));
  }

  function SmartWorkspaceGroups({ workspaceId, nodes, fallbackNodes, renderSession, currentId, revealSessionId, orderBy = 'updated' }) {
    const api = React.useContext(Context), controller = React.useMemo(() => createSmartWorkspaceController(api, workspaceId), [api, workspaceId]);
    const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const [view, setView] = React.useState(() => loadSmartViewState(workspaceId)), [modal, setModal] = React.useState(null);
    const [creating, setCreating] = React.useState(null), [createError, setCreateError] = React.useState(''), createInFlight = React.useRef(false), mounted = React.useRef(true);
    React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const folded = view.folded, watermarks = view.pages;
    const setFolded = update => setView(old => ({ ...old, folded: update(old.folded) }));
    const setWatermarks = update => setView(old => ({ ...old, pages: update(old.pages) }));
    React.useEffect(() => { saveSmartViewState(workspaceId, view); }, [workspaceId, view]);
    React.useEffect(() => { controller.start(); return () => controller.stop(); }, [controller]);
    const createSessionInGroup = groupId => {
      if (controller.getSnapshot().busy || createInFlight.current || !api?.createInGroup) return;
      createInFlight.current = true; setCreating(groupId); setCreateError('');
      safely(async () => {
        const revealGroup = () => {
          if (!mounted.current) return;
          const groups = controller.getSnapshot().snapshot?.document.groups || [], byId = new Map(groups.map(group => [group.id, group])), path = new Set();
          let group = byId.get(groupId);
          while (group && !path.has(group.id)) { path.add(group.id); group = byId.get(group.parentId); }
          setFolded(old => ({ ...old, ...Object.fromEntries([...path].map(id => [id, false])) }));
        };
        try {
          await api.createInGroup(workspaceId, groupId);
          await controller.refresh(); revealGroup();
        } catch (error) {
          if (mounted.current) setCreateError(error.code === 'created-session-open-failed' ? error.code : error.createdSessionId ? 'created-session-needs-group-review' : error.code || 'session-create-failed');
          await controller.refresh();
          if (error.code === 'created-session-open-failed') revealGroup();
        } finally { createInFlight.current = false; if (mounted.current) setCreating(null); }
      });
    };
    const openBatch = () => safely(async () => {
      const batch = controller.getSnapshot().snapshot?.status?.batch;
      if (batch && ['preparing', 'running', 'ready', 'cancelled', 'applying'].includes(batch.state)) { setModal({ kind: 'progress' }); return; }
      const preview = await controller.execute('preview', { includeGrouped: false }); setModal({ kind: 'preview', preview });
    });
    const toggleAuto = () => {
      const settings = controller.getSnapshot().snapshot?.document.settings;
      if (!settings) return;
      if (settings.enabled) safely(async () => { await controller.execute('mutate', { operation: { type: 'settings', patch: { enabled: false } } }); setModal(null); });
      else setModal({ kind: 'auto' });
    };
    React.useEffect(() => api?.subscribeAction?.(event => {
      if (event.workspaceId !== workspaceId) return;
      if (event.action === 'workspace') {
        if (event.command === 'create') setModal({ kind: 'create', parentId: null });
        else if (event.command === 'preview') openBatch();
        else if (event.command === 'activity') { const batch = controller.getSnapshot().snapshot?.status?.batch; setModal({ kind: batch && !['applied', 'discarded'].includes(batch.state) ? 'progress' : 'activity' }); }
        else if (event.command === 'auto') toggleAuto();
        else if (event.command === 'undo') setModal({ kind: 'undo' });
        else if (!event.command || event.command === 'manage') setModal({ kind: 'workspace' });
        return;
      }
    }, workspaceId), [api, workspaceId, nodes]);
    const document = state.snapshot?.document;
    const latestHistory = document?.history.at(-1), canUndo = Boolean(latestHistory && latestHistory.revision === document.revision && document.settings && latestHistory.priorState?.settings && Object.keys(document.settings).every(key => document.settings[key] === latestHistory.priorState.settings[key]));
    React.useEffect(() => { api?.setActionState?.(workspaceId, { canUndo, enabled: Boolean(document?.settings.enabled) }); }, [api, workspaceId, canUndo, document?.settings.enabled]);
    const revealPath = sessionIds => {
      const byId = new Map((document?.groups || []).map(group => [group.id, group])), ids = new Set();
      for (const sessionId of sessionIds.filter(Boolean)) {
        let group = byId.get(document?.assignments[sessionId]?.groupId);
        if (!group) ids.add('__ungrouped__');
        while (group && !ids.has(group.id)) { ids.add(group.id); group = byId.get(group.parentId); }
      }
      return ids;
    };
    const revealed = revealPath([currentId, revealSessionId]), lastNavigation = React.useRef(null);
    React.useEffect(() => {
      if (!document) return;
      const next = [currentId, revealSessionId], previous = lastNavigation.current;
      lastNavigation.current = next;
      if (!previous) return; // Saved explicit folds win on mount; only actual navigation reveals anew.
      const changed = next.filter((id, index) => id && id !== previous[index]);
      if (changed.length) { const ids = revealPath(changed); setFolded(old => ({ ...old, ...Object.fromEntries([...ids].map(id => [id, false])) })); }
    }, [currentId, revealSessionId, Boolean(document)]);
    const isFolded = (id, defaultClosed = true) => folded[id] ?? (defaultClosed && !revealed.has(id));
    const close = () => setModal(null), mutate = operation => controller.execute('mutate', { operation });
    const errorCode = createError || state.error;
    const error = errorCode && h('div', { role: 'alert', className: 'dsh-sg-error' }, errorMessage(errorCode), button('刷新', () => { setCreateError(''); safely(controller.refresh); }, state.busy || Boolean(creating)));
    const page = (members, key, render) => { const requested = watermarks[key] ?? 5, visible = smartVisibleSessions(members, requested, [currentId, revealSessionId]); return h(React.Fragment, null, visible.rows.map(render),
      visible.hiddenCount > 0 && button('显示更多', () => setWatermarks(old => ({ ...old, [key]: requested + 5 })), false, { className: 'dsh-sg-button dsh-sg-more', 'aria-label': '显示更多会话' }),
      requested > 5 && button('收起列表', () => setWatermarks(old => ({ ...old, [key]: 5 })), false, { className: 'dsh-sg-button dsh-sg-more' })); };
    const fallback = message => h('div', { className: 'dsh-smart-groups' }, message, page(nodes, '__ungrouped__', node => renderSession(node)));
    if (!document) return fallback(error || null);
    let tree; try { tree = smartGroupTree(document, nodes, orderBy); } catch { return fallback(h('div', { role: 'alert', className: 'dsh-sg-error' }, '分组结构暂不可用，已显示原生会话列表。')); }
    const dragPayload = (event, payload) => { event.stopPropagation(); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(SMART_GROUPS_MIME, JSON.stringify({ workspaceId, ...payload })); };
    const acceptDrop = event => { if (Array.from(event.dataTransfer.types).includes(SMART_GROUPS_MIME)) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; } };
    const drop = (event, groupId, beforeSessionId = null) => { const raw = event.dataTransfer.getData(SMART_GROUPS_MIME); if (!raw) return; event.preventDefault(); event.stopPropagation(); const operation = smartDropOperation(raw, workspaceId, groupId, beforeSessionId); if (operation && !state.busy && !creating) safely(() => mutate(operation)); };
    const renderNode = (node, groupId, depth) => h('div', { key: node.id, className: 'dsh-sg-session', style: { '--dsh-sg-offset': `${depth * SMART_GROUP_INDENT}px` },
      onDragStartCapture: event => dragPayload(event, { kind: 'sessions', sessionIds: [node.id] }), onDragOverCapture: acceptDrop, onDropCapture: event => drop(event, groupId, node.id) },
      h('div', { className: 'dsh-sg-native' }, renderSession(node, ignoredDrag)),
      lockSlot(document.assignments[node.id]?.manualLock, '会话分组', () => safely(() => mutate({ type: document.assignments[node.id]?.manualLock ? 'unlockSessions' : 'lockSessions', sessionIds: [node.id] })), state.busy || Boolean(creating)));
    const members = (group, depth = 1) => page(group.sessions, group.id ?? '__ungrouped__', node => renderNode(node, group.id, depth));
    const renderGroup = (group, depth) => h('div', { key: group.id, role: 'treeitem', 'aria-level': depth, 'aria-expanded': !isFolded(group.id) },
      h('div', { className: 'dsh-sg-folder', style: { '--dsh-sg-offset': `${depth * SMART_GROUP_INDENT}px` }, draggable: !state.busy && !creating, onDragStart: event => dragPayload(event, { kind: 'group', groupId: group.id }), onDragOver: acceptDrop, onDrop: event => drop(event, group.id) },
        h('button', { type: 'button', className: 'dsh-sg-folder-toggle', 'aria-label': `${isFolded(group.id) ? '展开' : '折叠'}分组：${group.name}`, 'aria-expanded': !isFolded(group.id), onClick: () => setFolded(old => ({ ...old, [group.id]: !isFolded(group.id) })) },
          folderGlyph(!isFolded(group.id)), h('span', { className: 'dsh-sg-name' }, group.name)),
        h('div', { className: 'dsh-sg-folder-actions' },
          iconButton(`分组操作：${group.name}`, () => setModal(old => old?.kind === 'group' && old.groupId === group.id ? null : { kind: 'group', groupId: group.id, depth }), state.busy || Boolean(creating), { 'aria-expanded': modal?.groupId === group.id } ),
          newSessionIconButton({ 'aria-label': `在“${group.name}”中新建会话`, 'aria-busy': creating === group.id, disabled: state.busy || Boolean(creating) || !api?.createInGroup, onClick: () => createSessionInGroup(group.id) })),
        lockSlot(group.manualLock, '分组名称和位置', () => safely(() => mutate({ type: group.manualLock ? 'unlockGroup' : 'lockGroup', groupId: group.id })), state.busy || Boolean(creating))), 
      makePanel(group.id),
      !isFolded(group.id) && h('div', { role: 'group', className: 'dsh-sg-children' }, group.children.map(child => renderGroup(child, depth + 1)), members(group, depth + 1)));
    const makePanel = (groupId = null) => {
      if (!modal || (modal.groupId ?? modal.parentId ?? null) !== groupId) return null;
      const group = document.groups.find(item => item.id === modal.groupId), common = { busy: state.busy, onClose: close }, wrap = (title, child) => h(InlinePanel, { title, onClose: close, error: state.error }, child);
      if (modal.kind === 'workspace') return h(Commands, { title: '分组', onClose: () => setModal(old => old === modal ? null : old), error: state.error, anchor: modal.anchor, items: [
        { label: '新建分组', run: () => setModal({ kind: 'create', parentId: null }) },
        { label: document.settings.enabled ? '停用自动分组' : '启用自动分组', disabled: state.busy, run: toggleAuto },
        { label: '预览 AI 批量整理', disabled: state.busy, run: openBatch },
        { label: '整理记录与用量', run: () => setModal({ kind: 'activity' }) },
        { label: '撤销最近的 AI 调整', disabled: state.busy || !canUndo, run: () => setModal({ kind: 'undo' }) }
      ] });
      if (modal.kind === 'group' && group) return h(Commands, { title: group.name, onClose: () => setModal(old => old === modal ? null : old), error: state.error, anchor: modal.anchor, items: [
        modal.depth < 3 && { label: '新建子分组', run: () => setModal({ kind: 'create', parentId: group.id }) },
        { label: '重命名', run: () => setModal({ kind: 'rename', groupId: group.id }) }, { label: '移动分组', run: () => setModal({ kind: 'moveGroup', groupId: group.id }) },
        { label: '解散分组', danger: true, separatorBefore: true, run: () => setModal({ kind: 'dissolve', groupId: group.id }) }
      ] });
      if (modal.kind === 'create') return wrap(modal.parentId ? '新建子分组' : '新建分组', h(NameForm, { ...common, parentId: modal.parentId, mutate }));
      if (modal.kind === 'rename' && group) return wrap('重命名分组', h(NameForm, { ...common, mode: 'rename', group, mutate }));
      if (modal.kind === 'moveGroup' && group) return wrap(`移动“${group.name}”`, h(MoveGroupForm, { ...common, document, group, mutate }));
      if (modal.kind === 'dissolve' && group) return wrap('解散分组', h(ConfirmForm, { ...common, message: group.name, label: '确认解散', apply: () => mutate({ type: 'dissolveGroup', groupId: group.id, confirmed: true }) }));
      if (modal.kind === 'undo') return wrap('撤销 AI 调整', h(ConfirmForm, { ...common, message: '', label: '确认撤销', apply: () => mutate({ type: 'undo', confirmed: true }) }));
      if (modal.kind === 'auto') return wrap('启用本工作区自动分组', h(AutoGrouping, { ...common, document, controller, configRevision: state.snapshot.configRevision }));
      if (modal.kind === 'preview') return wrap('选择要整理的会话', h(BatchPreview, { ...common, document, nodes, controller, orderBy, configRevision: state.snapshot.configRevision, preview: modal.preview, onGenerated: () => setModal(old => old?.kind === 'preview' ? { kind: 'progress' } : old) }));
      if (modal.kind === 'progress') return wrap('分组建议 · 进度与核对', h(BatchProgress, { ...common, status: state.snapshot.status, nodes, controller, onRestart: openBatch }));
      if (modal.kind === 'activity') return wrap('整理记录与用量', h(Activity, { ...common, status: state.snapshot.status, controller }));
      return null;
    };
    const inboxHasSessions = tree.sessions.some(node => !node.blank), inboxFolded = inboxHasSessions && isFolded('__ungrouped__', tree.children.length > 0), batch = state.snapshot.status?.batch;
    const runningBatch = batch && ['preparing', 'running', 'queued', 'applying'].includes(batch.state);
    const pendingBatch = batch && !['applied', 'discarded'].includes(batch.state);
    const inboxToggle = () => setFolded(old => ({ ...old, __ungrouped__: !inboxFolded }));
    return h('div', { className: 'dsh-smart-groups', 'data-smart-workspace': workspaceId }, error, makePanel(),
      !api?.subscribeAction && iconButton('工作区分组操作', event => setModal({ kind: 'workspace', anchor: event?.currentTarget }), state.busy),
      pendingBatch && h('div', { className: 'dsh-sg-progress' }, button(`${batch.state === 'applying' ? '正在应用分组建议' : runningBatch ? '正在生成分组建议' : '查看分组建议'}（${(batch.items || []).filter(item => !['queued', 'running'].includes(item.status)).length}/${batch.items?.length || 0}）`, () => setModal({ kind: 'progress' }), false, { 'aria-label': '查看分组建议进度' }), runningBatch && batch.state !== 'applying' && button('停止', () => safely(() => controller.execute('cancel')), state.busy, { 'aria-label': '停止生成建议' })),
      h('div', { role: 'group', 'aria-label': '工作区会话分组' }, tree.children.map(group => renderGroup(group, 1)),
        tree.sessions.length > 0 && h('div', { onDragOver: acceptDrop, onDrop: event => drop(event, null) },
          inboxHasSessions && (tree.children.length > 0 || inboxFolded) && h('div', { className: 'dsh-sg-folder' }, h('button', { type: 'button', className: 'dsh-sg-folder-toggle', 'aria-label': `${inboxFolded ? '展开' : '折叠'}分组：未分组`, 'aria-expanded': !inboxFolded, onClick: inboxToggle }, folderGlyph(!inboxFolded), h('span', { className: 'dsh-sg-name' }, '未分组')), lockSlot(false)), 
          !inboxFolded && members(tree, inboxHasSessions && tree.children.length > 0 ? 2 : 1), !tree.children.length && !inboxFolded && inboxHasSessions && button('折叠未分组', inboxToggle, false, { className: 'dsh-sg-button dsh-sg-more', 'aria-expanded': true }))));
  }
  function renderSmartWorkspaceSessions({ workspaceId, expanded, nodes, fallbackNodes, currentId, revealSessionId, orderBy }, renderSession) {
    if (workspaceId === undefined || !expanded) return fallbackNodes.map(node => renderSession(node));
    return h(SmartWorkspaceGroups, { key: workspaceId, workspaceId, nodes, fallbackNodes, currentId, revealSessionId, orderBy, renderSession });
  }
  return { SmartWorkspaceBrowser, SmartWorkspaceGroups, InlinePanel, Commands, InlineChoice, GroupSelect, NameForm, MoveGroupForm, ConfirmForm, Settings, SmartGroupsSettings, AutoGrouping, SelectionCheck, BatchPreview, BatchProgress, Activity, renderSmartWorkspaceSessions };
}
