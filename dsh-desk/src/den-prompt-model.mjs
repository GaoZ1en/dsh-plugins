// {{name}} interpolates a value. {{?name}}…{{/name}} includes the entire span
// (including any whitespace inside it) only for a nonblank value. Only exact
// tokens naming an explicitly declared field are interpreted. A backslash before
// an opener preserves the entire literal, including the backslash. Values are
// interpolated once; LaTeX, code, and replacement values are never evaluated.
const DEN_PROMPT_NAME = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N} _.\-]{0,63}$/u
const DEN_PROMPT_CONTROL = /[\u0000-\u001f\u007f]/u
const denPromptFail = (reason, field = '') => {
  const err = new Error(field ? `${reason}: ${field}` : reason)
  err.code = 'invalid'; err.reason = reason; err.field = field; throw err
}
export function isDenPromptFilePath(path) {
  // DSH's quoted @file token preserves path text literally: there is no
  // quote escape, and controls are unrepresentable. No basename, normalization,
  // filesystem resolution or authority lookup is performed on typed values.
  return typeof path === 'string' && path.length <= 4096 && !!path.trim() && !/[\u0000-\u001f\u007f-\u009f"]/u.test(path)
}

export function isDenPromptPickerPath(path) {
  // The scoped workspace picker keeps its more restrictive traversal policy.
  return isDenPromptFilePath(path) && !/\\/u.test(path) && !/^[a-z]:/iu.test(path) &&
    path.split('/').every(part => part.trim() !== '' && part !== '.' && part !== '..')
}

export function isDenPromptFieldName(name) { return typeof name === 'string' && name === name.trim() && DEN_PROMPT_NAME.test(name) }

export function parseDenPromptBody(body, fields = []) {
  if (typeof body !== 'string' || body.includes('\0')) denPromptFail('body')
  const declared = new Set(fields.map(field => field.name)), parts = [], names = new Set(), stack = [{ parts }]
  let start = 0
  for (const match of body.matchAll(/\{\{([?/]?)([\p{L}\p{N}_][\p{L}\p{M}\p{N} _.\-]{0,63})\}\}/gu)) {
    const [token, marker, name] = match
    if (!declared.has(name) || body[match.index - 1] === '\\') continue
    const children = stack.at(-1).parts
    if (match.index > start) children.push(body.slice(start, match.index))
    if (marker === '/') {
      if (stack.length === 1 || stack.pop().name !== name) denPromptFail('syntax', name)
    } else {
      names.add(name)
      if (marker === '?') {
        if (stack.length >= 33) denPromptFail('syntax', name)
        const group = { name, parts: [] }; children.push(group); stack.push(group)
      } else children.push({ name })
    }
    start = match.index + token.length
  }
  if (stack.length !== 1) denPromptFail('syntax', stack.at(-1).name)
  if (start < body.length) parts.push(body.slice(start))
  return { parts, names: [...names] }
}

export function validateDenPromptItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) denPromptFail('item')
  const { id, title, body, workspaceId, pinned, rev, lastUsedAt, fields } = item
  const scalar = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !DEN_PROMPT_CONTROL.test(value)
  if (!scalar(id, 160) || id !== id.trim()) denPromptFail('id')
  if (!scalar(title, 200)) denPromptFail('title')
  if (workspaceId !== null && (!scalar(workspaceId, 4096) || workspaceId !== workspaceId.trim())) denPromptFail('scope')
  if (typeof pinned !== 'boolean' || ![rev, lastUsedAt].every(n => Number.isSafeInteger(n) && n >= 0)) denPromptFail('item')
  if (typeof body !== 'string' || !body.trim()) denPromptFail('body')
  if (!Array.isArray(fields) || fields.length > 32) denPromptFail('fields')
  const seen = new Set()
  const normalized = fields.map(f => {
    if (!f || !isDenPromptFieldName(f.name) || seen.has(f.name)) denPromptFail('fields')
    const { name, type, required, defaultValue } = f; seen.add(name)
    if (!['file', 'text'].includes(type) || typeof required !== 'boolean' || typeof defaultValue !== 'string' || defaultValue.includes('\0')) denPromptFail('fields', name)
    if (type === 'file' && defaultValue !== '' && !isDenPromptFilePath(defaultValue)) denPromptFail('path', name)
    return { name, type, required, defaultValue }
  })
  const used = new Set(parseDenPromptBody(body, normalized).names)
  for (const name of seen) if (!used.has(name)) denPromptFail('unused', name)
  return { id, title: title.trim(), workspaceId, body, fields: normalized, pinned, rev, lastUsedAt }
}

export function renderDenPrompt(item, values = {}) {
  const { fields, body } = validateDenPromptItem(item)
  const rendered = new Map()
  for (const field of fields) {
    const raw = Object.hasOwn(values, field.name) ? values[field.name] : field.defaultValue
    if (typeof raw !== 'string' || raw.includes('\0')) denPromptFail('value', field.name)
    if (!raw.trim()) {
      if (field.required) denPromptFail('required', field.name)
      rendered.set(field.name, ''); continue
    }
    if (field.type === 'file' && !isDenPromptFilePath(raw)) denPromptFail('path', field.name)
    rendered.set(field.name, field.type === 'file' ? `@"${raw}"` : raw)
  }
  const out = []
  function visit(parts) {
    for (const part of parts) {
      if (part.parts) { if (rendered.get(part.name)) visit(part.parts); continue }
      out.push(typeof part === 'string' ? part : rendered.get(part.name))
    }
  }
  visit(parseDenPromptBody(body, fields).parts)
  const result = out.join('')
  if (!result.trim()) denPromptFail('empty')
  return result
}

// The disk envelope stays v1 JSON and the HTTP response stays a JSON array.
// Frame complete values incrementally, leaving their JSON grammar to JSON.parse.
// Neither writer can produce a library that requires one aggregate JS string
// to reopen; only an individual JSON value is materialized for parsing.
export function createDenPromptJsonReader({ envelope = false, mapItem = row => row } = {}) {
  const whitespace = c => c === ' ' || c === '\r' || c === '\n' || c === '\t'
  const invalid = () => { throw new SyntaxError('Invalid prompt library JSON') }
  const data = envelope ? {} : undefined
  let phase = 'root', key, items, value
  function startValue(role, ch) {
    const depth = Number(ch === '{' || ch === '[')
    if (role === 'key' ? ch !== '"' : !depth && ch !== '"' && !/[-0-9ntf]/u.test(ch)) invalid()
    value = { role, depth, quoted: ch === '"', escaped: false, parts: [] }
  }
  function scan(c) {
    if (value.quoted) {
      if (value.escaped) value.escaped = false
      else if (c === '\\') value.escaped = true
      else if (c === '"') { value.quoted = false; if (!value.depth) return 1 }
    } else if (value.depth) {
      if (c === '"') value.quoted = true
      else if (c === '{' || c === '[') value.depth++
      else if ((c === '}' || c === ']') && --value.depth === 0) return 1
    } else if (whitespace(c) || c === ',' || c === '}' || c === ']') return 0
    return -1
  }
  function finishValue() {
    const { role, parts } = value, parsed = JSON.parse(parts.join(''))
    value = undefined
    if (role === 'key') { key = parsed; phase = 'colon'; return }
    if (role === 'item') { items.push(mapItem(parsed)); phase = 'afterItem'; return }
    property(parsed)
  }
  function property(parsed) {
    // Match JSON.parse even for the literal key "__proto__" or duplicate keys.
    Object.defineProperty(data, key, { value: parsed, enumerable: true, writable: true, configurable: true })
    phase = 'afterProperty'
  }
  function finishItems() {
    if (envelope) { property(items); items = undefined }
    else phase = 'finished'
  }
  return {
    write(text) {
      let start = value ? 0 : -1
      for (let i = 0; i < text.length;) {
        const c = text[i]
        if (value) {
          const end = scan(c)
          if (end === -1) { i++; continue }
          i += end
          value.parts.push(text.slice(start, i)); start = -1
          finishValue(); continue
        }
        if (whitespace(c)) { i++; continue }
        if (phase === 'root' && c === (envelope ? '{' : '[')) {
          if (envelope) phase = 'firstKey'
          else { items = []; phase = 'firstItem' }
        } else if (phase === 'firstKey' && c === '}') phase = 'finished'
        else if (phase === 'firstKey' || phase === 'key') { startValue('key', c); start = i }
        else if (phase === 'colon' && c === ':') phase = 'property'
        else if (phase === 'property' && key === 'items' && c === '[') { items = []; phase = 'firstItem' }
        else if (phase === 'property') { startValue('property', c); start = i }
        else if (phase === 'firstItem' && c === ']') finishItems()
        else if (phase === 'firstItem' || phase === 'item') { startValue('item', c); start = i }
        else if (phase === 'afterItem' && c === ',') phase = 'item'
        else if (phase === 'afterItem' && c === ']') finishItems()
        else if (phase === 'afterProperty' && c === ',') phase = 'key'
        else if (phase === 'afterProperty' && c === '}') phase = 'finished'
        else invalid()
        i++
      }
      if (start !== -1 && start < text.length) value.parts.push(text.slice(start))
    },
    finish() {
      if (phase !== 'finished') invalid()
      return envelope ? data : items
    },
  }
}
