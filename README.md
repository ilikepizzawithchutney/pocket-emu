# Pocket Emu: GBA + PS1 for Cloud Phone (sideways, 128x160)

A Game Boy Advance and PlayStation emulator for CloudMosa Cloud Phone feature phones,
built from the IodineGBA-based emulator at shifat100.github.io/cloudfone/gbaemul.

## How it plays
Hold the phone sideways (turn it to the left) so the **screen is on the left and the keypad on the right**.
The whole app is rotated 90° and the game is stretched to fill the full 160x128 landscape screen.
"Sideways play" in Settings can be set to Auto / On / Off (Off for landscape devices or desktop testing).

Keypad as you see it when sideways (phone columns become rows):

| | | | |
|---|---|---|---|
| 3 | 6 | 9 | # |
| 2 | 5 | 8 | 0 |
| 1 | 4 | 7 | * |

| Key | GBA | PS1 |
|---|---|---|
| D-pad (arrow keys, remapped for sideways) | D-pad | D-pad |
| 5 / 8 | B / A | Cross / Circle |
| 6 / 9 | B / A (second pair) | Square / Triangle |
| 3 / # | L / R | L1 / R1 |
| 2 / 0 | Fast forward / Menu | L2 / R2 |
| 4 / 7, OK | Select / Start, Start | Select / Start, Start |
| 1 / * | Save state / Load state (current slot) | Save state / Load state |
| Soft keys | Menu | Menu |

## Features
- Library with a cover carousel. Up/Down switches All / GBA / PS1.
- Upload your own ROMs (Menu > Add game). They are stored in the browser (IndexedDB, split into 16 MB pieces because Cloud Phone caps one stored value at 50 MB).
- Automatic boxart: reads the game serial (GBA header code, PS1 SYSTEM.CNF / PBP disc id), looks it up in a bundled No-Intro/Redump database (`db/`), falls back to file-name matching, then downloads the cover from libretro-thumbnails and keeps a small copy offline.
- Cloud saves: battery saves (GBA) and memory cards (PS1) are saved to browser storage every 5 s and on exit. Cloud Phone keeps this storage on its servers per user.
- Save states: 5 slots plus an auto-save on exit that resumes next time. GBA states use a snapshot system written for IodineGBA (which has no states of its own).
- Download / upload: per-game save (.sav / .srm) and states, plus "Back up all saves" (one .zip) and "Restore saves backup".
- BIOS: GBA uses a bundled open-source BIOS (Cult-of-GBA, MIT); PS1 runs with PCSX ReARMed's built-in HLE BIOS. Upload your own BIOS for either in Menu > BIOS files; it is kept in browser storage.

## Games and BIOS in the repo
- `roms/gba/` and `roms/ps1/`: games here show up in the library (with covers and browser saves) next to games uploaded on the phone.
- `bios/gba/` and `bios/ps1/`: a BIOS here is used automatically (a BIOS uploaded on the phone still wins).

Push the files and the "Update ROM and BIOS lists" GitHub Action rebuilds `roms/roms.json` and `bios/bios.json`
(or run `python3 tools/build_lists.py`). See `roms/README.md` and `bios/README.md`; GitHub refuses files over 100 MB.

## PS1 notes
- Runs EmulatorJS 4.2.3 + PCSX ReARMed (WebAssembly). Cloud Phone supports WebAssembly and WebGL.
- Best formats: .chd or .pbp (single compressed file). .iso, single .bin, .exe also work. For .cue + several .bin tracks, select them all together and they are bundled into one zip.
- A real BIOS (e.g. scph5501.bin) improves compatibility; HLE works for many games.
- Expect slowdowns: Cloud Phone streams the screen at roughly 15-20 fps, and full PS1 discs are large to upload.
- Browsers keep audio off until a key is pressed, and the PS1 core waits for audio, so press any key if a game looks frozen at start.

## Deploy
Static files only. Host the folder on any HTTPS server (GitHub Pages works) and register the URL as a
Cloud Phone app in the Cloud Phone developer portal. `index.html` is the entry point; `icon.png` is the app icon.
Test on desktop by opening the site in Chrome with the window at 128x160 (or any portrait size).

## Licenses
- IodineGBA core and glue: MIT, Grant Galitz (`vendor/iodine`)
- GBA BIOS replacement: MIT, Cult-of-GBA (`vendor/gba-oss-bios/LICENSE`)
- EmulatorJS: GPL-3.0 (`vendor/ejs/LICENSE`); PCSX ReARMed core: GPL-2.0
- Game database derived from libretro-database; covers from libretro-thumbnails
No ROMs or Nintendo/Sony BIOS files are included.
