import type { Commit, Ticket } from './types'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { commitInfo, git, orphaned, patchId } from './git'
import { FEATURE_BRANCH, fileCommit, pruneApproved } from './inbox'
import { createFor, load, locate, shotsDir, update } from './store'
import { autosquashTarget, ticketsIn } from './tickets'

const AUTOSQUASH_DEPTH = 500
// below the 30 days pruneApproved keeps an approved item, so a pruned commit is too old to come back; one rebased or amended since gets a new date and comes back unapproved
const SYNC_DAYS = 14
const SYNC_MAX = 200
const FIELD = '\x1F'
const RECORD = '\x1E'

// The branch checked out in `path`, null when detached.
const currentBranch = (path: string) => git(path, ['symbolic-ref', '--short', '-q', 'HEAD'], { ok: [0, 1] }).trim() || null

// The branch an older commit was made on, as far as the branches holding it tell: a feature branch when no other holds it, as one a feature branched from is made before it, else the one checked out among the others.
function branchOf(path: string, sha: string, current: string | null): string | null {
  const holding = git(path, ['branch', '--contains', sha, '--format=%(refname:short)'], { ok: [0, 129] }).split('\n').filter(Boolean)
  const others = holding.filter(b => !FEATURE_BRANCH.test(b))

  if (!others.length && holding.length)
    return holding[0]!

  return current && others.includes(current) ? current : others[0] ?? null
}

// A `fixup!` commit names no ticket itself: it takes the tickets of the commit it fixes, looked up in the inbox, else in the history before it.
function autosquashTickets(path: string, sha: string, target: string, held: Commit[]): Ticket[] {
  const known = held.findLast(c => c.subject === target)

  if (known)
    return known.tickets

  const log = git(path, ['log', '-n', String(AUTOSQUASH_DEPTH), `--format=%s${FIELD}%b${RECORD}`, `${sha}^`], { ok: [0, 128] })
  const found = log.split(RECORD).map(entry => entry.trim().split(FIELD)).find(([subject]) => subject === target)

  return found ? ticketsIn(found[1] ?? '') : []
}

export interface Added {
  project: string
  sha: string
  // the ticket it went under, or the sha for a loose commit
  items: string[]
  result: 'added' | 'held' | 'replaced'
}

// A merge has nothing of its own to review: skipping one is expected, not a failure.
export class MergeCommit extends Error {}

// Files a commit of the repo holding `dir` into its project's inbox, created on the first one.
export function addCommit(dir: string, rev = 'HEAD', terminal: string | null = null): Added {
  const at = locate(dir)
  const info = commitInfo(at.path, rev)

  if (info.parents.length > 1)
    throw new MergeCommit(`${info.sha.slice(0, 8)} is a merge: it has no diff of its own to review`)

  const id = patchId(at.path, info.sha)

  return update(at.project, (inbox) => {
    const target = autosquashTarget(info.subject)
    const tickets = ticketsIn(info.body)
    const commit: Commit = {
      ...info,
      repo: at.repo,
      tickets: tickets.length || !target ? tickets : autosquashTickets(at.path, info.sha, target, inbox.commits),
      filed: false,
      patchId: id,
      copies: [],
      terminal,
      branch: currentBranch(at.path),
    }

    inbox.repos[at.repo] = at.path
    inbox.tilid = at.tilid ?? inbox.tilid

    const result = fileCommit(inbox, commit, held => (Boolean(id) && held.patchId === id) || (held.subject === info.subject && orphaned(at.path, held.sha)))
    const filed = inbox.commits.find(c => c.sha === info.sha || c.copies.includes(info.sha))!

    return { project: at.project, sha: info.sha, items: filed.tickets.length ? filed.tickets.map(t => `#${t.number}`) : [filed.sha], result }
  }, createFor(at))
}

// Files the commits of the branch checked out in `dir` that no remote holds yet, made in the last two weeks and not in the inbox: commits made in a terminal, rebased copies and any the hook could not read from an output get in this way.
export function syncRepo(dir: string): Added[] {
  const at = locate(dir)
  const held = new Set(load(at.project)?.commits.flatMap(c => [c.sha, ...c.copies]) ?? [])
  // 128: a branch with no commit yet
  const listed = git(dir, ['rev-list', '--reverse', '--no-merges', `--max-count=${SYNC_MAX}`, `--since=${SYNC_DAYS}.days`, 'HEAD', '--not', '--remotes'], { ok: [0, 128] })

  const added = listed.split('\n').filter(sha => sha && !held.has(sha)).map(sha => addCommit(dir, sha))

  backfillBranches(dir)
  prune(at.project)

  return added
}

// Approved items a month old leave the inbox, their shot files with them; checked on a copy first, so an inbox with nothing to drop is not rewritten.
function prune(project: string) {
  const inbox = load(project)

  if (!inbox || !pruneApproved(structuredClone(inbox)).changed)
    return

  const { files } = update(project, held => pruneApproved(held))

  for (const file of files)
    rmSync(join(shotsDir(project), file), { force: true })
}

// Commits filed before the inbox kept branches get theirs once, the last two weeks' only.
function backfillBranches(dir: string) {
  const at = locate(dir)
  const since = Date.now() / 1000 - SYNC_DAYS * 86400
  const missing = load(at.project)?.commits.filter(c => c.repo === at.repo && c.branch === undefined && c.ts >= since) ?? []

  if (!missing.length)
    return

  const current = currentBranch(at.path)
  const found = new Map(missing.map(c => [c.sha, branchOf(at.path, c.sha, current)]))

  update(at.project, (inbox) => {
    for (const c of inbox.commits) {
      if (found.has(c.sha))
        c.branch = found.get(c.sha)!
    }
  })
}
