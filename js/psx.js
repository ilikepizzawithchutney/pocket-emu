"use strict";
/* PS1 core adapter: EmulatorJS + PCSX ReARMed (WebAssembly), driven from the keypad.
   Without a BIOS file PCSX ReARMed uses its built-in HLE BIOS. */
Player.boot(function (rec) {
    // RetroPad indexes used by EmulatorJS simulateInput
    var BTN = { cross: 0, square: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, circle: 8, triangle: 9,
        l1: 10, r1: 11, l2: 12, r2: 13 };
    var lastSave = null, pending = null;

    function same(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    UI.busy("Loading game...", 0);
    return Promise.all([
        Store.romFile(rec, function (f) { UI.busy("Loading game...", f); }),
        Store.get("bios", "psx"),
        Store.get("saves", rec.id)
    ]).then(function (r) {
        var game = r[0], bios = r[1], save = r[2];
        if (save) lastSave = save.data;
        return new Promise(function (resolve, reject) {
            var s = Store.settings();
            window.EJS_player = "#ejs";
            window.EJS_core = "pcsx_rearmed";
            window.EJS_pathtodata = "vendor/ejs/";
            window.EJS_DEBUG_XX = true;            // load the unminified sources we ship; also stops EJS caching ROMs twice
            window.EJS_disableDatabases = true;
            window.EJS_gameUrl = game;
            window.EJS_gameName = rec.name;
            window.EJS_gameID = rec.id;
            if (bios) {
                // PCSX ReARMed looks for scph*.bin in the system folder
                var bname = /^scph/i.test(bios.name) ? bios.name.toLowerCase() : "scph5501.bin";
                window.EJS_biosUrl = new File([bios.data], bname);
            }
            window.EJS_startOnLoaded = true;
            // fill the whole landscape screen (stretched) instead of letterboxing to 4:3
            window.EJS_extraRetroarchCfg = "aspect_ratio_index = \"24\"\nvideo_scale_integer = false\nvideo_smooth = " + (s.smooth ? "true" : "false") + "\n";
            window.EJS_volume = s.sound ? 1 : 0;
            window.EJS_language = "en-US";
            window.EJS_disableAutoLang = true;
            window.EJS_noAutoFocus = true;
            window.EJS_backgroundColor = "#000";
            window.EJS_color = "#05aef2";
            window.EJS_defaultControls = { 0: {}, 1: {}, 2: {}, 3: {} };   // the keypad is handled by player.js
            window.EJS_Buttons = { playPause: false, restart: false, mute: false, settings: false, fullscreen: false,
                saveState: false, loadState: false, screenRecord: false, gamepad: false, cheat: false, volume: false,
                saveSavFiles: false, loadSavFiles: false, quickSave: false, quickLoad: false, screenshot: false,
                cacheManager: false, exitEmulation: false, netplay: false, diskButton: false, contextMenu: false };
            window.EJS_defaultOptions = { "pcsx_rearmed_frameskip_type": "auto", "pcsx_rearmed_show_bios_bootlogo": "disabled" };
            var timeout = setTimeout(function () { reject(new Error("The PS1 core did not start (no WebAssembly?)")); }, 120000);

            window.EJS_onGameStart = function () {
                clearTimeout(timeout);
                var E = window.EJS_emulator, gm = E.gameManager;
                // restore the memory card from browser storage
                if (lastSave) {
                    try {
                        var path = gm.getSaveFilePath();
                        var dir = path.substring(0, path.lastIndexOf("/"));
                        if (dir && !gm.FS.analyzePath(dir).exists) gm.FS.mkdirTree ? gm.FS.mkdirTree(dir) : gm.mkdir(dir);
                        try { gm.FS.unlink(path); } catch (e) {}
                        gm.FS.writeFile(path, lastSave);
                        gm.loadSaveFiles();
                    } catch (e) { UI.toast("Could not load memory card: " + e.message, 3000); }
                }
                resolve({
                    system: "psx",
                    press: function (b) { gm.simulateInput(0, BTN[b], 1); },
                    release: function (b) { gm.simulateInput(0, BTN[b], 0); },
                    pause: function () { E.pause(true); },
                    resume: function () { E.play(true); },
                    saveState: function () { return Promise.resolve(gm.getState()); },
                    loadState: function (bytes) { gm.loadState(bytes); return Promise.resolve(); },
                    flushSave: function () {
                        try {
                            var data = gm.getSaveFile();
                            if (data && !same(data, lastSave)) {
                                lastSave = data.slice(0);
                                pending = Store.put("saves", { data: lastSave, updated: Date.now() }, rec.id);
                            }
                        } catch (e) {}
                        return pending || Promise.resolve();
                    },
                    reset: function () { gm.restart(); },
                    setFastForward: function (on, speed) { gm.setFastForwardRatio(speed); gm.toggleFastForward(on ? 1 : 0); },
                    setSound: function (on) { E.setVolume(on ? 1 : 0); },
                    setSmooth: function () {}
                });
            };
            var sc = document.createElement("script");
            sc.src = "vendor/ejs/loader.js";
            sc.onerror = function () { reject(new Error("Could not load the PS1 core")); };
            document.body.appendChild(sc);
            UI.busy("Starting PS1 core...");
            // EmulatorJS draws its own progress text; keep our overlay until the game starts
        });
    });
});
