"use strict";
/* Shared player shell for GBA and PS1: keypad mapping, in-game menu,
   save-state slots, auto-save, fast forward. A core adapter plugs in via
   Player.start(adapter). Adapter interface:
     system, press(btn), release(btn), pause(), resume(), saveState() -> Promise<Uint8Array>,
     loadState(bytes) -> Promise, flushSave() -> Promise, reset(), setFastForward(on, speed),
     setSound(on), setSmooth(on) */
// Track every AudioContext so a key press can start them all. Browsers keep audio
// suspended until the user presses something, and the PS1 core waits on audio.
(function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    window.__audioCtxs = [];
    function Tracked(opts) { var c = new AC(opts); window.__audioCtxs.push(c); return c; }
    Tracked.prototype = AC.prototype;
    window.AudioContext = Tracked;
    if (window.webkitAudioContext) window.webkitAudioContext = Tracked;
})();
var Player = (function () {
    var A = null, rec = null, ff = false, held = {}, running = false;
    var ACTIONS = {
        gba: { "3": "l", "#": "r", "5": "b", "8": "a", "6": "b", "9": "a", "4": "select", "7": "start",
            "2": "@ff", "0": "@menu", "1": "@save", "*": "@load",
            up: "up", down: "down", left: "left", right: "right", ok: "start", lsk: "@menu", rsk: "@menu" },
        psx: { "3": "l1", "#": "r1", "2": "l2", "0": "r2", "6": "square", "9": "triangle", "5": "cross", "8": "circle",
            "4": "select", "7": "start", "1": "@save", "*": "@load",
            up: "up", down: "down", left: "left", right: "right", ok: "start", lsk: "@menu", rsk: "@menu" }
    };

    function param(n) { var m = location.search.match(new RegExp("[?&]" + n + "=([^&]+)")); return m ? decodeURIComponent(m[1]) : null; }
    function loadRecord() {
        var id = param("id");
        if (!id) return Promise.reject(new Error("No game selected"));
        return Store.get("roms", id).then(function (r) { if (!r) throw new Error("Game not found"); rec = r; return r; });
    }

    function slotKey(slot) { return rec.id + ":" + slot; }
    function saveState(slot, quiet) {
        if (!A) return Promise.resolve();
        return A.saveState().then(function (data) {
            return Store.put("states", { data: data, updated: Date.now() }, slotKey(slot));
        }).then(function () { if (!quiet) UI.toast("Saved state " + slot); })
            .catch(function (e) { if (!quiet) UI.toast("Save state failed: " + e.message, 3000); });
    }
    function loadState(slot) {
        return Store.get("states", slotKey(slot)).then(function (st) {
            if (!st) { UI.toast("Slot " + slot + " is empty"); return false; }
            return A.loadState(st.data).then(function () { UI.toast("Loaded state " + (slot === "auto" ? "(auto)" : slot)); return true; });
        }).catch(function (e) { UI.toast("Load failed: " + e.message, 3000); return false; });
    }
    function setFF(on) {
        ff = on;
        A.setFastForward(on, Store.settings().ffSpeed);
        document.getElementById("ff").textContent = Store.settings().ffSpeed + "x";
        document.getElementById("ff").classList.toggle("hidden", !on);
    }

    function exit() {
        UI.busy("Saving...");
        var p = A.flushSave();
        if (Store.settings().autosave) p = p.then(function () { return saveState("auto", true); });
        p.catch(function () {}).then(function () { location.href = "index.html"; });
    }

    function menu() {
        if (UI.isOpen()) return;
        releaseAll();
        A.pause();
        running = false;
        var slot = function () { return Store.settings().slot; };
        UI.onMenuClosed = function () { if (!running) { running = true; A.resume(); } };
        UI.push({
            title: rec.name, soft: ["Select", "", "Resume"],
            items: [
                { label: "Resume", action: function () { UI.clear(); } },
                { label: "Save state", value: function () { return "slot " + slot(); }, action: function () { saveState(slot()).then(function () { UI.clear(); }); } },
                { label: "Load state", value: function () { return "slot " + slot(); }, action: function () { loadState(slot()).then(function (ok) { if (ok) UI.clear(); }); } },
                { label: "State slot", value: function () { return slot(); }, action: function () { Store.setSetting("slot", slot() % 5 + 1); UI.render(); } },
                { label: "Load auto-save", action: function () { loadState("auto").then(function (ok) { if (ok) UI.clear(); }); } },
                { label: "Fast forward", value: function () { return ff ? "On" : "Off"; }, action: function () { setFF(!ff); UI.render(); } },
                { label: "Saves & states", action: function () {
                    A.flushSave();
                    Menus.gameSaves(rec, { flush: function () { A.flushSave(); }, onUpload: function () {
                        // a fresh game save should not be overridden by an old auto-save
                        Store.del("states", slotKey("auto")).then(function () { location.reload(); });
                    } });
                } },
                { label: "Settings", action: function () { Menus.settings(applySetting); } },
                { label: "Controls", action: function () { Menus.controls(rec.system); } },
                { label: "Restart game", cls: "danger", action: function () { Menus.confirm("Restart? Unsaved progress is lost.", function () { A.reset(); UI.clear(); }); } },
                { label: "Exit to library", action: exit }
            ]
        });
    }
    function applySetting(what) {
        var s = Store.settings();
        if (what === "sound") A.setSound(s.sound);
        if (what === "smooth") { A.setSmooth(s.smooth); document.getElementById("game").classList.toggle("sharp", !s.smooth); }
        if (what === "ff" && ff) setFF(true);
    }

    function releaseAll() { for (var b in held) { if (held[b]) A.release(b); } held = {}; }

    function onKeyDown(e) {
        resumeAudio();
        var k = UI.keyName(e);
        if (!k) return;
        e.preventDefault();
        if (k === "rsk") UI.noteRsk();
        if (UI.isOpen()) { UI.handleKey(k); return; }
        if (!A || !running) return;
        var act = ACTIONS[rec.system][k];
        if (!act) return;
        if (act.charAt(0) === "@") {
            if (e.repeat) return;
            if (act === "@menu") menu();
            else if (act === "@ff") setFF(!ff);
            else if (act === "@save") saveState(Store.settings().slot);
            else if (act === "@load") loadState(Store.settings().slot);
            return;
        }
        if (held[act]) return;
        held[act] = true;
        A.press(act);
    }
    function onKeyUp(e) {
        var k = UI.keyName(e);
        if (!k || !A || !rec) return;
        var act = ACTIONS[rec.system][k];
        if (act && act.charAt(0) !== "@" && held[act]) { held[act] = false; A.release(act); }
    }
    function audioSuspended() {
        return (window.__audioCtxs || []).some(function (c) { return c.state === "suspended"; });
    }
    function resumeAudio() {
        (window.__audioCtxs || []).forEach(function (c) { if (c.state === "suspended") { try { c.resume(); } catch (e) {} } });
    }

    // Boot: UI + record, then hand over to the core-specific start function.
    function boot(startCore) {
        window.addEventListener("load", function () {
            UI.boot();
            document.getElementById("game").classList.toggle("sharp", !Store.settings().smooth);
            UI.initBack(function () { if (UI.isOpen()) UI.handleKey("rsk"); else menu(); });
            document.addEventListener("keydown", onKeyDown);
            document.addEventListener("keyup", onKeyUp);
            window.addEventListener("blur", function () { if (A) releaseAll(); });
            loadRecord().then(function (r) {
                document.title = r.name;
                return startCore(r);
            }).then(function (adapter) {
                A = adapter;
                running = true;
                UI.busy(false);
                if (rec.system === "psx" && audioSuspended()) UI.toast("Press any key to start", 4000);
                // Pick up where the player left off
                if (Store.settings().autosave) {
                    return Store.get("states", slotKey("auto")).then(function (st) {
                        if (st) return A.loadState(st.data).then(function () { UI.toast("Resumed auto-save \u00B7 Menu to restart", 2500); })
                            .catch(function () {});
                    });
                }
            }).catch(function (e) {
                UI.busy(false);
                UI.push({ title: "Error", soft: ["OK", "", "Back"], text: String(e && e.message || e), items: [
                    { label: "Back to library", action: function () { location.href = "index.html"; } }] });
                UI.onMenuClosed = function () { location.href = "index.html"; };
            });
            // Keep saves safe if the app is closed or sent to the background.
            document.addEventListener("visibilitychange", function () {
                if (document.hidden && A) {
                    A.flushSave();
                    if (Store.settings().autosave) saveState("auto", true);
                }
            });
            window.addEventListener("pagehide", function () { if (A) A.flushSave(); });
            setInterval(function () { if (A && running) A.flushSave(); }, 5000);
        });
    }

    return { boot: boot, record: function () { return rec; } };
})();
