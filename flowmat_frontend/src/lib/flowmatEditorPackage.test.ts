import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The editor is the `@dev-forge-regime/flowmat-editor` package (source: Dev-Forge-Regime/flowmat-editor). FlowMat pins
 * one exact build and keeps no copy of its source: change the editor in its repository, then bump the pin here. Until
 * 0.2.0 is on npm the build is a tarball in `vendor/` (vendor/README.md), pinned by the lock file's integrity.
 */
const PACKAGE = '@dev-forge-regime/flowmat-editor'
const VERSION = '0.2.0'
const TARBALL = 'vendor/flowmat-editor-0.2.0-486cdd7.tgz'
const SRC = join(process.cwd(), 'src')

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

describe('the flowmat-editor package', () => {
  it('is pinned to one exact build and that build is installed', () => {
    expect(JSON.parse(read('package.json')).dependencies[PACKAGE]).toBe(`file:${TARBALL}`)
    expect(JSON.parse(read(`node_modules/${PACKAGE}/package.json`)).version).toBe(VERSION)

    const tarball = readFileSync(join(process.cwd(), TARBALL))
    const locked = JSON.parse(read('package-lock.json')).packages[`node_modules/${PACKAGE}`]
    expect(locked.resolved).toBe(`file:${TARBALL}`)
    expect(locked.integrity).toBe(`sha512-${createHash('sha512').update(tarball).digest('base64')}`)
    expect(read('vendor/README.md')).toContain(createHash('sha256').update(tarball).digest('hex'))
  })

  it('has no copy left in the source tree', () => {
    expect(existsSync(join(SRC, 'lib', 'flowmat-editor'))).toBe(false)
  })

  it('is imported only through its entry points', () => {
    const entries = [PACKAGE, `${PACKAGE}/react`, `${PACKAGE}/dxf`, `${PACKAGE}/locales/ko`]
    const deep = sourceFiles(SRC)
      .flatMap((file) => [...readFileSync(file, 'utf8')
        .matchAll(/(?:from|import\()\s*['"](@dev-forge-regime\/flowmat-editor[^'"]*)['"]/g)])
      .map((match) => match[1])
      .filter((specifier) => !entries.includes(specifier))
    expect(deep).toEqual([])
  })
})
