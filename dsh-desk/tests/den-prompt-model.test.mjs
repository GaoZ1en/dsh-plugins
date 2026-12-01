import assert from 'node:assert/strict'
import test from 'node:test'
import { validateDenPromptItem, parseDenPromptBody, isDenPromptFieldName, renderDenPrompt, isDenPromptFilePath, isDenPromptPickerPath } from '../src/den-prompt-model.mjs'

const field = (name, type = 'text', required = true, defaultValue = '') => ({ name, type, required, defaultValue })
const item = (body, fields = []) => ({ id: 'a', title: ' T ', workspaceId: null, body, fields, pinned: false, rev: 0, lastUsedAt: 0 })

test('validation projects and normalizes; no mutation of caller objects', () => {
  const x = item('{{名}}', [field('名')]); x.extra = true
  const copy = validateDenPromptItem(x); assert.equal(copy.title, 'T'); assert.equal(x.title, ' T ')
  assert.equal('extra' in copy, false); assert.notEqual(copy.fields[0], x.fields[0]); assert.equal(validateDenPromptItem({ ...x, workspaceId: 'Note' }).workspaceId, 'Note')
  for (const change of [{ rev: -1 }, { lastUsedAt: NaN }, { workspaceId: '' }, { pinned: 1 }, { title: '  ' }, { id: '\0' }]) assert.throws(() => validateDenPromptItem({ ...x, ...change }), { code: 'invalid' })
})

test('optional sections omit the whole clause; nested sections, literals, repeat values and preserved whitespace', () => {
  const x = item(' A{{?审查}}\n读 {{审查}}（{{?评注}}{{评注}}{{/评注}}）{{/审查}}\n{{段落}} / {{段落}} / \\{{原样}} ', [field('审查', 'file', false), field('评注', 'text', false), field('段落', 'text', true, '$1\n{{审查}}')])
  assert.equal(renderDenPrompt(x), ' A\n$1\n{{审查}} / $1\n{{审查}} / \\{{原样}} ')
  assert.equal(renderDenPrompt(x, { 审查: 'Examples/评注.md', 段落: ' 1 ' }), ' A\n读 @"Examples/评注.md"（）\n 1  /  1  / \\{{原样}} ')
  assert.throws(() => renderDenPrompt(x, { 段落: '' }), { reason: 'required', field: '段落' })
})

test('typed file references preserve explicit POSIX/Windows path text and do not rescope picker paths', () => {
  const x = item('{{f}}', [field('f', 'file', true, './a b.md')]); assert.equal(renderDenPrompt(x), '@"./a b.md"')
  for (const path of ['a/你 好.pdf', '.config/n.md', 'référence (2).md', 'a//b', 'a/../b', '../notes', '/etc/note', 'C:\\one', 'C:/one', '\\\\server\\share\\a', '  ~/note  ', 'a/{{f}}.md']) {
    assert.equal(isDenPromptFilePath(path), true, path)
    assert.equal(renderDenPrompt(x, { f: path }), `@"${path}"`)
  }
  for (const path of ['', '  ', 'a\n.md', 'a\u0085b', 'a"b']) assert.equal(isDenPromptFilePath(path), false)
  for (const path of ['a//b', 'a/../b', '../notes', 'a/./b', '/etc/note', 'C:\\one', 'C:/one', 'a/b/', 'x\\y']) assert.equal(isDenPromptPickerPath(path), false, path)
  for (const path of ['a/你 好.pdf', '.config/n.md']) assert.equal(isDenPromptPickerPath(path), true)
  assert.throws(() => renderDenPrompt(x, { f: 'a"b' }), { reason: 'path' })
  assert.throws(() => validateDenPromptItem(item('{{f}}', [field('f', 'file', false, 'a"b')])), { reason: 'path' })
})

test('no expression evaluation or ambiguous fields, refuse invalid or oversized template/output', () => {
  for (const body of ['{{?a}}', '{{/a}}', '{{?a}}{{/b}}', 'a'.repeat(65537)]) assert.throws(() => parseDenPromptBody(body, [field('a'), field('b')]), { code: 'invalid' })
  const literal = String.raw`e^{{2}}, {{x+y}}, {{?undeclared}}x{{/undeclared}}, {{ not closed, \{{x}}, {{ }}. `
  assert.equal(renderDenPrompt(item(literal + '{{x}}', [field('x')]), { x: 'OK' }), literal + 'OK')
  for (const fields of [[field('a'), field('a')], [field('extra')], [{ ...field('a'), required: 'false' }]]) assert.throws(() => validateDenPromptItem(item('{{a}}', fields)))
  assert.throws(() => renderDenPrompt(item('{{a}}'.repeat(10), [field('a')]), { a: 'x'.repeat(65536) }), { reason: 'length' })
  assert.throws(() => renderDenPrompt(item('{{?x}}hi{{/x}}', [field('x', 'text', false)])), { reason: 'empty' })
})

test('field names and declarations are explicit; reserved JS property names safe', () => {
  assert.equal(isDenPromptFieldName('研究 材料'), true); assert.equal(isDenPromptFieldName('?'), false)
  assert.deepEqual(parseDenPromptBody('{{x}}').names, [])
  const x = item('{{__proto__}}:{{constructor}}', [field('__proto__', 'text', true, 'default'), field('constructor', 'text', true, 'ok')]); assert.equal(renderDenPrompt(x), 'default:ok')
  assert.equal(renderDenPrompt(x, { ['__proto__']: 'new' }), 'new:ok')
})
