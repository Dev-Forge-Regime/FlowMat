import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The editor is the published `@dev-forge-regime/flowmat-editor` package (source: Dev-Forge-Regime/flowmat-editor).
 * FlowMat pins one exact version and keeps no copy of it: change the editor in its repository, release a new version
 * there, then bump the pin here.
 */
const PACKAGE = '@dev-forge-regime/flowmat-editor'
const PINNED = '0.1.1'
const SRC = join(process.cwd(), 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

describe('the flowmat-editor package', () => {
  it('is pinned to one exact version and that version is installed', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'))
    expect(manifest.dependencies[PACKAGE]).toBe(PINNED)
    const installed = JSON.parse(readFileSync(join(process.cwd(), 'node_modules', PACKAGE, 'package.json'), 'utf8'))
    expect(installed.version).toBe(PINNED)
  })

  it('has no copy left in the source tree', () => {
    expect(existsSync(join(SRC, 'lib', 'flowmat-editor'))).toBe(false)
  })

  it('is imported only through its two entry points', () => {
    const deep = sourceFiles(SRC)
      .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/from\s+['"](@dev-forge-regime\/flowmat-editor[^'"]*)['"]/g)])
      .map((match) => match[1])
      .filter((specifier) => specifier !== PACKAGE && specifier !== `${PACKAGE}/react`)
    expect(deep).toEqual([])
  })
})
