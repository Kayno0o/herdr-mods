// What setup changes in a person's Herdr files, apart from the writing: each step answers the new content and what it did, so it can be shown and tested.

import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

export type Keys = Record<string, Record<string, unknown>>

export interface Merged<T> {
  value: T
  // one line per change, for the setup's report
  changed: string[]
  // what was left alone because the person already uses it differently
  kept: string[]
}

// Adds the mods' keys to the person's, never replacing a key they bound to something else.
export function mergeKeys(current: Keys, wanted: Keys): Merged<Keys> {
  const value: Keys = structuredClone(current)
  const changed: string[] = []
  const kept: string[] = []

  for (const [section, keys] of Object.entries(wanted)) {
    const into = (value[section] ??= {})

    for (const [key, action] of Object.entries(keys)) {
      if (!(key in into)) {
        into[key] = action
        changed.push(`${section} ${key}: ${JSON.stringify(action)}`)
      }
      else if (JSON.stringify(into[key]) !== JSON.stringify(action)) {
        kept.push(`${section} ${key} stays ${JSON.stringify(into[key])}, the mods wanted ${JSON.stringify(action)}`)
      }
    }
  }

  return { value, changed, kept }
}

interface Node {
  mod?: string
  [key: string]: unknown
}

// Shows the git mod where the layout had Herdr's Changes panel.
export function patchLayout(layout: Node): Merged<Node> {
  const value: Node = structuredClone(layout)
  const changed: string[] = []

  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object')
      return

    const entry = node as Node

    if (entry.mod === 'changes') {
      entry.mod = 'git'
      changed.push('the Changes panel shows the git mod')
    }

    for (const child of Object.values(entry))
      visit(child)
  }

  visit(value)

  return { value, changed, kept: [] }
}

// Writes `content` as a regular file at `target`, replacing a symlink left by an older setup instead of writing through it; a file already holding it is left alone so Herdr reloads nothing for nothing.
export function copyFile(target: string, content: Buffer): void {
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
    rmSync(target)

  if (!existsSync(target) || !readFileSync(target).equals(content))
    writeFileSync(target, content)
}
