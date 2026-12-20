# roms/

Put your own GBA and PS1 games here. They show up in the app's library for everyone who opens the site,
next to games uploaded on the phone.

- GBA: `.gba` (or `.bin`)
- PS1: `.chd` or `.pbp` work best. `.iso`, single `.bin`, `.zip` (a `.cue` with its `.bin` files) and `.exe` also work.
- Subfolders are fine.

When you push, the **Update ROM list** GitHub Action rebuilds `roms.json` (names, system, serial for cover art).
You can also run `python3 tools/build_roms_json.py` yourself, or edit `roms.json` by hand
(`[{"file": "My Game.gba", "name": "My Game", "system": "gba"}]`). Names you change in `roms.json` are kept.

Limits: GitHub refuses files over 100 MB, and GitHub Pages does not serve Git LFS files, so large PS1
discs need to be compressed to CHD/PBP under 100 MB, or uploaded on the phone instead.
Games here are downloaded each time they are played; saves and states are still kept in the browser.
Only add games you own the rights to; anyone with the site link can download them.
