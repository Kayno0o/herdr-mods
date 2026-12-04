# herdr-mods

A Herdr mod for following what your Claude Code agents commit: **git** replaces Herdr's Changes panel with a commit graph whose ticket lines link to their Tilid ticket or forge issue.

## Requirements

Linux, Herdr, bun and git.

## Install

```sh
git clone https://github.com/Kayno0o/herdr-mods.git
cd herdr-mods
bun install
bun run setup
```

Keep the checkout where it is: the mod points into it. Setup points the checkout's Git hooks at `githooks/`, which run it again after every commit, pull or checkout, so the installed mod follows the code.

`setup` installs the mod. If your Herdr layout is one Herdr ships, `setup` prints the command that clones it: run it, then `setup` again.

## Config

Everything specific to you lives in `~/.config/herdr-mods` (or `$HERDR_MODS_CONFIG`), never in the checkout. `config.json` is optional:

```json
{
  "tilid": {
    "defaultInstance": "acme"
  },
  "forge": {
    "hosts": ["git.example.org"],
    "links": { "git.home.lan": "https://git.example.org" }
  }
}
```

- `tilid.defaultInstance` is the `<instance>.tilid.io` of a `.tilidrc` that names none.
- Ticket lines link to issues on any Forgejo or Gitea host that tea (`~/.config/tea/config.yml`) or gt (`~/.config/gitea-cli/hosts.yml`) is logged into, plus `forge.hosts`. `forge.links` gives the address to open for a host your remotes reach under another name.

`bun scripts/trackers.ts` prints the hosts and the instance the mod ends up with.

## Credits

The icons are [Lucide](https://lucide.dev)'s, under the ISC licence.
