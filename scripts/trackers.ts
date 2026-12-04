#!/usr/bin/env bun
// What the git mod needs from the user's own settings to link a commit's ticket lines: the forge hosts and the Tilid instance a `.tilidrc` naming none is on, printed as JSON.
// The settings live in `config.json` of $HERDR_MODS_CONFIG else $XDG_CONFIG_HOME/herdr-mods, never in the checkout.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Config {
  tilid?: {
    // the instance a `.tilidrc` naming none is on, `<instance>.tilid.io`
    defaultInstance?: string
  }
  forge?: {
    // Forgejo or Gitea hosts beside the logins of tea and gt, whose issues a ticket line links to
    hosts?: string[]
    // the web address to link instead of a host's own, for a host reached under a private name: { "git.home.lan": "https://git.example.org" }
    links?: Record<string, string>
  }
}

const KNOWN = ['https://git.kaynooo.fr']
// gt's hosts.yml has no published schema, so any value under a key naming a host counts, and so does a key that is a host itself
const HOST_VALUE = /^\s*(?:-\s*)?(?:url|host|ssh_host|instance|instance_url|base_url):\s*["']?([^\s"'#]+)/gm
const HOST_KEY = /^\s*["']?((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?\/?)["']?:\s*$/gm
const SCHEME = /^https?:\/\//
const TRAILING_SLASHES = /\/+$/
const HOSTNAME = /^(?:[a-z][\w+.-]*:\/\/)?(?:[^@/]+@)?([\w-]+(?:\.[\w-]+)*)/i

const xdgConfig = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
const read = (file: string) => existsSync(file) ? readFileSync(file, 'utf8') : ''

export const configFile = () => join(process.env.HERDR_MODS_CONFIG || join(xdgConfig(), 'herdr-mods'), 'config.json')

const isStringMap = (value: unknown) => typeof value === 'object' && value !== null && Object.values(value).every(entry => typeof entry === 'string')

// Names the first setting of the wrong type, the way a reader of the file would look it up.
function wrongSetting(config: unknown): string | null {
  if (typeof config !== 'object' || config === null || Array.isArray(config))
    return 'the file: an object'

  const { tilid, forge } = config as Config

  if (tilid?.defaultInstance !== undefined && typeof tilid.defaultInstance !== 'string')
    return 'tilid.defaultInstance: a string'

  if (forge?.hosts !== undefined && !(Array.isArray(forge.hosts) && forge.hosts.every(host => typeof host === 'string')))
    return 'forge.hosts: an array of strings'

  return forge?.links !== undefined && !isStringMap(forge.links) ? 'forge.links: an object of strings' : null
}

export function loadConfig(): Config {
  const file = configFile()

  if (!existsSync(file))
    return {}

  let config: unknown

  try {
    config = JSON.parse(readFileSync(file, 'utf8'))
  }
  catch (error) {
    throw new Error(`${file} is no valid JSON: ${(error as Error).message}`)
  }

  const wrong = wrongSetting(config)

  if (wrong)
    throw new Error(`${file}: expected ${wrong}`)

  return config as Config
}

// The hosts a YAML config names, as written: `https://git.example.org`, `git.example.org:22`.
export function hostsIn(yaml: string): string[] {
  return [...yaml.matchAll(HOST_VALUE), ...yaml.matchAll(HOST_KEY)].map(match => match[1]!)
}

// Each host's name and the web address its pages are under, a login's own URL winning over a bare ssh host.
export function forgeLinks(written: string[], links: Record<string, string> = {}): Record<string, string> {
  const forges: Record<string, string> = {}

  for (const host of written) {
    const name = HOSTNAME.exec(host)?.[1]?.toLowerCase()
    const url = SCHEME.test(host) ? URL.parse(host) : null

    // a login written by hand can hold an address no URL reads, skipped rather than losing every link
    if (SCHEME.test(host) && !url)
      continue

    if (name && (!forges[name] || url))
      forges[name] = url ? url.origin : `https://${name}`
  }

  for (const [name, web] of Object.entries(links))
    forges[name.toLowerCase()] = web.replace(TRAILING_SLASHES, '')

  return forges
}

// The hosts a commit's ticket lines can link to: the logins of tea and gt, the config's own, and the public kaynooo forge.
export function knownForges(config: Config): Record<string, string> {
  const env = [process.env.GITEA_INSTANCE_URL, process.env.GITEA_CLI_HOST].filter((host): host is string => Boolean(host))
  const tea = hostsIn(read(join(xdgConfig(), 'tea', 'config.yml')))
  const gt = hostsIn(read(join(xdgConfig(), 'gitea-cli', 'hosts.yml')))

  return forgeLinks([...KNOWN, ...tea, ...gt, ...env, ...config.forge?.hosts ?? []], config.forge?.links)
}

export function trackers() {
  const config = loadConfig()

  return { forges: knownForges(config), tilid: config.tilid?.defaultInstance ?? null }
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(trackers()))
  }
  catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
