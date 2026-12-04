import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'bun:test'
import { forgeLinks, hostsIn, knownForges, loadConfig } from './trackers'

const home = mkdtempSync(join(tmpdir(), 'trackers-xdg-'))
const config = mkdtempSync(join(tmpdir(), 'trackers-config-'))
const configJson = join(config, 'config.json')

process.env.HERDR_MODS_CONFIG = config

afterAll(() => {
  rmSync(home, { recursive: true, force: true })
  rmSync(config, { recursive: true, force: true })
})

describe('the config', () => {
  test('is empty without a config.json', () => {
    expect(loadConfig()).toEqual({})
  })

  test('names its file when it holds no JSON, and the setting of the wrong type', () => {
    try {
      writeFileSync(configJson, '{ nope')
      expect(() => loadConfig()).toThrow('config.json is no valid JSON')
      writeFileSync(configJson, JSON.stringify({ tilid: { defaultInstance: 3 } }))
      expect(() => loadConfig()).toThrow('config.json: expected tilid.defaultInstance: a string')
      writeFileSync(configJson, JSON.stringify({ forge: { hosts: 'git.example.org' } }))
      expect(() => loadConfig()).toThrow('expected forge.hosts: an array of strings')
      writeFileSync(configJson, JSON.stringify({ forge: { links: { a: 1 } } }))
      expect(() => loadConfig()).toThrow('expected forge.links: an object of strings')
      writeFileSync(configJson, JSON.stringify({ tilid: { defaultInstance: 'acme' } }))
      expect(loadConfig()).toEqual({ tilid: { defaultInstance: 'acme' } })
    }
    finally { rmSync(configJson, { force: true }) }
  })
})

describe('the known forges', () => {
  test('reads the hosts of tea\'s logins and of a gt hosts file, whatever its layout', () => {
    const tea = 'logins:\n    - name: home\n      url: https://git.example.org\n      token: x\n      ssh_host: git.example.org\n'
    const gt = 'hosts:\n  forge.example.com:\n    user: me\n  "https://code.example.net":\n    ssh_host: code.example.net:22\n'

    expect(hostsIn(tea)).toEqual(['https://git.example.org', 'git.example.org'])
    expect(hostsIn(gt).sort()).toEqual(['code.example.net:22', 'forge.example.com', 'https://code.example.net'])
  })

  test('links each host to its login\'s web address, a configured link winning', () => {
    expect(forgeLinks(['git.example.org:22', 'http://git.example.org:3000/', 'Forge.Example.com'], { 'git.home.lan': 'https://git.example.org/' })).toEqual({
      'git.example.org': 'http://git.example.org:3000',
      'forge.example.com': 'https://forge.example.com',
      'git.home.lan': 'https://git.example.org',
    })
  })

  test('skips a host it cannot read as an address instead of losing every link', () => {
    expect(forgeLinks(['https://a b.org', 'https://ex.org:99999', 'forge.example.com'])).toEqual({ 'forge.example.com': 'https://forge.example.com' })
  })

  test('gathers tea, gt, the environment and the config, beside the public kaynooo forge, as the git mod asks for them', () => {
    const was = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, GITEA_INSTANCE_URL: process.env.GITEA_INSTANCE_URL, GITEA_CLI_HOST: process.env.GITEA_CLI_HOST }

    mkdirSync(join(home, 'tea'), { recursive: true })
    mkdirSync(join(home, 'gitea-cli'), { recursive: true })
    writeFileSync(join(home, 'tea', 'config.yml'), 'logins:\n  - url: https://tea.example.org\n')
    writeFileSync(join(home, 'gitea-cli', 'hosts.yml'), 'gt.example.org:\n  token: x\n')
    process.env.XDG_CONFIG_HOME = home
    process.env.GITEA_INSTANCE_URL = 'https://env.example.org'
    delete process.env.GITEA_CLI_HOST

    try {
      expect(Object.keys(knownForges({ forge: { hosts: ['own.example.org'] } })).sort()).toEqual(['env.example.org', 'git.kaynooo.fr', 'gt.example.org', 'own.example.org', 'tea.example.org'])

      writeFileSync(configJson, JSON.stringify({ tilid: { defaultInstance: 'acme' }, forge: { links: { 'git.home.lan': 'https://git.example.org' } } }))
      const r = Bun.spawnSync(['bun', join(import.meta.dir, 'trackers.ts')], { stdout: 'pipe', stderr: 'pipe', env: process.env })

      expect(r.stderr.toString()).toBe('')
      expect(JSON.parse(r.stdout.toString())).toEqual({
        forges: { 'git.kaynooo.fr': 'https://git.kaynooo.fr', 'tea.example.org': 'https://tea.example.org', 'gt.example.org': 'https://gt.example.org', 'env.example.org': 'https://env.example.org', 'git.home.lan': 'https://git.example.org' },
        tilid: 'acme',
      })
    }
    finally {
      rmSync(configJson, { force: true })

      for (const [key, value] of Object.entries(was)) {
        if (value === undefined)
          delete process.env[key]
        else
          process.env[key] = value
      }
    }
  })
})
