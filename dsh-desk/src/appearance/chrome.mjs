// Only paint the existing macOS frame. The caption, traffic lights and drag
// regions keep their original bounds, even when the sidebar is collapsed.
export const FRAME_STYLE = 'html[data-platform="darwin"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]){background:var(--dsw-alias-bg-module-platform)}'
