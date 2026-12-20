/** Filter both ToolStep declarations and dispatch on the selected native root.
 * Keep definition identity intact. The host-supplied inclusion is the only
 * source: consulting ctx.tools from inside get/getAll would recurse. */
export function nativeView(visible) {
  let root;
  return {
    register() { throw new Error('The preset tool view is read-only.'); },
    include(source) {
      if (root) throw new Error('Preset root already attached.');
      root = source;
      return () => { root = undefined; };
    },
    get(name, agent) {
      const definition = root?.get(name, agent);
      return definition && visible(definition, agent, root) ? definition : undefined;
    },
    getAll(agent) {
      return (root?.getAll(agent) ?? []).filter(definition => visible(definition, agent, root));
    },
  };
}
