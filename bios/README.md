# bios/

Optional BIOS files, one folder per system. The app uses them automatically.

- `bios/gba/`: a 16 KB GBA BIOS (any name, e.g. `gba_bios.bin`). Without one, the app uses its bundled open-source BIOS.
- `bios/ps1/`: a 512 KB PS1 BIOS (e.g. `scph5501.bin`, `scph1001.bin`). Without one, PS1 games run on the built-in HLE BIOS, which works for many games but not all.

Order of use: a BIOS uploaded on the phone (Menu > BIOS files) wins, then the one in this folder, then the default.
When you push, the GitHub Action rebuilds `bios.json`. Anyone with the site link can download files here,
so only add BIOS files you are allowed to share.
