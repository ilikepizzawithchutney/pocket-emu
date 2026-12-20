"use strict";
/* Library: cover carousel of the games stored in this browser. */
(function () {
    var roms = [], view = [], idx = 0, filter = "all", artUrls = {};
    var FILTERS = ["all", "gba", "psx"], FNAME = { all: "All", gba: "GBA", psx: "PS1" };
    var GBA_EXT = /\.(gba|agb|bin)$/i, PSX_EXT = /\.(cue|bin|iso|img|chd|pbp|m3u|ccd|mds|ecm|zip|7z|exe)$/i;

    // Games placed in the site's roms/ folder, listed in roms/roms.json.
    function siteRoms(stored) {
        return fetch("roms/roms.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
            .then(function (list) {
                if (!Array.isArray(list)) list = list && list.roms || [];
                var byId = {}, keep = {};
                stored.forEach(function (x) { byId[x.id] = x; });
                var p = Promise.resolve();
                list.forEach(function (it) {
                    var file = it.file || it.url;
                    if (!file) return;
                    var fname = decodeURIComponent(file.split("/").pop());
                    var sys = it.system || (/\.(gba|agb)$/i.test(fname) ? "gba" : "psx");
                    var id = "site:" + file;
                    keep[id] = true;
                    var url = /^https?:/.test(file) ? file : "roms/" + file.split("/").map(encodeURIComponent).join("/");
                    var rec = byId[id];
                    if (rec && rec.remote === url && (!it.name || rec.name === it.name)) return;
                    p = p.then(function () {
                        var base = rec || { id: id, added: Date.now(), lastPlayed: 0, chunks: 0 };
                        base.system = sys; base.fileName = fname; base.remote = url; base.size = it.size || 0;
                        base.name = it.name || fname.replace(/\.[^.]+$/, "");
                        return (base.boxName !== undefined ? Promise.resolve(null) : Boxart.loadDb(sys).then(function (db) {
                            var name = null;
                            if (it.serial && db.s[it.serial] !== undefined) name = db.n[db.s[it.serial]];
                            return name || Boxart.fuzzy(db, it.name || fname);
                        }).catch(function () { return null; })).then(function (box) {
                            if (box !== null || base.boxName === undefined) base.boxName = box;
                            if (it.serial) base.serial = it.serial;
                            byId[id] = base;
                            return Store.put("roms", base);
                        });
                    });
                });
                return p.then(function () {
                    // games removed from the folder disappear (their saves stay)
                    var gone = stored.filter(function (x) { return x.remote && !keep[x.id]; });
                    return Promise.all(gone.map(function (x) { delete byId[x.id]; return Store.del("roms", x.id); }));
                }).then(function () { return Object.keys(byId).map(function (k) { return byId[k]; }); });
            });
    }
    function load() {
        return Store.all("roms").then(siteRoms).then(function (r) {
            roms = r.sort(function (a, b) { return (b.lastPlayed || b.added) - (a.lastPlayed || a.added); });
            var last = sessionStorage.getItem("cpemu_last");
            applyFilter(last);
            fetchMissingArt();
        });
    }
    function applyFilter(keepId) {
        var cur = keepId || (view[idx] && view[idx].id);
        view = roms.filter(function (r) { return filter === "all" || r.system === filter; });
        idx = Math.max(0, view.findIndex(function (r) { return r.id === cur; }));
        draw();
    }

    function placeholder(rec) {
        var d = document.createElement("div");
        d.className = "ph";
        var hue = 0;
        for (var i = 0; i < rec.name.length; i++) hue = (hue * 31 + rec.name.charCodeAt(i)) % 360;
        d.style.background = "linear-gradient(160deg, hsl(" + hue + ",55%,38%), hsl(" + ((hue + 40) % 360) + ",55%,18%))";
        var s = document.createElement("div"); s.className = "sys"; s.textContent = Menus.SYS_NAME[rec.system];
        var n = document.createElement("div"); n.textContent = rec.name;
        d.appendChild(s); d.appendChild(n);
        return d;
    }
    function coverEl(rec) {
        var c = document.createElement("div");
        c.className = "cover";
        if (artUrls[rec.id]) {
            var img = document.createElement("img");
            img.src = artUrls[rec.id];
            c.appendChild(img);
        } else c.appendChild(placeholder(rec));
        return c;
    }
    function draw() {
        var lib = document.getElementById("lib");
        lib.innerHTML = "";
        var tabs = document.createElement("div");
        tabs.className = "tabs";
        tabs.innerHTML = FILTERS.map(function (f) { return f === filter ? "<b>" + FNAME[f] + "</b>" : FNAME[f]; }).join(" \u00B7 ");
        lib.appendChild(tabs);
        document.getElementById("libCount").textContent = view.length ? (idx + 1) + "/" + view.length : "";
        if (!view.length) {
            var e = document.createElement("div");
            e.className = "empty";
            e.innerHTML = "<div>" + (roms.length ? "No " + FNAME[filter] + " games yet." :
                "No games yet.<br>Press <b>Menu</b> and choose <b>Add game</b> to upload a GBA or PS1 game.") + "</div>";
            lib.appendChild(e);
            return;
        }
        var track = document.createElement("div");
        track.className = "track";
        lib.appendChild(track);
        var W = lib.clientWidth, rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        var cw = 7.2 * rem;
        for (var o = -2; o <= 2; o++) {
            var i = idx + o;
            if (i < 0 || i >= view.length) continue;
            var c = coverEl(view[i]);
            c.style.left = (W / 2 - cw / 2 + o * cw * 0.78) + "px";
            c.style.zIndex = 10 - Math.abs(o);
            if (o !== 0) c.classList.add("side"); else c.classList.add("cur");
            track.appendChild(c);
        }
        var nm = document.createElement("div");
        nm.className = "name";
        var rec = view[idx];
        nm.innerHTML = '<span class="badge ' + rec.system + '">' + Menus.SYS_NAME[rec.system] + "</span>";
        nm.appendChild(document.createTextNode(rec.name));
        lib.appendChild(nm);
    }

    function loadArt(rec) {
        return Store.get("art", rec.id).then(function (blob) {
            if (blob) { artUrls[rec.id] = URL.createObjectURL(blob); return true; }
            return false;
        });
    }
    function fetchMissingArt() {
        var p = Promise.resolve();
        roms.forEach(function (rec) {
            p = p.then(function () { return loadArt(rec); }).then(function (has) {
                if (has || !rec.boxName) return;
                return Boxart.fetchCover(rec).then(function (b) { if (b) artUrls[rec.id] = URL.createObjectURL(b); });
            });
        });
        p.then(draw, draw);
        // draw early with whatever is cached
        setTimeout(draw, 50);
    }

    function play(rec) {
        if (!rec) return;
        sessionStorage.setItem("cpemu_last", rec.id);
        rec.lastPlayed = Date.now();
        Store.put("roms", rec).then(function () {
            location.href = (rec.system === "gba" ? "gba.html" : "psx.html") + "?id=" + encodeURIComponent(rec.id);
        });
    }

    // ---- Adding games
    function sysFor(files) {
        var names = files.map(function (f) { return f.name.toLowerCase(); });
        if (names.some(function (n) { return /\.(gba|agb)$/.test(n); })) return "gba";
        if (names.some(function (n) { return PSX_EXT.test(n); })) {
            // a lone .bin of GBA size with a valid GBA header is a GBA ROM
            return "psx";
        }
        return null;
    }
    function addGame(forceSys) {
        var accept = forceSys === "gba" ? ".gba,.agb,.bin" : forceSys === "psx" ? ".cue,.bin,.iso,.img,.chd,.pbp,.m3u,.zip,.7z,.exe" :
            ".gba,.agb,.cue,.bin,.iso,.img,.chd,.pbp,.m3u,.zip,.7z,.exe";
        UI.pickFile(accept, true).then(function (files) {
            if (!files.length) return;
            return (forceSys ? Promise.resolve(forceSys) : detectSys(files)).then(function (sys) { return addFiles(files, sys); });
        }).catch(function (e) {
            UI.busy(false);
            UI.toast("Could not add: " + (e && e.name === "QuotaExceededError" ? "storage full" : (e && e.message)), 4000);
        });
    }
    // A lone .bin can be a GBA ROM: GBA headers carry the fixed byte 0x96 at 0xB2.
    function detectSys(files) {
        var sys = sysFor(files);
        if (files.length === 1 && /\.bin$/i.test(files[0].name) && files[0].size <= 32 * 1048576) {
            return files[0].slice(0xB2, 0xB3).arrayBuffer().then(function (b) {
                return new Uint8Array(b)[0] === 0x96 ? "gba" : sys;
            });
        }
        return Promise.resolve(sys);
    }
    function addFiles(files, sys) {
            if (!sys) { UI.toast("Unknown file type", 2500); return; }
            var file;
            if (files.length > 1) {
                // .cue + .bin tracks: bundle them so the PS1 core sees one game
                var cue = files.filter(function (f) { return /\.(cue|m3u|ccd)$/i.test(f.name); })[0];
                UI.busy("Bundling files...");
                return Promise.all(files.map(function (f) { return f.arrayBuffer(); })).then(function (bufs) {
                    var z = Store.zip(files.map(function (f, i) { return { name: f.name, data: new Uint8Array(bufs[i]) }; }));
                    var base = (cue || files[0]).name.replace(/\.[^.]+$/, "");
                    var biggest = files.slice().sort(function (a, b) { return b.size - a.size; })[0];
                    return store(new File([z], base + ".zip"), sys, biggest);
                });
            }
            file = files[0];
            if (sys === "psx" && /\.cue$/i.test(file.name)) {
                UI.toast("Pick the .cue and its .bin together, or use .chd/.pbp", 4000); return;
            }
            if (sys === "gba" && file.size > 32 * 1048576) { UI.toast("Too big for a GBA ROM", 3000); return; }
            return store(file, sys, file);
    }
    function store(file, sys, probeFile) {
        UI.busy("Finding cover...");
        return Boxart.identify(sys, probeFile).then(function (id) {
            UI.busy("Saving to browser storage...", 0);
            return Store.addRom(file, sys, { serial: id.serial, boxName: id.boxName }, function (f) {
                UI.busy("Saving to browser storage...", f);
            });
        }).then(function (rec) {
            UI.busy("Downloading cover...");
            return Boxart.fetchCover(rec).then(function (b) {
                if (b) artUrls[rec.id] = URL.createObjectURL(b);
                UI.busy(false);
                roms.unshift(rec);
                filter = "all";
                applyFilter(rec.id);
                UI.toast(b ? "Added with cover" : "Added (no cover found)", 2500);
            });
        });
    }

    // ---- Menus
    function mainMenu() {
        UI.push({
            title: "Menu", soft: ["Select", "", "Back"],
            items: [
                { label: "Add game (GBA / PS1)", action: function () { UI.clear(); addGame(null); } },
                { label: "Add GBA game", action: function () { UI.clear(); addGame("gba"); } },
                { label: "Add PS1 game", action: function () { UI.clear(); addGame("psx"); } },
                { label: "Minesweeper", action: function () { location.href = "minesweeper.html"; } },
                { label: "BIOS files", action: Menus.bios },
                { label: "Back up all saves", action: Menus.backupAll },
                { label: "Restore saves backup", action: Menus.restoreAll },
                { label: "Settings", action: function () { Menus.settings(function () {}); } },
                { label: "Controls", action: function () { Menus.controls("gba"); } },
                { label: "Storage used", value: function () { return storageText; }, cls: "dim", action: function () {} },
                { label: "About", action: Menus.about },
                { label: "Exit", cls: "danger", action: function () { window.close(); } }
            ]
        });
        updateStorage();
    }
    var storageText = "";
    function updateStorage() {
        var total = roms.reduce(function (a, r) { return a + (r.remote ? 0 : r.size); }, 0);
        storageText = UI.fmtSize(total) + " in ROMs";
        UI.render();
    }

    function gameMenu(rec) {
        if (!rec) { mainMenu(); return; }
        UI.push({
            title: rec.name,
            items: [
                { label: "Play", action: function () { UI.clear(); play(rec); } },
                { label: "Saves & states", action: function () { Menus.gameSaves(rec); } },
                { label: "Find cover again", action: function () { refindCover(rec); } },
                { label: "Info", action: function () { info(rec); } },
                rec.remote ? { label: "From the site's roms folder", cls: "dim", action: function () {} } :
                { label: "Delete game", cls: "danger", action: function () {
                    Menus.confirm("Delete " + rec.name + "? Its saves are kept.", function () {
                        Store.deleteRom(rec).then(function () {
                            roms = roms.filter(function (r) { return r.id !== rec.id; });
                            UI.clear(); applyFilter(); UI.toast("Deleted");
                        });
                    });
                } }
            ]
        });
    }
    function info(rec) {
        UI.push({ title: "Info", soft: ["", "", "Back"], items: [], text:
            "<b>" + esc(rec.fileName) + "</b><br>" + Menus.SYS_NAME[rec.system] + " \u00B7 " + (rec.size ? UI.fmtSize(rec.size) : "") +
            (rec.remote ? "<br>From the site's roms folder" : "") + "<br>Serial: " + esc(rec.serial || "unknown") + "<br>Cover: " + esc(rec.boxName || "none") });
    }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function refindCover(rec) {
        UI.busy("Finding cover...");
        Store.romFile(rec).then(function (file) {
            return Boxart.identify(rec.system, new File([file], rec.fileName));
        }).then(function (id) {
            rec.serial = id.serial || rec.serial; rec.boxName = id.boxName || rec.boxName;
            return Store.put("roms", rec).then(function () { return Boxart.fetchCover(rec); });
        }).then(function (b) {
            UI.busy(false);
            if (b) { artUrls[rec.id] = URL.createObjectURL(b); UI.toast("Cover updated"); }
            else UI.toast("No cover found", 2500);
            UI.clear(); draw();
        }).catch(function (e) { UI.busy(false); UI.toast(e.message, 3000); });
    }

    function onKey(e) {
        var k = UI.keyName(e);
        if (!k) return;
        e.preventDefault();
        if (k === "rsk") UI.noteRsk();
        if (UI.isOpen()) { UI.handleKey(k); return; }
        if (!document.getElementById("busy").classList.contains("hidden")) return;
        if (k === "left" && idx > 0) { idx--; draw(); }
        else if (k === "right" && idx < view.length - 1) { idx++; draw(); }
        else if (k === "up" || k === "down") {
            filter = FILTERS[(FILTERS.indexOf(filter) + (k === "down" ? 1 : 2)) % 3];
            applyFilter();
        }
        else if (k === "ok") { if (view.length) play(view[idx]); else mainMenu(); }
        else if (k === "lsk") mainMenu();
        else if (k === "rsk") gameMenu(view[idx]);
    }

    window.addEventListener("load", function () {
        UI.boot();
        UI.onResize = draw;
        UI.initBack(function () { if (UI.isOpen()) UI.handleKey("rsk"); else gameMenu(view[idx]); });
        document.addEventListener("keydown", onKey);
        load().catch(function (e) { UI.toast("Storage error: " + e.message, 5000); });
        window.Library = { addGame: addGame, reload: load };
    });
})();
