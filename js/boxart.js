"use strict";
/* Automatic boxart.
   1. Read the game's serial from the file (GBA header game code, PS1 SYSTEM.CNF
      boot file or PBP disc id) and look it up in a database built from the
      libretro No-Intro / Redump DATs.
   2. Otherwise fuzzy-match the file name against every known cover name.
   3. Download the cover from the libretro-thumbnails project on GitHub,
      shrink it, and keep it in browser storage so it works offline. */
var Boxart = (function () {
    var REPO = { gba: "Nintendo_-_Game_Boy_Advance", psx: "Sony_-_PlayStation" };
    var dbs = {};
    function loadDb(sys) {
        if (!dbs[sys]) {
            dbs[sys] = fetch("db/" + sys + "-db.json").then(function (r) { return r.json(); }).then(function (d) {
                d.norm = d.n.map(function (n) { return normTitle(n); });
                return d;
            }).catch(function (e) { dbs[sys] = null; throw e; });
        }
        return dbs[sys];
    }

    // ---- serial detection
    function gbaSerial(file) {
        return file.slice(0xAC, 0xB0).arrayBuffer().then(function (b) {
            var s = String.fromCharCode.apply(null, new Uint8Array(b));
            return /^[A-Z0-9]{4}$/.test(s) ? s : null;
        });
    }
    var PS_RE = /(S[CL][EUPK][SMDA]|SCED|SLED|SCPS|SIPS|PAPX|PCPX|ESPM|SLKA|SCAJ|CPCS)[_\-]?(\d{3})\.?(\d{2})/;
    function psxSerial(file) {
        var name = file.name.toLowerCase();
        if (/\.pbp$/.test(name)) {
            // PBP: header has offset of PARAM.SFO at 0x08; DISC_ID is in it.
            return file.slice(0, 0x2000).arrayBuffer().then(function (b) {
                var txt = latin1(new Uint8Array(b));
                var m = txt.match(PS_RE);
                return m ? (m[1] + "-" + m[2] + m[3]) : null;
            });
        }
        if (/\.(chd|7z|zip|rar|ecm)$/.test(name)) return Promise.resolve(null);
        // ISO/BIN/IMG: SYSTEM.CNF sits near the start of the disc; scan for its BOOT line.
        var limit = Math.min(file.size, 6 * 1024 * 1024);
        return file.slice(0, limit).arrayBuffer().then(function (b) {
            var txt = latin1(new Uint8Array(b));
            var i = txt.search(/BOOT\s*=\s*cdrom/i);
            if (i >= 0) {
                var m = txt.substr(i, 80).toUpperCase().match(PS_RE);
                if (m) return m[1] + "-" + m[2] + m[3];
            }
            return null;
        });
    }
    function latin1(u8) {
        var s = "", step = 0x8000;
        for (var i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
        return s;
    }
    function detectSerial(sys, file) {
        return (sys === "gba" ? gbaSerial(file) : psxSerial(file)).catch(function () { return null; });
    }

    // ---- name matching
    function normTitle(n) {
        n = n.replace(/\.[a-z0-9]{2,4}$/i, "");
        var disc = (n.match(/\(dis[ck]\s*(\d)\)/i) || [])[1] || "";
        n = n.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
        n = n.replace(/^(.*?),\s*(the|a|an)\b/i, "$2 $1");      // "Legend of Zelda, The - X" -> "The Legend of Zelda - X"
        n = n.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
        n = n.replace(/^(the|a|an) /, "");
        return n + (disc ? " #" + disc : "");
    }
    var REGION_PREF = ["(USA)", "(USA, Europe)", "(Europe)", "(World)", "(Japan)"];
    function regionScore(n) {
        for (var i = 0; i < REGION_PREF.length; i++) if (n.indexOf(REGION_PREF[i]) >= 0) return i;
        return REGION_PREF.length + (/\((Beta|Proto|Demo|Sample)/i.test(n) ? 5 : 0);
    }
    function fuzzy(db, fileName) {
        var q = normTitle(fileName);
        if (!q) return null;
        var hint = fileName.match(/\((USA|Europe|Japan|World)[^)]*\)/i);
        var best = null, bestScore = 0;
        var qt = q.split(" ");
        for (var i = 0; i < db.n.length; i++) {
            var t = db.norm[i], score;
            if (t === q) score = 100;
            else {
                // token overlap (Dice)
                var tt = t.split(" "), common = 0;
                for (var a = 0; a < qt.length; a++) if (tt.indexOf(qt[a]) >= 0) common++;
                score = 90 * (2 * common) / (qt.length + tt.length);
                if (t.indexOf(q) === 0 || q.indexOf(t) === 0) score += 5;
            }
            if (score < 70) continue;
            score -= regionScore(db.n[i]) * 0.5;
            if (hint && db.n[i].indexOf(hint[0]) >= 0) score += 3;
            if (score > bestScore) { bestScore = score; best = db.n[i]; }
        }
        return best;
    }

    // Find the cover name for a ROM. Returns {serial, boxName}
    function identify(sys, file) {
        return detectSerial(sys, file).then(function (serial) {
            return loadDb(sys).then(function (db) {
                var name = null;
                if (serial && db.s[serial] !== undefined) name = db.n[db.s[serial]];
                if (!name) name = fuzzy(db, file.name);
                return { serial: serial, boxName: name };
            }).catch(function () { return { serial: serial, boxName: null }; });
        });
    }

    function coverUrl(sys, boxName) {
        return "https://raw.githubusercontent.com/libretro-thumbnails/" + REPO[sys] + "/master/Named_Boxarts/" +
            encodeURIComponent(boxName) + ".png";
    }

    // Download, shrink to a thumbnail and store. Resolves to a Blob or null.
    function fetchCover(rec) {
        if (!rec.boxName) return Promise.resolve(null);
        return fetch(coverUrl(rec.system, rec.boxName)).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.blob();
        }).then(function (blob) {
            return shrink(blob, 160);
        }).then(function (thumb) {
            return Store.put("art", thumb, rec.id).then(function () { return thumb; });
        }).catch(function () { return null; });
    }
    function shrink(blob, maxH) {
        return new Promise(function (res) {
            var img = new Image();
            var url = URL.createObjectURL(blob);
            img.onload = function () {
                var s = Math.min(1, maxH / img.height);
                var c = document.createElement("canvas");
                c.width = Math.max(1, Math.round(img.width * s));
                c.height = Math.max(1, Math.round(img.height * s));
                var ctx = c.getContext("2d");
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                c.toBlob(function (b) { res(b || blob); }, "image/jpeg", 0.85);
            };
            img.onerror = function () { URL.revokeObjectURL(url); res(blob); };
            img.src = url;
        });
    }

    return { identify: identify, fetchCover: fetchCover, loadDb: loadDb, normTitle: normTitle, fuzzy: fuzzy, coverUrl: coverUrl };
})();
