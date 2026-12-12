import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMcpServer, editMcpForm, emptyForm, mcpDraftStatus, McpFieldError, refsText, reloadMcpDraft } from '../src/client/form.ts'
import type { McpList, McpServerSummary } from '../src/protocol.ts'
import { mcpCapabilities, skillCapabilities } from '../src/client/capabilities.ts'
import { en, zh } from '../src/client/locales.ts'
import type { Translate } from '../src/client/locales.ts'

const t: Translate = key => key
const stdioForm = () => ({ ...emptyForm(), name: 'example', command: 'example-mcp' })

test('blank optional stdio cwd is omitted from the wire payload', () => {
  for (const cwd of ['', ' ', '\t\n']) {
    const server = buildMcpServer({ ...stdioForm(), cwd }, t)
    assert.equal(Object.hasOwn(server, 'cwd'), false)
    assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(server)), 'cwd'), false)
    assert.equal(server.enabled, false)
    assert.equal(Object.hasOwn(server, 'id'), false)
  }
})

test('nonblank stdio cwd is trimmed and preserved', () => {
  const server = buildMcpServer({ ...stdioForm(), cwd: '  /example/project  ' }, t)
  assert.equal(server.cwd, '/example/project')
})

test('advanced cwd validation rejects relative paths locally, respecting POSIX and Windows roots', () => {
  for (const cwd of ['relative', './private-example', '../dir', 'C:relative', '~/home', '/bad\0value']) {
    assert.throws(() => buildMcpServer({ ...stdioForm(), cwd }, t), { field: 'cwd', message: 'invalidCwd' })
  }
  for (const cwd of ['/usr/share', 'C:\\project', 'D:/project', '\\\\server\\share']) {
    assert.equal(buildMcpServer({ ...stdioForm(), cwd }, t).cwd, cwd)
  }
  const http = buildMcpServer({ ...stdioForm(), transport: 'streamable-http', url: 'https://example.invalid', cwd: '../hidden' }, t)
  assert.equal(Object.hasOwn(http, 'cwd'), false)
})

const original: McpServerSummary = { id: 'same', name: 'demo', transport: 'stdio', command: 'old', enabled: false,
  source: 'managed', writable: true, status: 'stopped', toolCount: 0 }

test('refresh never rebases a stale draft; only explicit confirmation replaces its fields and revision', () => {
  const draft = { ...editMcpForm(original, 0), command: 'unsaved' }
  const list: McpList = { revision: 1, servers: [{ ...original, id: 'other' }, { ...original, command: 'fresh', args: ['one', 'two'] }] }
  assert.deepEqual(mcpDraftStatus(draft, { ...list, revision: 0 }), { revision: 0 })
  assert.deepEqual(mcpDraftStatus(emptyForm(), list), { revision: 1 })
  assert.equal(mcpDraftStatus(draft, list).revision, undefined)
  assert.equal(mcpDraftStatus(draft, list).stale, 'draftExpired')
  assert.equal(reloadMcpDraft(draft, list, () => false), draft)
  const next = reloadMcpDraft(draft, list, () => true)
  assert.equal(next.command, 'fresh')
  assert.equal(next.args, 'one\ntwo')
  assert.equal(next.id, 'same')
  assert.deepEqual(mcpDraftStatus(next, list), { revision: 1 })
  assert.equal(draft.revision, 0)
  assert.equal(draft.command, 'unsaved')
})

test('deleted, native and non-writable entries never replace an existing draft or regain save access', () => {
  const draft = editMcpForm(original, 1)
  for (const servers of [[], [{ ...original, source: 'native' as const }], [{ ...original, writable: false }], [{ ...original, cleanupPending: true }]]) {
    const list = { revision: 2, servers }
    assert.deepEqual(mcpDraftStatus(draft, list), { stale: 'draftUnavailable' })
    assert.equal(reloadMcpDraft(draft, list, () => assert.fail('no confirmation should be offered')), draft)
  }
})

test('editing preserves stable identity and explicit enabled state, not list revision', () => {
  const server = buildMcpServer({ ...stdioForm(), id: 'stable-id', revision: 12, name: ' renamed ', enabled: true }, t)
  assert.equal(server.id, 'stable-id')
  assert.equal(server.name, 'renamed')
  assert.equal(server.enabled, true)
  assert.equal(Object.hasOwn(server, 'revision'), false)
})

test('stdio payload has only stdio fields and reference mappings', () => {
  const server = buildMcpServer({ ...stdioForm(), command: ' example-mcp ', args: '--first\n\nargument with spaces', envRefs: ' TOKEN = TOKEN_REFERENCE \n\nOTHER=OTHER_REFERENCE', url: 'https://unused.invalid', headerRefs: 'Authorization=UNUSED' }, t)
  assert.equal(server.command, 'example-mcp')
  assert.deepEqual(server.args, ['--first', 'argument with spaces'])
  assert.deepEqual({ ...server.envRefs }, { TOKEN: 'TOKEN_REFERENCE', OTHER: 'OTHER_REFERENCE' })
  assert.equal(Object.hasOwn(server, 'url'), false)
  assert.equal(Object.hasOwn(server, 'headerRefs'), false)
  assert.equal(Object.hasOwn(server, 'env'), false)
  assert.equal(Object.hasOwn(server, 'headers'), false)
})

test('HTTP payload excludes stdio fields and preserves literal header references', () => {
  const server = buildMcpServer({ ...stdioForm(), transport: 'streamable-http', url: ' https://example.invalid/mcp ', cwd: '/unused', envRefs: 'TOKEN=UNUSED', headerRefs: 'Authorization=FULL_HEADER_REFERENCE' }, t)
  assert.equal(server.url, 'https://example.invalid/mcp')
  assert.deepEqual({ ...server.headerRefs }, { Authorization: 'FULL_HEADER_REFERENCE' })
  for (const key of ['cwd', 'command', 'args', 'envRefs', 'env', 'headers']) assert.equal(Object.hasOwn(server, key), false)
})

test('reference mappings reject missing names, missing values and duplicate keys', () => {
  for (const envRefs of ['TOKEN', '=REF', 'TOKEN=', 'TOKEN=FIRST\nTOKEN=SECOND']) {
    assert.throws(() => buildMcpServer({ ...stdioForm(), envRefs }, t), { message: 'invalidRefs' })
  }
})

test('required name, command and HTTP URL are validated', () => {
  assert.throws(() => buildMcpServer({ ...stdioForm(), name: ' ' }, t), { message: 'required' })
  assert.throws(() => buildMcpServer({ ...stdioForm(), command: ' ' }, t), { message: 'required' })
  assert.throws(() => buildMcpServer({ ...stdioForm(), transport: 'streamable-http', url: ' ' }, t), { message: 'required' })
})

test('save and test identify the first invalid visible or advanced field without echoing its value', () => {
  const http = { ...stdioForm(), transport: 'streamable-http' as const, url: 'https://example.invalid' }
  for (const [field, form] of [
    ['name', emptyForm()], ['command', { ...stdioForm(), command: '' }], ['url', { ...http, url: '' }],
    ['envRefs', { ...stdioForm(), envRefs: 'private-example' }], ['headerRefs', { ...http, headerRefs: 'private-example' }],
  ] as const) {
    assert.throws(() => buildMcpServer(form, k => zh[k]), error => {
      assert.ok(error instanceof McpFieldError)
      assert.equal(error.field, field)
      assert.doesNotMatch(error.message, /private-example/)
      return true
    })
  }
})

test('reference display text round-trips without exposing a separate secret-value field', () => {
  assert.equal(refsText(), '')
  const envRefs = { TOKEN: 'TOKEN_REFERENCE', OTHER: 'OTHER_REFERENCE' }
  const server = buildMcpServer({ ...stdioForm(), envRefs: refsText(envRefs) }, t)
  assert.deepEqual({ ...server.envRefs }, envRefs)
})

test('a source-readonly skill can switch DSH policy but cannot be trashed', () => {
  assert.deepEqual(skillCapabilities({ writable: false, toggleable: true, sourceEnabled: true }), {
    toggle: true, trash: false, sourceDisabled: false,
  })
})

test('source-level disable is reported without blocking DSH off-policy changes', () => {
  assert.deepEqual(skillCapabilities({ writable: false, toggleable: true, sourceEnabled: false }), {
    toggle: true, trash: false, sourceDisabled: true,
  })
})

test('explicit switch capability overrides source writability with legacy fallback', () => {
  assert.equal(skillCapabilities({ writable: true, toggleable: false }).toggle, false)
  assert.equal(skillCapabilities({ writable: true }).toggle, true)
  assert.equal(skillCapabilities({ writable: false }).toggle, false)
  assert.equal(skillCapabilities({ writable: true }).trash, true)
})

test('native MCP can switch without gaining edit or delete permissions', () => {
  assert.deepEqual(mcpCapabilities({ source: 'native', writable: false, toggleable: true }), {
    toggle: true, edit: false, remove: false,
  })
  assert.deepEqual(mcpCapabilities({ source: 'native', writable: false }), {
    toggle: false, edit: false, remove: false,
  })
})

test('MCP switch capability is independent and cleanup permits only removal retry', () => {
  assert.deepEqual(mcpCapabilities({ source: 'managed', writable: true, toggleable: false }), {
    toggle: false, edit: true, remove: true,
  })
  assert.deepEqual(mcpCapabilities({ source: 'managed', writable: true }), {
    toggle: true, edit: true, remove: true,
  })
  assert.deepEqual(mcpCapabilities({ source: 'managed', writable: true, toggleable: true, cleanupPending: true }), {
    toggle: false, edit: false, remove: true,
  })
})

test('both locales expose concise status labels and retain execution confirmations', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of ['sourceDisabledHint', 'readOnly', 'native', 'switchUnavailable', 'cleanupPending', 'enableConfirm', 'testConfirm', 'discard'] as const) {
    assert.ok(en[key].length > 0)
    assert.ok(zh[key].length > 0)
  }
  for (const key of ['description', 'workspaceHint', 'skillPolicyHint', 'toggleConfirm', 'commandHint']) {
    assert.equal(Object.hasOwn(en, key), false, `Removed explanatory copy: ${key}`)
  }
  assert.equal(zh.global, '全局')
  assert.equal(zh.loaded, '工具已加载')
})
