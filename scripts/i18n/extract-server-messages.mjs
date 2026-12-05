#!/usr/bin/env node
// Lists the messages the backend sends to users (BusinessException, the services' bad(...)/conflict(...) helpers and the
// plan's limits, the last argument of new Limit(...)) as
// templates: each value joined into the text becomes {0}, {1}, ... in order. The frontend translates a server message by
// matching it against these templates (flowmat_frontend/src/shared/i18n/serverMessages.ts).
//   node scripts/i18n/extract-server-messages.mjs            prints every template, one per line
//   node scripts/i18n/extract-server-messages.mjs --missing  prints only those without a Korean entry
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../', import.meta.url).pathname
const sources = [join(root, 'flowmat_backend/modules'), join(root, 'flowmat_backend/src/main')]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (name.endsWith('.java')) out.push(path)
  }
  return out
}

// The argument text of a call starting at `open` (the index of its '('), with nested parentheses and strings skipped.
function argumentOf(text, open) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      i++
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    } else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return text.slice(open + 1, i)
  }
  return null
}

// The last top-level argument of a call's argument text.
function lastArgument(args) {
  let depth = 0
  let start = 0
  for (let i = 0; i < args.length; i++) {
    const c = args[i]
    if (c === '"') {
      i++
      while (i < args.length && args[i] !== '"') i += args[i] === '\\' ? 2 : 1
    } else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (c === ',' && depth === 0) start = i + 1
  }
  return args.slice(start)
}

// Splits a Java expression on top-level '+' and keeps the string literals; anything else is a value.
function template(expression) {
  const parts = []
  let depth = 0
  let current = ''
  for (let i = 0; i < expression.length; i++) {
    const c = expression[i]
    if (c === '"') {
      let j = i + 1
      while (j < expression.length && expression[j] !== '"') j += expression[j] === '\\' ? 2 : 1
      current += expression.slice(i, j + 1)
      i = j
      continue
    }
    if ('([{'.includes(c)) depth++
    if (')]}'.includes(c)) depth--
    if (c === '+' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else current += c
  }
  parts.push(current.trim())
  if (!parts.some((part) => /^"(?:[^"\\]|\\.)*"$/.test(part))) return null
  let n = 0
  let out = ''
  for (const part of parts) {
    if (/^"(?:[^"\\]|\\.)*"$/.test(part)) out += JSON.parse(part)
    else if (!out.endsWith(`{${n - 1}}`) || n === 0) out += `{${n++}}`
  }
  return out.trim() || null
}

export function serverTemplates() {
  const found = new Set()
  const call = /(?:new BusinessException\(\s*ErrorCode\.[A-Z_]+\s*,|new (?:PlanPreviewResponse\.|FlowDemand\.)?Limit\(|\b(?:bad|badRequest|conflict|invalid|rejected)\()/g
  for (const file of sources.flatMap((dir) => walk(dir))) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(call)) {
      const open = match[0].startsWith('new') ? text.lastIndexOf('(', match.index + match[0].length) : match.index + match[0].length - 1
      const args = argumentOf(text, open)
      if (!args) continue
      const message = match[0].includes('Limit(') ? lastArgument(args)
        : match[0].startsWith('new') ? args.slice(args.indexOf(',') + 1) : args
      const result = template(message.trim())
      if (result && /[a-zA-Z]/.test(result) && result.length > 3) found.add(result)
    }
  }
  return [...found].sort()
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = serverTemplates()
  let list = all
  if (process.argv.includes('--missing')) {
    const table = readFileSync(join(root, 'flowmat_frontend/src/shared/i18n/serverMessages.ko.json'), 'utf8')
    const known = new Set(Object.keys(JSON.parse(table)))
    list = all.filter((one) => !known.has(one))
  }
  for (const one of list) console.log(one)
  console.error(`${list.length} of ${all.length} templates`)
}
