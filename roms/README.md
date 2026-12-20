# roms/

Put your own games here, one folder per system. They show up in the app's library for everyone who
opens the site, next to games uploaded on the phone.

- `roms/gba/`: Game Boy Advance, `.gba` (or `.bin`)
- `roms/ps1/`: PlayStation. `.chd` or `.pbp` work best. `.iso`, single `.bin`, `.zip` (a `.cue` with its `.bin` files) and `.exe` also work.
- Subfolders inside these are fine.

When you push, the **Update ROM and BIOS lists** GitHub Action rebuilds `roms.json` (name, system, serial
for cover art). You can also run `python3 tools/build_lists.py` yourself. Names you change in `roms.json` are kept.

Limits: GitHub refuses files over 100 MB, and GitHub Pages does not serve Git LFS files, so large PS1
discs need to be compressed to CHD/PBP under 100 MB, or uploaded on the phone instead.
Games here are downloaded each time they are played; saves and states stay in the browser.
Only add games you own the rights to: anyone with the site link can download them.
