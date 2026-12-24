import ts from 'typescript'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { setLanguageForTest } from './language'
import { t } from './t'

// A sentence is translated as a whole. An English word handed in as a value stays English on the Korean screen, so a
// value written as a literal (or a choice between literals) has to go through t() or nameOf() itself.

const root = join(__dirname, '..', '..')
const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)])

/** The English words a value expression can put on the screen by itself. */
function words(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return /[A-Za-z]{2,}/.test(node.text) ? [node.text] : []
  if (ts.isParenthesizedExpression(node)) return words(node.expression)
  if (ts.isConditionalExpression(node)) return [...words(node.whenTrue), ...words(node.whenFalse)]
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return words(node.right)
  return []
}

describe('values put into translated sentences', () => {
  it('are never bare English words', () => {
    const found: string[] = []
    for (const file of files(root).filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
          const values = node.arguments[1]
          if (values && ts.isObjectLiteralExpression(values)) {
            for (const property of values.properties) {
              if (ts.isPropertyAssignment(property)) {
                for (const word of words(property.initializer)) found.push(`${file.slice(root.length)}: ${word}`)
              }
            }
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(found).toEqual([])
  })
})

describe('sentences that used to take an English word', () => {
  it('read in Korean with nothing English left', () => {
    setLanguageForTest('ko')
    const sentences = [
      t('{minutes} min more than planned', { minutes: 5 }),
      t('{count} short before their orders arrive', { count: 3 }),
      t('Pin the connection from {process}', { process: '혼합' }),
      t('Trace {count} upstream processes', { count: 3 }),
      t('Chapter {label} now shows {count} processes', { label: '3장', count: 3 }),
      t('Deleted chapter {label}', { label: t('Chapter {number}', { number: 3 }) }),
      t('{count} {noun}', { count: 2, noun: t('reachable destinations') }),
      t('Add {count} materials', { count: 3 }),
    ]
    setLanguageForTest('en')
    expect(sentences.filter((sentence) => /[A-Za-z]/.test(sentence))).toEqual([])
  })
})
