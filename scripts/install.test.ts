import { lstatSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { copyFile, mergeKeys, patchLayout } from './install'

describe('mergeKeys', () => {
  test('adds a missing key and keeps one the person bound to something else', () => {
    const merged = mergeKeys({ global: { 'ctrl-shift-r': 'layout.reset' } }, { global: { 'ctrl-shift-r': 'git.open', 'ctrl-shift-g': 'git.open' }, terminal: { 'alt-r': 'git.open' } })

    expect(merged.value).toEqual({ global: { 'ctrl-shift-r': 'layout.reset', 'ctrl-shift-g': 'git.open' }, terminal: { 'alt-r': 'git.open' } })
    expect(merged.changed).toHaveLength(2)
    expect(merged.kept).toEqual(['global ctrl-shift-r stays "layout.reset", the mods wanted "git.open"'])
  })

  test('changes nothing on a second run', () => {
    const wanted = { global: { 'ctrl-shift-r': 'git.open' } }

    expect(mergeKeys(mergeKeys({}, wanted).value, wanted)).toEqual({ value: wanted, changed: [], kept: [] })
  })
})

describe('patchLayout', () => {
  const layout = { id: 'root', children: [{ id: 'side', children: [{ content: { mod: 'changes' } }, { content: { mod: 'files' } }] }] }

  test('swaps Herdr\'s Changes panel for the git mod', () => {
    const { value, changed } = patchLayout(layout)

    expect(JSON.stringify(value)).not.toContain('"changes"')
    expect(changed).toHaveLength(1)
    expect(layout.children[0]!.children[0]!.content.mod).toBe('changes')
  })

  test('changes nothing on a second run', () => {
    const once = patchLayout(layout).value

    expect(patchLayout(once)).toEqual({ value: once, changed: [], kept: [] })
  })
})

describe('copyFile', () => {
  test('replaces a symlink with a regular file and leaves its target untouched', () => {
    const dir = mkdtempSync(join(tmpdir(), 'copy-'))
    const source = join(dir, 'source.js')
    const target = join(dir, 'main.js')

    writeFileSync(source, 'old')
    symlinkSync(source, target)
    copyFile(target, Buffer.from('new'))

    expect(lstatSync(target).isSymbolicLink()).toBe(false)
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readFileSync(source, 'utf8')).toBe('old')
  })
})
