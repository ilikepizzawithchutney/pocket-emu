"use strict";
/* Menus shared by the library and the players: settings, controls, BIOS,
   per-game saves (download / upload), and full save backups. */
var Menus = (function () {
    var SYS_NAME = { gba: "GBA", psx: "PS1" };

    // Keypad as the player sees it with the phone held sideways
    // (phone columns become rows: 3 6 9 # / 2 5 8 0 / 1 4 7 *).
    var LAYOUT = [["3", "6", "9", "#"], ["2", "5", "8", "0"], ["1", "4", "7", "*"]];
    var KEYMAP = {
        gba: { "3": "L", "#": "R", "5": "B", "8": "A", "6": "B", "9": "A", "4": "Select", "7": "Start",
            "2": "Fast", "0": "Menu", "1": "Save st.", "*": "Load st." },
        psx: { "3": "L1", "#": "R1", "2": "L2", "0": "R2", "6": "\u25A1", "9": "\u25B3", "5": "\u2715", "8": "\u25CB",
            "4": "Select", "7": "Start", "1": "Save st.", "*": "Load st." }
    };

    function controls(sys) {
        sys = sys || "gba";
        UI.push({
            title: "Controls: " + SYS_NAME[sys], soft: ["", sys === "gba" ? "PS1 \u25B6" : "GBA \u25B6", "Back"],
            render: function (body) {
                var g = document.createElement("div");
                g.className = "keys";
                LAYOUT.forEach(function (row) {
                    row.forEach(function (k) {
                        var d = document.createElement("div");
                        d.innerHTML = "<b>" + k + "</b>" + (KEYMAP[sys][k] || "-");
                        g.appendChild(d);
                    });
                });
                body.appendChild(g);
                var t = document.createElement("div");
                t.className = "text";
                t.style.paddingTop = "0";
                t.innerHTML = "D-pad: arrow keys. OK: Start. Soft keys: menu.";
                body.appendChild(t);
            },
            onKey: function (k) {
                if (k === "ok" || k === "left" || k === "right") { UI.pop(); controls(sys === "gba" ? "psx" : "gba"); return true; }
                return false;
            }
        });
    }

    function settings(onChange) {
        var s = function () { return Store.settings(); };
        var ROT = { auto: "Auto", on: "On", off: "Off" };
        UI.push({
            title: "Settings",
            items: [
                { label: "Sideways play", value: function () { return ROT[s().rotate]; }, action: function () {
                    var order = ["auto", "on", "off"];
                    Store.setSetting("rotate", order[(order.indexOf(s().rotate) + 1) % 3]); UI.fit(); UI.render(); } },
                { label: "Sound", value: function () { return s().sound ? "On" : "Off"; }, action: function () {
                    Store.setSetting("sound", !s().sound); UI.render(); if (onChange) onChange("sound"); } },
                { label: "Smooth scaling", value: function () { return s().smooth ? "On" : "Off"; }, action: function () {
                    Store.setSetting("smooth", !s().smooth); UI.render(); if (onChange) onChange("smooth"); } },
                { label: "Fast forward", value: function () { return s().ffSpeed + "x"; }, action: function () {
                    var v = s().ffSpeed >= 4 ? 2 : s().ffSpeed + 1; Store.setSetting("ffSpeed", v); UI.render(); if (onChange) onChange("ff"); } },
                { label: "Skip GBA intro", value: function () { return s().skipBoot ? "On" : "Off"; }, action: function () {
                    Store.setSetting("skipBoot", !s().skipBoot); UI.render(); } },
                { label: "Auto-save state on exit", value: function () { return s().autosave ? "On" : "Off"; }, action: function () {
                    Store.setSetting("autosave", !s().autosave); UI.render(); } }
            ]
        });
    }

    // ---- BIOS
    var BIOS_INFO = {
        gba: { size: [16384], def: "Built-in (open source)", accept: ".bin,.rom,.gba" },
        psx: { size: [524288, 1048576], def: "None (built-in HLE)", accept: ".bin,.rom" }
    };
    function bios() {
        var info = {};
        function refresh() {
            return Promise.all([Store.get("bios", "gba"), Store.get("bios", "psx"), Store.siteBiosName("gba"), Store.siteBiosName("psx")]).then(function (r) {
                info.gba = r[0]; info.psx = r[1]; info.siteGba = r[2]; info.sitePsx = r[3]; UI.render();
            });
        }
        function upload(sys) {
            UI.pickFile(BIOS_INFO[sys].accept + ",*/*").then(function (files) {
                var f = files[0]; if (!f) return;
                if (BIOS_INFO[sys].size.indexOf(f.size) < 0) {
                    UI.toast("Not a " + SYS_NAME[sys] + " BIOS (" + UI.fmtSize(f.size) + ")", 2500); return;
                }
                return f.arrayBuffer().then(function (b) {
                    return Store.put("bios", { name: f.name, data: new Uint8Array(b), updated: Date.now() }, sys);
                }).then(function () { UI.toast(SYS_NAME[sys] + " BIOS saved"); return refresh(); });
            }).catch(function (e) { UI.toast("Upload failed: " + e.message, 3000); });
        }
        function remove(sys) {
            Store.del("bios", sys).then(function () { UI.toast("Uploaded " + SYS_NAME[sys] + " BIOS removed"); return refresh(); });
        }
        UI.push({
            title: "BIOS files",
            items: [
                { label: "GBA", value: function () { return info.gba ? info.gba.name : info.siteGba ? "Site: " + info.siteGba : "Built-in"; }, cls: "dim", action: function () {} },
                { label: "Upload GBA BIOS", action: function () { upload("gba"); } },
                { label: "Remove uploaded GBA BIOS", action: function () { remove("gba"); } },
                { label: "PS1", value: function () { return info.psx ? info.psx.name : info.sitePsx ? "Site: " + info.sitePsx : "None (HLE)"; }, cls: "dim", action: function () {} },
                { label: "Upload PS1 BIOS", action: function () { upload("psx"); } },
                { label: "Remove uploaded PS1 BIOS", action: function () { remove("psx"); } }
            ]
        });
        refresh();
    }

    // ---- Saves for one game
    function saveExt(rec) { return rec.system === "gba" ? ".sav" : ".srm"; }
    function safeName(n) { return n.replace(/[\\\/:*?"<>|]+/g, "_").slice(0, 80); }

    function gameSaves(rec, hooks) {
        hooks = hooks || {};
        var sav = null, states = [];
        function refresh() {
            return Promise.all([Store.get("saves", rec.id), Store.listStates(rec.id)]).then(function (r) {
                sav = r[0]; states = r[1].sort(); build(); UI.render();
            });
        }
        var scr = { title: "Saves", items: [], sel: 1 };
        function build() {
            var items = [];
            items.push({ label: "Game save", value: sav ? UI.fmtDate(sav.updated) : "none", cls: "dim", action: function () {} });
            items.push({ label: "Download game save", cls: sav ? "" : "dim", action: function () {
                if (hooks.flush) hooks.flush();
                setTimeout(function () {
                    Store.get("saves", rec.id).then(function (s) {
                        if (!s) { UI.toast("No game save yet"); return; }
                        Store.download(s.data, safeName(rec.name) + saveExt(rec));
                        UI.toast("Downloading save");
                    });
                }, hooks.flush ? 300 : 0);
            } });
            items.push({ label: "Upload game save", action: function () {
                UI.pickFile(".sav,.srm,.mcr,.mcd,.mc,.gme,.vmp,.dsv,*/*").then(function (files) {
                    var f = files[0]; if (!f) return;
                    return f.arrayBuffer().then(function (b) {
                        var data = new Uint8Array(b);
                        if (rec.system === "psx" && data.length !== 131072) throw new Error("PS1 memory card must be 128 KB");
                        if (rec.system === "gba" && data.length > 131072) throw new Error("Too big for a GBA save");
                        return Store.put("saves", { data: data, updated: Date.now(), uploaded: true }, rec.id);
                    }).then(function () {
                        UI.toast(hooks.onUpload ? "Save uploaded, restarting" : "Save uploaded", 2500);
                        if (hooks.onUpload) hooks.onUpload(); else refresh();
                    });
                }).catch(function (e) { UI.toast(e.message, 3000); });
            } });
            states.forEach(function (key) {
                var slot = key.split(":")[1];
                items.push({ label: "Download state " + (slot === "auto" ? "(auto)" : slot), action: function () {
                    Store.get("states", key).then(function (st) {
                        if (st) Store.download(st.data, safeName(rec.name) + "." + slot + ".state");
                    });
                } });
            });
            items.push({ label: "Upload state to slot " + Store.settings().slot, action: function () {
                UI.pickFile(".state,*/*").then(function (files) {
                    var f = files[0]; if (!f) return;
                    return f.arrayBuffer().then(function (b) {
                        return Store.put("states", { data: new Uint8Array(b), updated: Date.now() }, rec.id + ":" + Store.settings().slot);
                    }).then(function () { UI.toast("State uploaded"); refresh(); });
                });
            } });
            items.push({ label: "Delete game save", cls: "danger", action: function () {
                confirm("Delete the game save?", function () {
                    Store.del("saves", rec.id).then(function () { UI.toast("Save deleted"); refresh(); });
                });
            } });
            scr.items = items;
        }
        build();
        UI.push(scr);
        refresh();
    }

    function confirm(question, yes) {
        UI.push({ title: "Are you sure?", text: question, items: [
            { label: "No", action: function () { UI.pop(); } },
            { label: "Yes", cls: "danger", action: function () { UI.pop(); yes(); } }
        ] });
    }

    // ---- Full backup / restore of all saves and states
    function backupAll() {
        UI.busy("Packing saves...");
        Promise.all([Store.all("roms"), Store.keys("saves"), Store.keys("states")]).then(function (r) {
            var roms = {}, files = [], manifest = { app: "cpemu", version: 1, created: Date.now(), roms: {}, files: [] };
            r[0].forEach(function (x) { roms[x.id] = x; manifest.roms[x.id] = { name: x.name, system: x.system, fileName: x.fileName, serial: x.serial || null }; });
            var p = Promise.resolve();
            r[1].forEach(function (id) {
                p = p.then(function () { return Store.get("saves", id); }).then(function (s) {
                    if (!s) return;
                    var nm = "saves/" + safeName(roms[id] ? roms[id].name : id) + " [" + id + "]" + (roms[id] ? saveExt(roms[id]) : ".sav");
                    files.push({ name: nm, data: s.data });
                    manifest.files.push({ path: nm, kind: "save", rom: id });
                });
            });
            r[2].forEach(function (key) {
                p = p.then(function () { return Store.get("states", key); }).then(function (s) {
                    if (!s) return;
                    var id = key.split(":")[0], slot = key.split(":")[1];
                    var nm = "states/" + safeName(roms[id] ? roms[id].name : id) + " [" + id + "]." + slot + ".state";
                    files.push({ name: nm, data: s.data });
                    manifest.files.push({ path: nm, kind: "state", rom: id, slot: slot });
                });
            });
            return p.then(function () {
                if (!manifest.files.length) { UI.busy(false); UI.toast("No saves yet"); return; }
                files.unshift({ name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest, null, 1)) });
                var d = new Date();
                Store.download(Store.zip(files), "saves-backup-" + d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2) + ".zip");
                UI.busy(false);
                UI.toast(manifest.files.length + " files downloading");
            });
        }).catch(function (e) { UI.busy(false); UI.toast("Backup failed: " + e.message, 3000); });
    }
    function restoreAll() {
        UI.pickFile(".zip,application/zip,*/*").then(function (fs) {
            var f = fs[0]; if (!f) return;
            UI.busy("Restoring...");
            return f.arrayBuffer().then(function (b) {
                var entries = Store.unzip(new Uint8Array(b));
                var mf = entries.filter(function (e) { return e.name === "manifest.json"; })[0];
                if (!mf) throw new Error("Not a saves backup");
                var manifest = JSON.parse(new TextDecoder().decode(mf.data));
                return Store.all("roms").then(function (roms) {
                    // match backup ROM ids to ROMs in this library (same id, else same name+system)
                    function target(id) {
                        if (roms.some(function (r) { return r.id === id; })) return id;
                        var m = manifest.roms[id];
                        var hit = m && roms.filter(function (r) { return r.system === m.system && (r.name === m.name || (m.serial && r.serial === m.serial)); })[0];
                        return hit ? hit.id : null;
                    }
                    var done = 0, skipped = 0, p = Promise.resolve();
                    manifest.files.forEach(function (fi) {
                        var e = entries.filter(function (x) { return x.name === fi.path; })[0];
                        var id = target(fi.rom);
                        if (!e || !id) { skipped++; return; }
                        p = p.then(function () {
                            done++;
                            if (fi.kind === "save") return Store.put("saves", { data: e.data, updated: Date.now() }, id);
                            return Store.put("states", { data: e.data, updated: Date.now() }, id + ":" + fi.slot);
                        });
                    });
                    return p.then(function () {
                        UI.busy(false);
                        UI.toast("Restored " + done + (skipped ? ", " + skipped + " need their game added" : ""), 3500);
                    });
                });
            });
        }).catch(function (e) { UI.busy(false); UI.toast("Restore failed: " + e.message, 3000); });
    }

    function about() {
        UI.push({ title: "About", soft: ["", "", "Back"], text:
            "<b>Pocket Emu</b> for Cloud Phone.<br>GBA: IodineGBA (Grant Galitz, MIT) with an open-source BIOS (Cult-of-GBA, MIT).<br>" +
            "PS1: EmulatorJS (GPL-3) + PCSX ReARMed.<br>Covers: libretro-thumbnails.<br>Saves stay in this browser's storage.",
            items: [] });
    }

    return { controls: controls, settings: settings, bios: bios, gameSaves: gameSaves, confirm: confirm,
        backupAll: backupAll, restoreAll: restoreAll, about: about, KEYMAP: KEYMAP, SYS_NAME: SYS_NAME, safeName: safeName };
})();
