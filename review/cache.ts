// What review keeps under ~/.cache/herdr-mods (net diffs, and the git objects computing them writes): all of it can be computed again,
// so what has not been used for a month is dropped, the folder swept at most once a day.
import { mkdirSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DAY_MS = 24 * 60 * 60 * 1000
const KEEP_MS = 30 * DAY_MS
const SWEPT = '.swept'

export const cacheDir = () => join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'herdr-mods')

export function sweepCache() {
  const root = cacheDir()
  const marker = join(root, SWEPT)
  const now = Date.now()

  if (now - (statSync(marker, { throwIfNoEntry: false })?.mtimeMs ?? 0) < DAY_MS)
    return

  mkdirSync(root, { recursive: true })
  writeFileSync(marker, '')

  const entries = readdirSync(root, { recursive: true, withFileTypes: true })

  for (const entry of entries) {
    const file = join(entry.parentPath, entry.name)

    if (entry.isFile() && entry.name !== SWEPT && now - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? now) > KEEP_MS)
      rmSync(file, { force: true })
  }

  // then the folders this left empty, deepest first; one still holding files stays
  const folders = entries.filter(entry => entry.isDirectory()).map(entry => join(entry.parentPath, entry.name))

  for (const folder of folders.sort((a, b) => b.length - a.length)) {
    try {
      rmdirSync(folder)
    }
    catch {}
  }
}
