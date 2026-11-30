import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'bun:test'
import { advanceTicket } from './tilid'

const tokens = join(mkdtempSync(join(tmpdir(), 'review-tilid-')), 'tokens.json')

writeFileSync(tokens, JSON.stringify({ cookie: 'nuxt-session=secret' }))
process.env.TILID_TOKEN_FILE = tokens

test('refuses an inbox whose Tilid instance would send the session to another host', async () => {
  const ticket = { number: 12, screen: null, title: 'Week view' }

  await expect(advanceTicket({ instance: 'evil.example#', code: 'Shop' }, ticket, { from: 'In review', to: 'Ready' })).rejects.toThrow('not a Tilid instance: evil.example#')
})
