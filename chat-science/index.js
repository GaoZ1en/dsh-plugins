import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pythonTool, safePlot } from './science.js'
import { memoryTools } from './memory.js'

// Resolve against the running DSH, never against a project or the retired preset.
const host = createRequire(process.env.DSH_INSTALL_DIR ? join(process.env.DSH_INSTALL_DIR, 'package.json') : import.meta.url)
const sdk = id => import(pathToFileURL(host.resolve('@deepseek-ai/dsh-' + id)))
const { default: schema } = await import(pathToFileURL(host.resolve('@deepseek-ai/schemastery')))
export const Config = schema.object({
  python: schema.boolean().default(false),
  mathematica: schema.boolean().default(false),
  images: schema.boolean().default(false),
  readNotes: schema.boolean().default(false),
  writeNotes: schema.boolean().default(false),
})
const { NativeToolRegistry } = await sdk('tools/pipeline')
const { writableRoots } = await sdk('sandbox')
const present = await sdk('tool-present')
export const name = 'koishi-chat-science'
export const inject = ['agentPresets', 'attachments', ...present.inject]
const image = 'codex_image_generate'
const math = 'mcp__mathematica__evaluate_mathematica'
const hostOnly = new Set([math, image])
const web = new Set(['web_fetch', 'web_search'])
const main = agent => (!agent.session.header.origin || agent.session.header.origin === 'rewind') && !(agent.session.header.delegationDepth > 0)

// `restrict` only filters inherited registrations and `allow` rejects unknown
// names (e.g. an MCP server still starting). A reversible, scoped host view
// instead filters *both* lookup and listing on every query, including tools
// installed directly on this Agent. No root replacement or tool re-registration.
class ChatView extends NativeToolRegistry {
  constructor(admit) { super('Chat science'); this.admit = admit }
  deliveryFor(agent) { return super.get('present', agent) }
  visible(def, viewer) {
    // Never accept an Agent-local shadow of an optional Host tool.
    return this.admit(def, viewer) && (!hostOnly.has(def.name) || super.get(def.name) === def)
  }
  get(key, viewer) {
    const def = super.get(key, viewer)
    return def && this.visible(def, viewer) ? def : undefined
  }
  getAll(viewer) { return super.getAll(viewer).filter(def => this.visible(def, viewer)) }
}

function mount(ctx, agent, options) {
  const life = new AbortController()
  const plots = new Map()
  const current = viewer => viewer === agent && !life.signal.aborted && ctx.agentPresets.composedPreset(agent.ctx) === 'chat'
  const primary = viewer => current(viewer) && main(agent)
  const python = pythonTool(ctx.attachments, plots, life.signal, primary)
  const memory = options.readNotes === true && memoryTools(ctx, agent, life.signal, primary, writableRoots, options.writeNotes === true)
  let delivery
  const allowed = (def, viewer) => current(viewer) && (web.has(def.name) || (main(agent) &&
    ((options.mathematica === true && def.name === math) || (options.images === true && def.name === image) ||
     (options.python === true && (def === python || def === delivery)) || (memory && memory.allows(def, viewer)))))
  let ready = false
  function guard(exec) {
    if (!ready || !allowed(exec.definition, exec.agent) || (hostOnly.has(exec.name) && exec.definition !== ctx.tools.get(exec.name))) {
      return 'This tool is unavailable in Chat mode.'
    }
    if (exec.name === image && Array.isArray(exec.arguments?.referenceImages) && exec.arguments.referenceImages.some(ref => ref?.filePath !== undefined)) {
      return 'Use attachmentId from an image in this chat. If it is missing, ask the user to upload the image.'
    }
    if (exec.name === 'present') {
      const files = exec.arguments?.files
      if (!Array.isArray(files) || files.length !== 1 || !safePlot(files[0]?.path, plots)) return 'Only a plot produced in this chat can be presented.'
    }
  }
  const view = new ChatView(allowed)
  let child
  const release = agent.ctx.effect(function* () {
    // Activate the filter synchronously, before the child Fiber starts. A
    // failed delivery registration still leaves the narrow view in force.
    yield agent.ctx.tools.setHosts(view)
    yield () => life.abort()
    if (main(agent)) {
      if (memory) yield* memory.register()
      if (options.python !== true) return
      yield agent.ctx.tools.register(python)
      child = agent.ctx.plugin({
        name: 'koishi-chat-plot', inject: present.inject,
        apply(local) {
          present.apply(local, { maxFiles: 1 })
          delivery = view.deliveryFor(agent)
          if (!delivery) throw Error('Chat plot delivery did not activate.')
          ready = true
        },
      })
      // Keep the release of the view synchronous on a preset switch. Child
      // disposal removes present immediately, but its promise settles later.
    }
  }, 'chat-science')
  if (!child) ready = true
  const activated = Promise.resolve(child).catch(error => {
    ready = false
    life.abort()
    ctx.logger.warn('Chat science: activation failed; calls blocked. %o', error)
  })
  return {
    guard, activated,
    dispose() {
      life.abort()
      const done = child?.dispose()
      release()
      return Promise.resolve(done).catch(error => ctx.logger.warn('Chat science: cleanup failed. %o', error))
    },
  }
}

export function apply(ctx, options = {}) {
  const active = new Map()
  let closing = false
  const changing = new Set()
  function remove(agent) {
    const scope = active.get(agent)
    active.delete(agent)
    return scope?.dispose()
  }
  function sync(agent) {
    if (closing || !agent || changing.has(agent)) return
    changing.add(agent)
    try {
      if (ctx.agentPresets.composedPreset(agent.ctx) !== 'chat') { remove(agent); return }
      if (!active.has(agent)) active.set(agent, mount(ctx, agent, options))
    } finally { changing.delete(agent) }
  }
  // Keep enforcement outside the child so a failed mount never authorizes a
  // call. No other preset is affected. Model steps retain DSH's identity check.
  ctx.tools.guard(exec => {
    if (exec.agent && ctx.agentPresets.composedPreset(exec.agent.ctx) === 'chat') {
      const scope = active.get(exec.agent)
      return scope ? scope.guard(exec) : 'Chat science is unavailable.'
    }
  })
  ctx.effect(() => async () => {
    closing = true
    await Promise.all([...active.keys()].map(remove))
  })
  ctx.on('agent/created', async ({ agent }) => { sync(agent); await active.get(agent)?.activated })
  ctx.on('agent/disposed', ({ agent }) => { remove(agent) })
  ctx.on('agent-preset/selected', id => { sync(ctx.agents.get(id)) })
  // Programmatic recompose can precede the durable selection or omit it.
  // It emits tools/change, as do our own scoped registrations.
  ctx.on('tools/change', () => {
    if (closing || changing.size) return
    for (const agent of ctx.agents.list()) sync(agent)
  })
  for (const agent of ctx.agents.list()) sync(agent)
}
