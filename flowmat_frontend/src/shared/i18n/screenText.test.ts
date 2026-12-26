import ts from 'typescript'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Words written straight into a screen (JSX text, a visible attribute, a literal shown in JSX) stay English on the
// Korean screen. New ones fail here. The files that still have some are listed below; a PR that translates one takes
// it off the list. Sentences built in model files have their own check further down.

const pages = join(__dirname, '..', '..', 'pages')
const features = join(__dirname, '..', '..', 'features')
/** Every source file of the screens: pages by their path below pages/, the rest as features/.... */
const screenFiles = () => [
  ...files(pages).map((file) => [file.slice(pages.length + 1), file] as const),
  ...files(features).map((file) => [`features/${file.slice(features.length + 1)}`, file] as const),
]
/** Other work owns these screens. */
const elsewhere = ['billing/', 'drawing/', 'editor-demo/']
const NOT_YET: string[] = [
  'home/ui/HomeRoute.tsx',
]

const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)])

const visibleAttributes = /^(aria-label|title|placeholder|alt|label|message|legend)$/
/** A word with small letters: LOT, BOM, CSV and HTTP alone read the same in both languages. */
const word = /[A-Z][a-z]+|[a-z]{2,}/
/** Text written in Korean already, with an English name in it. */
const korean = /[가-힣]/
/** An example to type: an address, an e-mail or a time zone, the same in both languages. */
const example = /^https?:\/\/|@example\.com$|^[A-Z][a-z]+\/[A-Z][a-z_]+$/

/**
 * Constants whose words are written in them ({ label: 'Ledger' }, or [key, 'Group'] pairs in a *_LABELS table): shown
 * as they are, they stay English. A getter that calls t() is not one of them.
 */
const literalLabels = new Set<string>()
for (const [, file] of screenFiles()) {
  if (!/\.tsx?$/.test(file) || file.includes('.test.')) continue
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const holds = (node: ts.Node): boolean => (ts.isPropertyAssignment(node) && node.name.getText(source) === 'label'
    && ts.isStringLiteralLike(node.initializer) && word.test(node.initializer.text))
    || (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && node.elements.every(ts.isStringLiteralLike)
      && word.test((node.elements[1] as ts.StringLiteral).text))
    || (ts.forEachChild(node, (child) => holds(child) || undefined) ?? false)
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const one of statement.declarationList.declarations) {
      if (/^[A-Z][A-Z_]+$/.test(one.name.getText(source)) && one.initializer && holds(one.initializer)) {
        literalLabels.add(one.name.getText(source))
      }
    }
  }
}

function untranslated(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const shown = (node: ts.Expression | undefined) => {
    if (!node) return
    if (ts.isStringLiteralLike(node)) { if (word.test(node.text)) found.push(node.text) }
    else if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}')
      if (word.test(text)) found.push(text)
    } else if (ts.isConditionalExpression(node)) { shown(node.whenTrue); shown(node.whenFalse) }
    else if (ts.isParenthesizedExpression(node)) shown(node.expression)
    else if (ts.isBinaryExpression(node) && ['&&', '||', '??'].includes(node.operatorToken.getText(source))) shown(node.right)
  }
  /** A word taken out of a list of them, such as DAYS.map(([day, label]) => ...{label}). */
  const fromList = (name: ts.Identifier) => {
    for (let node: ts.Node = name.parent; node; node = node.parent) {
      if (!ts.isArrowFunction(node) || !node.parameters.some((parameter) => parameter.name.getText(source).split(/\W+/).includes(name.text))) continue
      const call = node.parent
      if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'map') return false
      const list = call.expression.expression.getText(source)
      return /^[A-Z_]*(DAYS|DAY_NAMES|WEEKDAYS|LABELS|_NAMES)$/.test(list) || /^\(?\[[\s\S]*['"][A-Z][a-z]+ /.test(list)
    }
    return false
  }
  /** The constant a name stands for: the list it is mapped over, or the entry picked from it. */
  const constantOf = (name: ts.Identifier): string | null => {
    for (let node: ts.Node = name.parent; node; node = node.parent) {
      if (ts.isArrowFunction(node) && node.parameters.some((one) => one.name.getText(source).split(/\W+/).includes(name.text))) {
        const call = node.parent
        return ts.isCallExpression(call) ? /^([A-Z][A-Z_]+)\b/.exec(call.expression.getText(source))?.[1] ?? null : null
      }
      if (ts.isBlock(node) || ts.isSourceFile(node)) {
        for (const statement of node.statements) {
          if (!ts.isVariableStatement(statement)) continue
          const one = statement.declarationList.declarations.find((each) => each.name.getText(source) === name.text)
          if (one?.initializer) return /^([A-Z][A-Z_]+)[[.]/.exec(one.initializer.getText(source))?.[1] ?? null
        }
      }
    }
    return null
  }
  /** option.label (or a destructured label) taken from such a constant and drawn without t(). */
  const rawLabel = (node: ts.Expression): boolean => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'label') {
      const from = node.expression
      if (ts.isIdentifier(from)) return literalLabels.has(constantOf(from) ?? '')
      return literalLabels.has(/^([A-Z][A-Z_]+)\[/.exec(from.getText(source))?.[1] ?? '')
    }
    return ts.isIdentifier(node) && node.text === 'label' && literalLabels.has(constantOf(node) ?? '')
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxExpression(node) && node.expression && rawLabel(node.expression)
      && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)
        || (ts.isJsxAttribute(node.parent) && visibleAttributes.test(node.parent.name.getText(source))))) {
      found.push(`{${node.expression.getText(source)}}`)
    }
    if (ts.isJsxExpression(node) && node.expression && ts.isIdentifier(node.expression)
      && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) && !/^(value|json)$/.test(node.expression.text)
      && fromList(node.expression)) {
      found.push(`{${node.expression.text}}`)
    }
    // A table of names (X_LABELS[key]) shown as it is stays English.
    if (ts.isElementAccessExpression(node) && /_LABELS$/.test(node.expression.getText(source))
      && ts.isJsxExpression(node.parent)) found.push(node.getText(source))
    if (ts.isJsxText(node)) { if (word.test(node.text)) found.push(node.text.replace(/\s+/g, ' ').trim()) }
    else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) shown(node.expression)
    else if (ts.isJsxAttribute(node) && visibleAttributes.test(node.name.getText(source)) && node.initializer) {
      if (ts.isJsxExpression(node.initializer)) shown(node.initializer.expression)
      else if (ts.isStringLiteral(node.initializer)) shown(node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found.filter((text) => !korean.test(text) && !example.test(text))
}

describe('text on the screens', () => {
  const found = new Map(screenFiles()
    .filter(([name]) => name.endsWith('.tsx') && !name.includes('.test.') && !elsewhere.some((folder) => name.startsWith(folder)))
    .map(([name, file]) => [name, untranslated(file)] as const))

  it('goes through t(), except in the files still to be translated', () => {
    const unexpected = [...found].filter(([name, words]) => words.length > 0 && !NOT_YET.includes(name))
      .map(([name, words]) => `${name}: ${words.slice(0, 5).join(' | ')}`)
    expect(unexpected).toEqual([])
  })

  it('lists no file that is already done', () => {
    expect(NOT_YET.filter((name) => !found.get(name)?.length)).toEqual([])
  })
})

// Sentences the model files build for the screens are seen here: a string with a space and two English words or more
// that is not the text given to t(). Markup (SVG, print pages) is left out. Files still to be done are listed below.
const MODEL_NOT_YET: string[] = [
  'features/sample-start/model/draft.ts',
  'features/sample-start/model/samples.ts',
  'account/model/passwordChange.ts',
  'home/model/notificationModel.ts',
  'inventory/model/workInstructionModel.ts',
  'sequence/model/sequenceModel.ts',
]

/** Markup, a style rule, a media query or a list of class names. */
const notWords = /<|="|\{\s*[a-z-]+\s*:|^\(|^\s*([a-z]+-[a-z{}-]*(\s+|$))+$/

function modelSentences(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    // Imports, types and patterns are never shown; neither is the text t() looks up (its values are).
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node) || ts.isRegularExpressionLiteral(node)) return
    // A symbol's description is for the debugger.
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'Symbol') return
    // Tables of names are looked up with t(name) where they are shown.
    if (ts.isVariableDeclaration(node) && /(_LABELS|^NUMBERS)$/.test(node.name.getText(source))) return
    if (ts.isCallExpression(node) && ['t', 'nameOf'].includes(node.expression.getText(source))) {
      node.arguments.slice(1).forEach(visit)
      return
    }
    const text = ts.isStringLiteralLike(node) ? node.text
      : ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}')
        : null
    if (text !== null && /\S \S/.test(text) && !notWords.test(text) && (text.match(/[A-Za-z]{2,}/g) ?? []).length >= 2) found.push(text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('sentences in the model files', () => {
  const found = new Map(screenFiles()
    .filter(([name]) => name.includes('/model/') && name.endsWith('.ts') && !name.includes('.test.')
      && !elsewhere.some((folder) => name.startsWith(folder)))
    .map(([name, file]) => [name, modelSentences(file)] as const))

  it('go through t(), except in the files still to be translated', () => {
    const unexpected = [...found].filter(([name, words]) => words.length > 0 && !MODEL_NOT_YET.includes(name))
      .map(([name, words]) => `${name}: ${words.slice(0, 5).join(' | ')}`)
    expect(unexpected).toEqual([])
  })

  it('lists no file that is already done', () => {
    expect(MODEL_NOT_YET.filter((name) => !found.get(name)?.length)).toEqual([])
  })
})
