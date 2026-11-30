import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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

test('writes a renewed session back without losing what else the Tilid MCP keeps in the file', async () => {
  writeFileSync(tokens, JSON.stringify({ cookie: 'nuxt-session=old', email: 'me@example.org' }))
  const real = globalThis.fetch

  globalThis.fetch = Object.assign(async () => new Response(JSON.stringify({ status: { value: 'Done' } }), { headers: { 'Set-Cookie': 'nuxt-session=new; Path=/; HttpOnly' } }), { preconnect: real.preconnect })

  try {
    await advanceTicket({ instance: 'acme', code: 'Shop' }, { number: 12, screen: null, title: 'Week view' }, { from: 'In review', to: 'Ready' })
  }
  finally { globalThis.fetch = real }

  expect(JSON.parse(readFileSync(tokens, 'utf8'))).toEqual({ cookie: 'nuxt-session=new', email: 'me@example.org' })
  expect(statSync(tokens).mode & 0o777).toBe(0o600)
})
