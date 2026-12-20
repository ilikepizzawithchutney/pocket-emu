"use strict";
/* GBA core adapter: IodineGBA running on the main thread. */
Player.boot(function (rec) {
    var BTN = { a: 0, b: 1, select: 2, start: 3, right: 4, left: 5, up: 6, down: 7, r: 8, l: 9 };
    var emu, blitter, mixerInput, timer = null, startTime = Date.now();
    var saveData = null, saveType = null, lastWritten = null, pendingSave = null;

    function bin(url) {
        return fetch(url).then(function (r) { if (!r.ok) throw new Error("Missing " + url); return r.arrayBuffer(); })
            .then(function (b) { return new Uint8Array(b); });
    }
    function same(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    UI.busy("Loading game...", 0);
    return Promise.all([
        Store.romFile(rec, function (f) { UI.busy("Loading game...", f); }).then(function (f) { return f.arrayBuffer(); }),
        Store.resolveBios("gba"),
        Store.get("saves", rec.id)
    ]).then(function (r) {
        var rom = new Uint8Array(r[0]);
        var save = r[2];
        if (save) { saveData = save.data; saveType = typeof save.saveType === "number" ? save.saveType : null; lastWritten = save.data; }
        return (r[1] ? Promise.resolve(r[1].data) : bin("vendor/gba-oss-bios/gba_bios.bin")).then(function (bios) {
            var s = Store.settings();
            emu = new GameBoyAdvanceEmulator();
            emu.settings.offthreadGfxEnabled = false;   // keep everything on one thread (needed for save states)
            emu.attachPlayStatusHandler(function (playing) {
                if (playing && !timer) {
                    timer = setInterval(function () { emu.timerCallback((Date.now() - startTime) >>> 0); }, 8);
                } else if (!playing && timer) { clearInterval(timer); timer = null; }
            });
            emu.attachSpeedHandler(function () {});
            // Iodine paces the CPU by how fast audio drains. If the browser has not
            // started audio yet (no key pressed, or no sound device) the buffer never
            // drains and the game would freeze, so fall back to wall-clock pacing.
            var baseAdjust = emu.audioUnderrunAdjustment;
            emu.audioUnderrunAdjustment = function () {
                var ctx = window.XAudioJSWebAudioContextHandle;
                if (ctx && ctx.state === "running") baseAdjust.call(emu);
                else emu.CPUCyclesTotal = emu.CPUCyclesPerIteration | 0;
            };
            emu.setIntervalRate(8);

            blitter = new GfxGlueCode(240, 160);
            blitter.attachCanvas(document.getElementById("screen"));
            blitter.setSmoothScaling(s.smooth);
            emu.attachGraphicsFrameHandler(blitter);

            try {
                var mixer = new GlueCodeMixer(document.body);
                mixerInput = new GlueCodeMixerInput(mixer);
                emu.attachAudioHandler(mixerInput);
                mixerInput.setVolume(1);
                if (s.sound) emu.enableAudio();
            } catch (e) { mixerInput = null; }

            // Battery saves go to browser storage, keyed by this game.
            emu.attachSaveExportHandler(function (name, data) {
                if (name.indexOf("TYPE_") === 0) {
                    saveType = data[0] | 0;
                } else {
                    saveData = new Uint8Array(data);
                }
                if (saveData && !same(saveData, lastWritten)) {
                    var copy = saveData.slice(0);
                    lastWritten = copy;
                    pendingSave = Store.put("saves", { data: copy, saveType: saveType, updated: Date.now() }, rec.id)
                        .catch(function (e) { UI.toast("Could not store save: " + e.message, 3000); });
                } else if (saveData && saveType !== null) {
                    // type arrives after data; keep it stored
                    Store.get("saves", rec.id).then(function (sv) {
                        if (sv && sv.saveType !== saveType) { sv.saveType = saveType; Store.put("saves", sv, rec.id); }
                    });
                }
            });
            emu.attachSaveImportHandler(function (name, ok, none) {
                if (name.indexOf("TYPE_") === 0) {
                    if (!saveData) none();
                    else ok(saveType !== null ? [saveType] : []);   // [] = let the core detect the type
                } else {
                    if (saveData) ok(saveData); else none();
                }
            });

            emu.attachBIOS(bios);
            emu.attachROM(rom);
            emu.toggleSkipBootROM(!!s.skipBoot);
            emu.play();
            if ((emu.emulatorStatus & 0x1) === 0) throw new Error("This ROM could not be started");

            return {
                system: "gba",
                press: function (b) { emu.keyDown(BTN[b]); },
                release: function (b) { emu.keyUp(BTN[b]); },
                pause: function () { emu.pause(); },
                resume: function () { emu.play(); },
                saveState: function () { return Promise.resolve(IodineSnapshot.save(emu)); },
                loadState: function (bytes) {
                    return new Promise(function (res, rej) {
                        try { IodineSnapshot.load(emu, bytes); res(); } catch (e) { rej(e); }
                    });
                },
                flushSave: function () { try { emu.exportSave(); } catch (e) {} return pendingSave || Promise.resolve(); },
                reset: function () { emu.restart(); },
                setFastForward: function (on, speed) { emu.setSpeed(on ? speed : 1); },
                setSound: function (on) { if (on) emu.enableAudio(); else emu.disableAudio(); },
                setSmooth: function (on) { blitter.setSmoothScaling(on); }
            };
        });
    });
});
