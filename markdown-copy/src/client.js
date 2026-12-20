import { selectionToMarkdown } from './selection.js';

/**
 * Create the event handler without installing it. Native default copying is
 * canceled only after both clipboard payloads have been written successfully.
 * @param {Document} document Owning browser document.
 * @returns {(event: ClipboardEvent) => boolean} Whether this event was handled.
 */
export function createCopyHandler(document) {
  return function onCopy(event) {
    if (event.defaultPrevented || event.cancelable === false || !event.clipboardData) return false;
    // RC.1 wraps code and reply actions in toolbars. A copy initiated from a
    // toolbar must never consume a stale assistant selection, even on an icon.
    const target = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
    if (target?.closest?.('input, textarea, select, button, [role="button"], [data-code-block-banner], [data-text-interaction-exclude], [contenteditable]:not([contenteditable="false"])')) return false;
    try {
      const markdown = selectionToMarkdown(document.getSelection());
      if (markdown === null || markdown === '') return false;
      event.clipboardData.setData('text/plain', markdown);
      event.clipboardData.setData('text/markdown', markdown);
      event.preventDefault();
      return true;
    } catch (error) {
      // Let the browser replace any partial clipboard payload on its default
      // path. Never preventDefault before the synchronous writes succeed.
      return false;
    }
  };
}

/**
 * Create one Cordis Client plugin; each effect owns its own listener.
 * @param {Document} document Browser document (not a module-level singleton).
 * @returns {{inject: string[], apply: Function}} Cordis loading entry points.
 */
export function createClient(document) {
  return {
    inject: [],
    apply(ctx) {
      ctx.effect(() => {
        const onCopy = createCopyHandler(document);
        document.addEventListener('copy', onCopy, true);
        return () => document.removeEventListener('copy', onCopy, true);
      }, 'koishi-markdown-copy: selection clipboard');
    },
  };
}
