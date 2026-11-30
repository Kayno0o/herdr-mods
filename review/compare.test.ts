import type { Inbox, Shot } from './types'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { comparePage, writeCompare } from './compare'
import { emptyInbox } from './inbox'
import { shotsDir } from './store'
import './testing'

process.env.HERDR_REVIEWS = mkdtempSync(join(tmpdir(), 'review-compare-'))

const shot = (id: string, extra: Partial<Shot> = {}): Shot => ({ id, item: '#7', label: `screen ${id}`, route: null, before: `${id}-before.png`, after: `${id}-after.png`, ...extra })

function inboxWith(shots: Shot[]): Inbox {
  const inbox = { ...emptyInbox('APP'), shots }

  mkdirSync(shotsDir('APP'), { recursive: true })

  for (const s of shots) {
    for (const file of [s.before, s.after].filter(Boolean))
      writeFileSync(join(shotsDir('APP'), file!), `pixels of ${file}`)
  }

  return inbox
}

// A gallery of the tests' own on a free port, its pages kept in a throwaway folder; answers once it serves.
async function throwawayGallery() {
  const data = mkdtempSync(join(tmpdir(), 'review-art-'))
  const probe = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = probe.port

  await probe.stop(true)
  const gallery = Bun.spawn(['art', 'gallery', `--port=${port}`, '--host=127.0.0.1'], { env: { ...process.env, ART_DATA: data, XDG_CONFIG_HOME: data }, stdout: 'pipe', stderr: 'inherit' })
  let said = ''

  for await (const chunk of gallery.stdout.pipeThrough(new TextDecoderStream())) {
    said += chunk

    if (said.includes('gallery on'))
      break
  }

  if (!said.includes('gallery on'))
    throw new Error(`art gallery did not start: ${said}`)

  return { url: `http://127.0.0.1:${port}`, data, stop: () => gallery.kill() }
}

describe.skipIf(!Bun.which('art'))('writeCompare', () => {
  let gallery: Awaited<ReturnType<typeof throwawayGallery>>

  beforeAll(async () => {
    gallery = await throwawayGallery()
    process.env.ART_URL = gallery.url
  })

  afterAll(() => gallery.stop())

  test('puts the item\'s complete pairs on one page, leaving out a failed, a new and a video shot', () => {
    const inbox = inboxWith([shot('s001'), shot('s002', { error: 'after: timeout' }), shot('s003', { before: null }), shot('s004', { before: 's004-before.webm', after: 's004-after.webm' }), shot('s005', { item: '#8' })])
    const out = writeCompare(inbox, '#7', '#7 Week view')!
    const html = readFileSync(out, 'utf8')

    expect(out).toBe(comparePage('APP', '#7'))
    expect(html).toContain('"label":"screen s001"')
    expect(html).toContain(btoa('pixels of s001-after.png'))
    expect(html).not.toContain('screen s002')
    expect(html).not.toContain('screen s003')
    expect(html).not.toContain('screen s004')
    expect(html).not.toContain('screen s005')
  })

  test('drops the page once the item has no pair left to compare', () => {
    expect(writeCompare(inboxWith([shot('s001')]), '#7', '#7')).not.toBeNull()
    expect(writeCompare(inboxWith([shot('s001', { error: 'before: blank page' })]), '#7', '#7')).toBeNull()
    expect(existsSync(comparePage('APP', '#7'))).toBe(false)
  })

  test('lists its page in a throwaway gallery, never the person\'s own', () => {
    writeCompare(inboxWith([shot('s001')]), '#7', '#7 Gallery')
    const titles = new Database(join(gallery.data, 'art.db'), { readonly: true }).query('select title from pages').all()

    expect(titles).toContainEqual({ title: '#7 Gallery' })
  })
})
