"use strict";
/*
 Generic save-state support for the IodineGBA core.
 IodineGBA has no save states of its own, so this walks the emulator's
 object graph (starting at IOCore), records every primitive, typed array
 and object reference, and restores them in place. Methods are recorded
 by name (Constructor.prototype.method) so states survive a page reload.
 The ROM and BIOS buffers are never written into a state.
*/
var IodineSnapshot = (function () {
    var TYPED = ["Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
        "Int32Array", "Uint32Array", "Float32Array", "Float64Array"];
    var fnToName = null, nameToFn = null, ctorByName = null;

    function buildRegistry() {
        if (fnToName) return;
        fnToName = new Map(); nameToFn = {}; ctorByName = {};
        var names = Object.getOwnPropertyNames(window);
        for (var i = 0; i < names.length; i++) {
            var n = names[i];
            if (!/^(GameBoyAdvance|getGameBoyAdvance)/.test(n)) continue;
            var c;
            try { c = window[n]; } catch (e) { continue; }
            if (typeof c !== "function") continue;
            ctorByName[n] = c;
            fnToName.set(c, n); nameToFn[n] = c;
            var p = c.prototype;
            if (!p) continue;
            var props = Object.getOwnPropertyNames(p);
            for (var j = 0; j < props.length; j++) {
                var v;
                try { v = p[props[j]]; } catch (e) { continue; }
                if (typeof v === "function" && props[j] !== "constructor") {
                    var key = n + "." + props[j];
                    if (!fnToName.has(v)) fnToName.set(v, key);
                    nameToFn[key] = v;
                }
            }
        }
    }
    function ctorName(o) {
        var p = Object.getPrototypeOf(o);
        if (p === Object.prototype || p === null) return "Object";
        if (p === Array.prototype) return "Array";
        var c = p.constructor;
        return (c && c.name) ? c.name : "Object";
    }
    function isTyped(o) { return ArrayBuffer.isView(o) && !(o instanceof DataView); }

    // Serialize: returns {meta, objs, bufs} where bufs are Uint8Array copies.
    function capture(root, opts) {
        buildRegistry();
        var excludeObjs = new Set(opts.excludeObjects || []);
        var excludeBufs = new Set(opts.excludeBuffers || []);
        var ids = new Map(), objs = [], bufIds = new Map(), bufs = [];
        var unknownFns = 0;
        function bufId(b) {
            if (bufIds.has(b)) return bufIds.get(b);
            var id = bufs.length;
            bufIds.set(b, id);
            bufs.push(excludeBufs.has(b) ? null : new Uint8Array(b.slice(0)));
            return id;
        }
        function idOf(o) {
            if (ids.has(o)) return ids.get(o);
            var id = objs.length;
            ids.set(o, id);
            objs.push(null);
            queue.push(o);
            return id;
        }
        function enc(v) {
            var t = typeof v;
            if (v === null || t === "number" || t === "boolean" || t === "string") return v;
            if (t === "undefined") return { u: 1 };
            if (t === "function") {
                var n = fnToName.get(v);
                if (n) return { f: n };
                unknownFns++;
                return { k: 1 };   // keep whatever is live
            }
            if (t === "object") {
                if (excludeObjs.has(v)) return { k: 1 };
                if (v instanceof ArrayBuffer) return { r: idOf(v) };
                if (typeof Node !== "undefined" && v instanceof Node) return { k: 1 };
                return { r: idOf(v) };
            }
            return { k: 1 };
        }
        var queue = [];
        idOf(root);
        while (queue.length) {
            var o = queue.shift();
            var id = ids.get(o);
            var rec;
            if (o instanceof ArrayBuffer) {
                rec = { c: "AB", b: bufId(o) };
            } else if (isTyped(o)) {
                rec = { c: ctorName(o), b: bufId(o.buffer), o: o.byteOffset, l: o.length };
            } else if (Array.isArray(o)) {
                var items = new Array(o.length);
                for (var i = 0; i < o.length; i++) items[i] = enc(o[i]);
                rec = { c: "Array", a: items };
            } else {
                var props = {};
                var keys = Object.keys(o);
                for (var k = 0; k < keys.length; k++) props[keys[k]] = enc(o[keys[k]]);
                rec = { c: ctorName(o), p: props };
            }
            objs[id] = rec;
        }
        return { objs: objs, bufs: bufs, unknownFns: unknownFns };
    }

    function restore(root, snap) {
        buildRegistry();
        var objs = snap.objs, bufs = snap.bufs;
        var live = new Array(objs.length);
        var liveBufs = new Array(bufs.length);
        live[0] = root;
        // Pass 1: match snapshot objects to live objects by walking both graphs.
        var queue = [0], seen = new Set([0]);
        function matchChild(rec, candidate) {
            if (candidate === null || typeof candidate !== "object") return null;
            if (rec.c === "AB") return candidate instanceof ArrayBuffer ? candidate : null;
            if (rec.c === "Array") return Array.isArray(candidate) ? candidate : null;
            if (TYPED.indexOf(rec.c) >= 0) {
                return (isTyped(candidate) && ctorName(candidate) === rec.c && candidate.length === rec.l) ? candidate : null;
            }
            return (ctorName(candidate) === rec.c) ? candidate : null;
        }
        function visitRef(childId, candidate) {
            if (live[childId] === undefined) {
                var m = matchChild(objs[childId], candidate);
                if (m) live[childId] = m;
            }
            if (!seen.has(childId)) { seen.add(childId); queue.push(childId); }
        }
        while (queue.length) {
            var id = queue.shift();
            var rec = objs[id], lo = live[id];
            if (lo === undefined) continue;
            if (rec.a) {
                for (var i = 0; i < rec.a.length; i++) {
                    var v = rec.a[i];
                    if (v && typeof v === "object" && "r" in v) visitRef(v.r, lo ? lo[i] : undefined);
                }
            } else if (rec.p) {
                for (var key in rec.p) {
                    var pv = rec.p[key];
                    if (pv && typeof pv === "object" && "r" in pv) visitRef(pv.r, lo ? lo[key] : undefined);
                }
            }
        }
        // Pass 2: create anything that has no live counterpart (late-created objects).
        function getBuf(bid, liveCandidate) {
            if (liveBufs[bid]) return liveBufs[bid];
            if (liveCandidate && liveCandidate.byteLength === (bufs[bid] ? bufs[bid].length : liveCandidate.byteLength)) {
                liveBufs[bid] = liveCandidate;
            } else if (bufs[bid]) {
                liveBufs[bid] = new ArrayBuffer(bufs[bid].length);
            } else {
                throw new Error("State refers to ROM data that is not loaded.");
            }
            return liveBufs[bid];
        }
        // Typed arrays that matched decide which live buffer each snapshot buffer maps to.
        for (var t = 0; t < objs.length; t++) {
            var r = objs[t];
            if (live[t] !== undefined) {
                if (r.c === "AB") getBuf(r.b, live[t]);
                else if (TYPED.indexOf(r.c) >= 0) getBuf(r.b, live[t].buffer);
            }
        }
        for (var u = 0; u < objs.length; u++) {
            if (live[u] !== undefined) continue;
            var ru = objs[u];
            if (ru.c === "AB") live[u] = getBuf(ru.b, null);
            else if (TYPED.indexOf(ru.c) >= 0) live[u] = new window[ru.c](getBuf(ru.b, null), ru.o, ru.l);
            else if (ru.c === "Array") live[u] = [];
            else if (ru.c === "Object") live[u] = {};
            else if (ctorByName[ru.c]) live[u] = Object.create(ctorByName[ru.c].prototype);
            else live[u] = {};
        }
        // Pass 3: copy buffer contents.
        for (var b = 0; b < bufs.length; b++) {
            if (bufs[b] && liveBufs[b]) new Uint8Array(liveBufs[b]).set(bufs[b]);
        }
        // Pass 4: assign properties.
        function dec(v, current) {
            if (v === null || typeof v !== "object") return v;
            if (v.u) return undefined;
            if (v.k) return current;
            if (v.f) return nameToFn[v.f] || current;
            if ("r" in v) return live[v.r];
            return current;
        }
        for (var w = 0; w < objs.length; w++) {
            var rw = objs[w], lw = live[w];
            if (rw.a) {
                lw.length = rw.a.length;
                for (var x = 0; x < rw.a.length; x++) lw[x] = dec(rw.a[x], lw[x]);
            } else if (rw.p) {
                for (var key2 in rw.p) lw[key2] = dec(rw.p[key2], lw[key2]);
            }
        }
    }

    // Binary container: "IGBASTATE1" + u32 jsonLen + json + buffers.
    function pack(snap) {
        var lens = snap.bufs.map(function (b) { return b ? b.length : -1; });
        var json = JSON.stringify({ objs: snap.objs, lens: lens });
        var jbytes = new TextEncoder().encode(json);
        var total = 10 + 4 + jbytes.length;
        snap.bufs.forEach(function (b) { if (b) total += b.length; });
        var out = new Uint8Array(total);
        out.set(new TextEncoder().encode("IGBASTATE1"), 0);
        new DataView(out.buffer).setUint32(10, jbytes.length, true);
        out.set(jbytes, 14);
        var off = 14 + jbytes.length;
        snap.bufs.forEach(function (b) { if (b) { out.set(b, off); off += b.length; } });
        return out;
    }
    function unpack(bytes) {
        var magic = new TextDecoder().decode(bytes.subarray(0, 10));
        if (magic !== "IGBASTATE1") throw new Error("Not a GBA state");
        var jlen = new DataView(bytes.buffer, bytes.byteOffset).getUint32(10, true);
        var meta = JSON.parse(new TextDecoder().decode(bytes.subarray(14, 14 + jlen)));
        var off = 14 + jlen, bufs = [];
        meta.lens.forEach(function (l) {
            if (l < 0) bufs.push(null);
            else { bufs.push(bytes.slice(off, off + l)); off += l; }
        });
        return { objs: meta.objs, bufs: bufs };
    }

    return {
        save: function (emu) {
            var io = emu.IOCore;
            var exBufs = [];
            [io.ROM, io.BIOS, io.cartridge && io.cartridge.ROM, io.memory && io.memory.BIOS].forEach(function (a) {
                if (a && a.buffer) exBufs.push(a.buffer);
            });
            var snap = capture(io, { excludeObjects: [io.coreExposed], excludeBuffers: exBufs });
            return pack(snap);
        },
        load: function (emu, bytes) {
            restore(emu.IOCore, unpack(bytes));
        }
    };
})();
