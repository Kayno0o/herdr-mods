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

test('never follows a redirect with the session, and says Tilid redirected', async () => {
  let followed = false
  const elsewhere = Bun.serve({ port: 0, fetch: () => {
    followed = true

    return new Response('{}')
  } })
  const tilid = Bun.serve({ port: 0, fetch: () => new Response(null, { status: 302, headers: { Location: `http://127.0.0.1:${elsewhere.port}/` } }) })
  const real = globalThis.fetch

  // the request goes to the local server instead, with every option the code set
  globalThis.fetch = Object.assign(async (_url: string | URL | Request, init?: RequestInit) => real(`http://127.0.0.1:${tilid.port}/`, init), { preconnect: real.preconnect })

  try {
    await expect(advanceTicket({ instance: 'acme', code: 'Shop' }, { number: 12, screen: null, title: 'Week view' }, { from: 'In review', to: 'Ready' })).rejects.toThrow('Tilid redirected')
    expect(followed).toBe(false)
  }
  finally {
    globalThis.fetch = real
    await tilid.stop()
    await elsewhere.stop()
  }
})
