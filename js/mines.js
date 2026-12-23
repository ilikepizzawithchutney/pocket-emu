"use strict";
/* Minesweeper for the sideways 160x128 screen. D-pad moves, OK/5 opens,
   8 flags, 0 opens around a number (chord). First open is always safe. */
(function () {
    var LEVELS = {
        easy: { name: "Easy", cols: 10, rows: 8, mines: 10 },
        normal: { name: "Normal", cols: 16, rows: 10, mines: 25 },
        hard: { name: "Hard", cols: 16, rows: 10, mines: 35 }
    };
    var lvlKey, L, cells, cx, cy, state, flags, opened, startT, timerId, elapsed;
    var board, hdrT, hdrR;

    function best(k) { try { return +localStorage.getItem("cpemu_mines_best_" + k) || 0; } catch (e) { return 0; } }
    function setBest(k, v) { try { localStorage.setItem("cpemu_mines_best_" + k, String(v)); } catch (e) {} }

    // ---- Saved game (browser storage). Written on every flag and every open.
    var SAVE_KEY = "cpemu_mines_save";
    function saveGame() {
        if (state !== "play") return;
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify({
                lvl: lvlKey, cx: cx, cy: cy, elapsed: Math.floor((Date.now() - startT) / 1000), saved: Date.now(),
                c: cells.map(function (c) { return (c.mine ? 1 : 0) | (c.open ? 2 : 0) | (c.flag ? 4 : 0); }).join("")
            }));
        } catch (e) {}
    }
    function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }
    function savedGame() {
        try {
            var g = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
            if (g && LEVELS[g.lvl] && g.c && g.c.length === LEVELS[g.lvl].cols * LEVELS[g.lvl].rows) return g;
        } catch (e) {}
        return null;
    }
    function resumeGame(g) {
        lvlKey = g.lvl; L = LEVELS[lvlKey];
        cells = [];
        flags = 0; opened = 0;
        for (var i = 0; i < g.c.length; i++) {
            var v = +g.c.charAt(i);
            var c = { mine: !!(v & 1), open: !!(v & 2), flag: !!(v & 4), n: 0 };
            if (c.flag) flags++;
            if (c.open && !c.mine) opened++;
            cells.push(c);
        }
        for (var y = 0; y < L.rows; y++) for (var x = 0; x < L.cols; x++) {
            var n = 0;
            around(x, y, function (ax, ay) { if (cells[idx(ax, ay)].mine) n++; });
            cells[idx(x, y)].n = n;
        }
        cx = g.cx; cy = g.cy;
        state = "play"; elapsed = g.elapsed || 0;
        startT = Date.now() - elapsed * 1000;
        clearInterval(timerId);
        timerId = setInterval(function () { elapsed = Math.floor((Date.now() - startT) / 1000); header(); }, 500);
        build(); draw();
    }

    function newGame(k) {
        clearSave();
        lvlKey = k || lvlKey || localStorage.getItem("cpemu_mines_level") || "normal";
        try { localStorage.setItem("cpemu_mines_level", lvlKey); } catch (e) {}
        L = LEVELS[lvlKey];
        cells = [];
        for (var i = 0; i < L.cols * L.rows; i++) cells.push({ mine: false, open: false, flag: false, n: 0 });
        cx = Math.floor(L.cols / 2); cy = Math.floor(L.rows / 2);
        state = "ready"; flags = 0; opened = 0; elapsed = 0;
        clearInterval(timerId); timerId = null;
        build();
        draw();
    }
    function idx(x, y) { return y * L.cols + x; }
    function around(x, y, fn) {
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            var nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < L.cols && ny < L.rows) fn(nx, ny);
        }
    }
    function layMines(sx, sy) {
        // keep the first cell and its neighbours free
        var banned = {}; banned[idx(sx, sy)] = 1;
        around(sx, sy, function (x, y) { banned[idx(x, y)] = 1; });
        var free = [];
        for (var i = 0; i < cells.length; i++) if (!banned[i]) free.push(i);
        for (var m = 0; m < L.mines && free.length; m++) {
            var j = Math.floor(Math.random() * free.length);
            cells[free[j]].mine = true;
            free.splice(j, 1);
        }
        for (var y = 0; y < L.rows; y++) for (var x = 0; x < L.cols; x++) {
            var n = 0;
            around(x, y, function (ax, ay) { if (cells[idx(ax, ay)].mine) n++; });
            cells[idx(x, y)].n = n;
        }
        state = "play";
        startT = Date.now();
        timerId = setInterval(function () { elapsed = Math.floor((Date.now() - startT) / 1000); header(); }, 500);
    }
    function open(x, y) {
        var c = cells[idx(x, y)];
        if (c.open || c.flag) return;
        if (state === "ready") layMines(x, y);
        if (state !== "play") return;
        if (c.mine) { c.open = true; lose(); return; }
        // flood fill
        var stack = [[x, y]];
        while (stack.length) {
            var p = stack.pop(), cc = cells[idx(p[0], p[1])];
            if (cc.open || cc.flag) continue;
            cc.open = true; opened++;
            if (cc.n === 0) around(p[0], p[1], function (ax, ay) { if (!cells[idx(ax, ay)].open) stack.push([ax, ay]); });
        }
        if (opened === L.cols * L.rows - L.mines) win();
    }
    function chord(x, y) {
        var c = cells[idx(x, y)];
        if (!c.open || !c.n) return;
        var f = 0;
        around(x, y, function (ax, ay) { if (cells[idx(ax, ay)].flag) f++; });
        if (f !== c.n) return;
        around(x, y, function (ax, ay) { if (state === "play") open(ax, ay); });
    }
    function flag(x, y) {
        var c = cells[idx(x, y)];
        if (c.open || state === "lost" || state === "won") return;
        c.flag = !c.flag;
        flags += c.flag ? 1 : -1;
    }
    function lose() {
        state = "lost";
        clearSave();
        clearInterval(timerId);
        cells.forEach(function (c) { if (c.mine) c.open = true; });
        UI.toast("Boom! OK for a new game", 3000);
    }
    function win() {
        state = "won";
        clearSave();
        clearInterval(timerId);
        elapsed = Math.floor((Date.now() - startT) / 1000);
        cells.forEach(function (c) { if (c.mine && !c.flag) { c.flag = true; flags++; } });
        var b = best(lvlKey), rec = !b || elapsed < b;
        if (rec) setBest(lvlKey, elapsed);
        UI.toast((rec ? "New best! " : "Cleared! ") + elapsed + "s", 3500);
    }

    // ---- drawing
    var cellEls = [];
    function build() {
        board.innerHTML = "";
        var W = board.clientWidth, H = board.clientHeight;
        var size = Math.floor(Math.min(W / L.cols, H / L.rows));
        board.style.setProperty("--c", size + "px");
        var grid = document.createElement("div");
        grid.className = "mgrid";
        grid.style.gridTemplateColumns = "repeat(" + L.cols + ", " + size + "px)";
        grid.style.fontSize = Math.max(6, Math.floor(size * 0.8)) + "px";
        cellEls = [];
        for (var i = 0; i < cells.length; i++) {
            var d = document.createElement("div");
            d.className = "mc";
            d.style.width = d.style.height = size + "px";
            d.style.lineHeight = size + "px";
            grid.appendChild(d);
            cellEls.push(d);
        }
        board.appendChild(grid);
    }
    function header() {
        hdrT.textContent = "\u2691 " + (L.mines - flags);
        var b = best(lvlKey);
        hdrR.textContent = (state === "ready" ? "0" : elapsed) + "s" + (b ? " \u00B7 best " + b + "s" : "");
    }
    function draw() {
        for (var y = 0; y < L.rows; y++) for (var x = 0; x < L.cols; x++) {
            var i = idx(x, y), c = cells[i], d = cellEls[i];
            var cls = "mc", txt = "";
            if (c.open) {
                cls += " o";
                if (c.mine) { cls += " m"; txt = "\u2739"; }
                else if (c.n) { txt = c.n; cls += " n" + c.n; }
            } else if (c.flag) {
                cls += " f";
                if (state === "lost" && !c.mine) { cls += " bad"; txt = "x"; }
            }
            if (x === cx && y === cy) cls += " cur";
            d.className = cls;
            d.textContent = txt;
        }
        header();
    }

    // ---- menus
    function menu() {
        UI.push({
            title: "Minesweeper", soft: ["Select", "", "Back"],
            items: [
                { label: "Resume", action: function () { UI.clear(); } },
                { label: "New game", action: function () {
                    if (state === "play") Menus.confirm("Start a new game? The saved one is replaced.", function () { UI.clear(); newGame(); });
                    else { UI.clear(); newGame(); }
                } },
                { label: "Difficulty", value: function () { return L.name; }, action: function () {
                    var order = ["easy", "normal", "hard"];
                    var k = order[(order.indexOf(lvlKey) + 1) % 3];
                    if (state === "play") Menus.confirm("Change difficulty? This starts a new game.", function () { newGame(k); UI.render(); });
                    else { newGame(k); UI.render(); }
                } },
                { label: "Best times", action: bests },
                { label: "How to play", action: help },
                { label: "Back to library", action: function () { location.href = "index.html"; } }
            ]
        });
    }
    function bests() {
        UI.push({ title: "Best times", soft: ["", "", "Back"], items: ["easy", "normal", "hard"].map(function (k) {
            return { label: LEVELS[k].name + " (" + LEVELS[k].cols + "x" + LEVELS[k].rows + ", " + LEVELS[k].mines + ")",
                value: best(k) ? best(k) + "s" : "-", cls: "dim", action: function () {} };
        }) });
    }
    function help() {
        UI.push({ title: "How to play", soft: ["", "", "Back"], items: [], text:
            "<b>D-pad</b> move &nbsp; <b>OK / 5</b> open<br><b>8</b> flag &nbsp; <b>0</b> open around a number<br>" +
            "Numbers count the mines touching a square. Open every safe square to win. Your first open is always safe." });
    }

    function onKey(e) {
        var k = UI.keyName(e);
        if (!k) return;
        e.preventDefault();
        if (k === "rsk") UI.noteRsk();
        if (UI.isOpen()) { UI.handleKey(k); return; }
        if (k === "lsk" || k === "rsk") { menu(); return; }
        if (state === "lost" || state === "won") {
            if (k === "ok" || k === "5") { newGame(); return; }
        }
        if (k === "up") cy = (cy - 1 + L.rows) % L.rows;
        else if (k === "down") cy = (cy + 1) % L.rows;
        else if (k === "left") cx = (cx - 1 + L.cols) % L.cols;
        else if (k === "right") cx = (cx + 1) % L.cols;
        else if (k === "ok" || k === "5") { if (cells[idx(cx, cy)].open) chord(cx, cy); else open(cx, cy); saveGame(); }
        else if (k === "8") { flag(cx, cy); saveGame(); if (state === "play") UI.toast("Saved", 700); }
        else if (k === "0") { chord(cx, cy); saveGame(); }
        else return;
        draw();
    }

    window.addEventListener("load", function () {
        UI.boot();
        board = document.getElementById("board");
        hdrT = document.querySelector("#mines .hdr .t");
        hdrR = document.querySelector("#mines .hdr .r");
        UI.onResize = function () { if (L) { build(); draw(); } };
        UI.initBack(function () { if (UI.isOpen()) UI.handleKey("rsk"); else menu(); });
        document.addEventListener("keydown", onKey);
        var g = savedGame();
        if (g) {
            resumeGame(g);
            UI.push({ title: "Minesweeper", soft: ["Select", "", "Continue"],
                text: "Saved game: " + LEVELS[g.lvl].name + ", " + (g.elapsed || 0) + "s, " + UI.fmtDate(g.saved),
                items: [
                    { label: "Continue saved game", action: function () { UI.clear(); } },
                    { label: "New game", action: function () { UI.clear(); newGame(); } },
                    { label: "Back to library", action: function () { location.href = "index.html"; } }
                ] });
            return;
        }
        newGame();
        if (!localStorage.getItem("cpemu_mines_seen")) {
            try { localStorage.setItem("cpemu_mines_seen", "1"); } catch (e) {}
            help();
        }
    });
})();
