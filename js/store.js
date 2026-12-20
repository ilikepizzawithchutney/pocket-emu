"use strict";
/* Browser storage ("cloud saves"): everything lives in IndexedDB, which
   Cloud Phone keeps on its servers per user, so it survives reloads.
   Stores:
     roms      {id, system, name, fileName, size, chunks, added, lastPlayed, serial, boxName, boxTried}
     chunks    [romId, index] -> ArrayBuffer   (16 MB pieces; Cloud Phone caps one value at 50 MB)
     art       romId -> Blob (small cover thumbnail)
     saves     romId -> {data: Uint8Array, saveType, updated}   (battery / memory card saves)
     states    "romId:slot" -> {data: Uint8Array, updated}
     bios      system -> {name, data: Uint8Array, updated}
*/
var Store = (function () {
    var DB_NAME = "cpemu", DB_VER = 1, CHUNK = 16 * 1024 * 1024;
    var dbp = null;
    function open() {
        if (dbp) return dbp;
        dbp = new Promise(function (res, rej) {
            var r = indexedDB.open(DB_NAME, DB_VER);
            r.onupgradeneeded = function () {
                var db = r.result;
                if (!db.objectStoreNames.contains("roms")) db.createObjectStore("roms", { keyPath: "id" });
                if (!db.objectStoreNames.contains("chunks")) db.createObjectStore("chunks");
                if (!db.objectStoreNames.contains("art")) db.createObjectStore("art");
                if (!db.objectStoreNames.contains("saves")) db.createObjectStore("saves");
                if (!db.objectStoreNames.contains("states")) db.createObjectStore("states");
                if (!db.objectStoreNames.contains("bios")) db.createObjectStore("bios");
            };
            r.onsuccess = function () { res(r.result); };
            r.onerror = function () { rej(r.error); };
        });
        return dbp;
    }
    function tx(store, mode, fn) {
        return open().then(function (db) {
            return new Promise(function (res, rej) {
                var t = db.transaction(store, mode);
                var s = t.objectStore(store);
                var out = fn(s);
                t.oncomplete = function () { res(out && out.result !== undefined ? out.result : (out && out.__v)); };
                t.onerror = function () { rej(t.error); };
                t.onabort = function () { rej(t.error || new Error("Storage aborted (storage full?)")); };
            });
        });
    }
    function get(store, key) { return tx(store, "readonly", function (s) { return s.get(key); }); }
    function put(store, val, key) { return tx(store, "readwrite", function (s) { key === undefined ? s.put(val) : s.put(val, key); }); }
    function del(store, key) { return tx(store, "readwrite", function (s) { s.delete(key); }); }
    function all(store) { return tx(store, "readonly", function (s) { return s.getAll(); }); }
    function keys(store) { return tx(store, "readonly", function (s) { return s.getAllKeys(); }); }

    function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

    // Save an uploaded file in chunks. progress(fraction)
    function addRom(file, system, extra, progress) {
        var id = newId();
        var n = Math.max(1, Math.ceil(file.size / CHUNK));
        var i = 0;
        function next() {
            if (i >= n) {
                var rec = Object.assign({ id: id, system: system, name: file.name.replace(/\.[^.]+$/, ""), fileName: file.name,
                    size: file.size, chunks: n, added: Date.now(), lastPlayed: 0 }, extra || {});
                return put("roms", rec).then(function () { return rec; });
            }
            return file.slice(i * CHUNK, Math.min(file.size, (i + 1) * CHUNK)).arrayBuffer().then(function (buf) {
                return put("chunks", buf, [id, i]);
            }).then(function () {
                i++;
                if (progress) progress(i / n);
                return next();
            });
        }
        return next().catch(function (e) {
            // roll back partial writes
            var p = Promise.resolve();
            for (var k = 0; k < n; k++) (function (k) { p = p.then(function () { return del("chunks", [id, k]); }); })(k);
            return p.then(function () { throw e; });
        });
    }
    // Games from the site's roms/ folder are downloaded each time they are played.
    function remoteFile(rec, progress) {
        return fetch(rec.remote).then(function (r) {
            if (!r.ok) throw new Error("Could not download " + rec.fileName + " (" + r.status + ")");
            var total = +r.headers.get("content-length") || rec.size || 0;
            if (!r.body || !r.body.getReader || !total) return r.blob().then(function (b) { return new File([b], rec.fileName); });
            var reader = r.body.getReader(), parts = [], got = 0;
            function pump() {
                return reader.read().then(function (x) {
                    if (x.done) return new File(parts, rec.fileName);
                    parts.push(x.value); got += x.value.length;
                    if (progress) progress(Math.min(1, got / total));
                    return pump();
                });
            }
            return pump();
        });
    }
    function romFile(rec, progress) {
        if (rec.remote) return remoteFile(rec, progress);
        var parts = [], i = 0;
        function next() {
            if (i >= rec.chunks) return new File(parts, rec.fileName);
            return get("chunks", [rec.id, i]).then(function (buf) {
                if (!buf) throw new Error("ROM data missing");
                parts.push(buf); i++;
                if (progress) progress(i / rec.chunks);
                return next();
            });
        }
        return next();
    }
    function deleteRom(rec) {
        var p = del("roms", rec.id).then(function () { return del("art", rec.id); });
        for (var k = 0; k < rec.chunks; k++) (function (k) { p = p.then(function () { return del("chunks", [rec.id, k]); }); })(k);
        return p;
    }
    function listStates(romId) {
        return keys("states").then(function (ks) {
            return ks.filter(function (k) { return String(k).indexOf(romId + ":") === 0; });
        });
    }

    // ---- BIOS: one uploaded on the phone wins, then one in the site's bios/<system>/ folder.
    var siteBiosList = null;
    function siteBiosInfo() {
        if (!siteBiosList) siteBiosList = fetch("bios/bios.json", { cache: "no-cache" })
            .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
        return siteBiosList;
    }
    function siteBiosName(sys) {
        return siteBiosInfo().then(function (j) { var f = j[sys === "psx" ? "ps1" : sys]; return f ? f.split("/").pop() : null; });
    }
    function resolveBios(sys) {
        return get("bios", sys).then(function (own) {
            if (own) return own;
            return siteBiosInfo().then(function (j) {
                var f = j[sys === "psx" ? "ps1" : sys];
                if (!f) return null;
                return fetch("bios/" + f.split("/").map(encodeURIComponent).join("/")).then(function (r) {
                    if (!r.ok) return null;
                    return r.arrayBuffer().then(function (b) { return { name: f.split("/").pop(), data: new Uint8Array(b), site: true }; });
                }).catch(function () { return null; });
            });
        });
    }

    // ---- Settings (small, localStorage) ----
    var SETTINGS_DEF = { rotate: "auto", sound: true, smooth: true, skipBoot: true, autosave: true, slot: 1, ffSpeed: 2 };
    function settings() {
        var s = {};
        try { s = JSON.parse(localStorage.getItem("cpemu_settings") || "{}"); } catch (e) {}
        return Object.assign({}, SETTINGS_DEF, s);
    }
    function setSetting(k, v) {
        var s = settings(); s[k] = v;
        try { localStorage.setItem("cpemu_settings", JSON.stringify(s)); } catch (e) {}
    }

    // ---- Downloads ----
    function download(data, name, mime) {
        var blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
    }

    // ---- Minimal ZIP (store only) for save backups ----
    var CRC_T = null;
    function crc32(u8) {
        if (!CRC_T) { CRC_T = new Int32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c; } }
        var crc = -1;
        for (var i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
        return (crc ^ -1) >>> 0;
    }
    function zip(files) { // [{name, data:Uint8Array}]
        var enc = new TextEncoder(), parts = [], central = [], off = 0;
        var now = new Date();
        var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
        var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        files.forEach(function (f) {
            var nm = enc.encode(f.name), d = f.data, crc = crc32(d);
            var h = new DataView(new ArrayBuffer(30));
            h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true);
            h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
            h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
            parts.push(new Uint8Array(h.buffer), nm, d);
            var c = new DataView(new ArrayBuffer(46));
            c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true);
            c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
            c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nm.length, true);
            c.setUint32(42, off, true);
            central.push(new Uint8Array(c.buffer), nm);
            off += 30 + nm.length + d.length;
        });
        var csize = central.reduce(function (a, b) { return a + b.length; }, 0);
        var e = new DataView(new ArrayBuffer(22));
        e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
        e.setUint32(12, csize, true); e.setUint32(16, off, true);
        return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: "application/zip" });
    }
    function unzip(u8) { // stored entries only (what zip() writes)
        var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [], dec = new TextDecoder();
        var eocd = -1;
        for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        if (eocd < 0) throw new Error("Not a zip file");
        var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true);
        for (var n = 0; n < count; n++) {
            var method = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true);
            var nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
            var lho = dv.getUint32(p + 42, true);
            var name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
            var lnl = dv.getUint16(lho + 26, true), lxl = dv.getUint16(lho + 28, true);
            var start = lho + 30 + lnl + lxl;
            if (method === 0) out.push({ name: name, data: u8.slice(start, start + csz) });
            p += 46 + nlen + xlen + clen;
        }
        return out;
    }

    return { open: open, get: get, put: put, del: del, all: all, keys: keys, addRom: addRom, romFile: romFile,
        deleteRom: deleteRom, resolveBios: resolveBios, siteBiosName: siteBiosName, listStates: listStates, settings: settings, setSetting: setSetting,
        download: download, zip: zip, unzip: unzip };
})();
