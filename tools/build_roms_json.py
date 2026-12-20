#!/usr/bin/env python3
"""Rebuild roms/roms.json from the files in roms/.
Runs automatically in GitHub Actions when ROMs are pushed; you can also run it locally:
    python3 tools/build_roms_json.py
"""
import json, os, re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "roms")
GBA = (".gba", ".agb")
PSX = (".chd", ".pbp", ".iso", ".bin", ".img", ".zip", ".7z", ".exe", ".m3u", ".cue")
PS_RE = re.compile(rb"(S[CL][EUPK][SMDA]|SCED|SLED|SCPS|SIPS|PAPX|PCPX|ESPM|SLKA|SCAJ|CPCS)[_\-]?(\d{3})\.?(\d{2})")


def gba_serial(path):
    with open(path, "rb") as f:
        f.seek(0xAC)
        s = f.read(4)
    return s.decode("ascii") if re.fullmatch(rb"[A-Z0-9]{4}", s) else None


def psx_serial(path):
    if path.lower().endswith((".chd", ".7z", ".zip", ".m3u", ".cue")):
        return None
    with open(path, "rb") as f:
        data = f.read(0x2000 if path.lower().endswith(".pbp") else 6 * 1024 * 1024)
    if not path.lower().endswith(".pbp"):
        i = data.upper().find(b"BOOT")
        while i >= 0 and b"CDROM" not in data[i:i + 30].upper():
            i = data.upper().find(b"BOOT", i + 4)
        if i < 0:
            return None
        data = data[i:i + 80].upper()
    m = PS_RE.search(data)
    return "%s-%s%s" % (m.group(1).decode(), m.group(2).decode(), m.group(3).decode()) if m else None


def main():
    # keep any names the owner typed by hand
    manual = {}
    jp = os.path.join(ROOT, "roms.json")
    if os.path.exists(jp):
        try:
            for it in json.load(open(jp, encoding="utf-8")):
                if it.get("file") and it.get("name"):
                    manual[it["file"]] = it["name"]
        except Exception:
            pass
    out = []
    for dirpath, _, files in os.walk(ROOT):
        for fn in sorted(files):
            low = fn.lower()
            path = os.path.join(dirpath, fn)
            rel = os.path.relpath(path, ROOT).replace(os.sep, "/")
            if low.endswith(GBA):
                system, serial = "gba", gba_serial(path)
            elif low.endswith(PSX):
                # a .bin may be a GBA ROM: GBA headers have 0x96 at 0xB2
                with open(path, "rb") as f:
                    f.seek(0xB2)
                    is_gba = low.endswith(".bin") and f.read(1) == b"\x96" and os.path.getsize(path) <= 32 << 20
                if low.endswith(".cue"):
                    continue  # pack .cue+.bin into a .zip, or use .chd/.pbp
                system = "gba" if is_gba else "psx"
                serial = gba_serial(path) if is_gba else psx_serial(path)
            else:
                continue
            item = {"file": rel, "name": manual.get(rel, os.path.splitext(fn)[0]), "system": system,
                    "size": os.path.getsize(path)}
            if serial:
                item["serial"] = serial
            out.append(item)
    out.sort(key=lambda x: x["name"].lower())
    with open(jp, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print("roms.json: %d games" % len(out))


if __name__ == "__main__":
    main()
