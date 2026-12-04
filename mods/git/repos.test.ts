import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { choose, familyOf, folderOf, repoName } from './repos.js'

// A throwaway git repo, isolated from the person's git config and a GIT_DIR a hook may have exported.
function makeRepo(name = 'repo') {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_'))
      delete process.env[key]
  }

  process.env.GIT_CONFIG_GLOBAL = '/dev/null'
  process.env.GIT_CONFIG_NOSYSTEM = '1'

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'repos-')))
  const dir = join(root, name)
  let tick = 1_800_000_000

  const git = (...args: string[]) => {
    const r = Bun.spawnSync(['git', '-C', dir, ...args], { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, GIT_AUTHOR_DATE: `@${tick} +0000`, GIT_COMMITTER_DATE: `@${tick} +0000` } })

    if (r.exitCode !== 0)
      throw new Error(r.stderr.toString())

    return r.stdout.toString().trim()
  }

  mkdirSync(dir)
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@localhost')

  return {
    dir,
    commit(message: string, files: Record<string, string>) {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true })
        writeFileSync(join(dir, path), text)
      }

      tick += 60
      git('add', '--', ...Object.keys(files))
      git('commit', '-q', '-m', message)

      return git('rev-parse', 'HEAD')
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

function run(cmd: string, args: string[], cwd: string) {
  const r = Bun.spawnSync([cmd, ...args], { cwd, env: process.env })

  return { code: r.exitCode, stdout: r.stdout.toString() }
}

describe('a repo family', () => {
  test('is the outer repo and the gitignored repos inside it, whichever one the focus is in', async () => {
    const outer = makeRepo('shop-docker')

    try {
      outer.commit('compose', { '.gitignore': 'shop/\n', 'compose.yaml': 'services: {}\n' })
      run('git', ['init', '-q', 'shop'], outer.dir)
      run('git', ['init', '-q', 'node_modules/pkg'], outer.dir)
      run('git', ['init', '-q', '.claude/worktrees/x'], outer.dir)
      const inner = join(outer.dir, 'shop')

      const family = await familyOf(outer.dir, run)

      expect(family).toEqual({ outer: outer.dir, repos: [outer.dir, inner] })
      expect(await familyOf(inner, run)).toEqual(family)
      expect(family.repos.map(r => repoName(family, r))).toEqual(['shop-docker', 'shop'])
    }
    finally { outer.cleanup() }
  })

  test('shows the last pick, else the nested repo in focus, else the busiest', () => {
    const family = { outer: '/w/d', repos: ['/w/d', '/w/d/app', '/w/d/api'] }

    expect(choose(family, '/w/d', '/w/d/api', {})).toBe('/w/d/api')
    expect(choose(family, '/w/d/app', null, { '/w/d/api': 3 })).toBe('/w/d/app')
    expect(choose(family, '/w/d', null, { '/w/d/api': 3, '/w/d/app': 1 })).toBe('/w/d/api')
    expect(choose(family, '/w/d', '/gone', {})).toBe('/w/d')
  })
})

describe('the folder a pane shows', () => {
  const space = { id: 's1', folder: '/home/me', tabs: [{ id: 'git' }, { id: 'work' }, { id: 'side' }] }
  const panes = [
    { pane: 'p-git', tab: 'git', mod: 'git', terminal: null, cwd: null },
    { pane: 'p-shell', tab: 'side', terminal: 't1', cwd: '/home/me/notes' },
    { pane: 'p-claude', tab: 'work', terminal: 't2', cwd: '/home/me/zshrc' },
    { pane: 'p-other', tab: 'elsewhere', terminal: 't3', cwd: '/home/me/other' },
  ]
  const agents = [{ pane: 'p-claude', seq: 4 }, { pane: 'p-other', seq: 9 }]

  test('is the focused terminal\'s', () => {
    expect(folderOf(space, { pane: 'p-shell', cwd: null }, panes, agents)).toBe('/home/me/notes')
  })

  test('with its own tab focused, is the space\'s latest agent\'s, not the space\'s folder', () => {
    expect(folderOf(space, { pane: 'p-git', cwd: null }, panes, agents)).toBe('/home/me/zshrc')
  })

  test('with no agent in the space, is one of its terminals\'', () => {
    expect(folderOf(space, { pane: 'p-git', cwd: null }, panes, [])).toBe('/home/me/notes')
  })

  test('with no terminal in the space, is the space\'s folder', () => {
    expect(folderOf(space, { pane: 'p-git', cwd: null }, [panes[0]], [])).toBe('/home/me')
  })

  test('with a layout terminal block focused, is that block\'s', () => {
    expect(folderOf(space, { pane: null, cwd: '/srv/app' }, panes, agents)).toBe('/srv/app')
  })
})
