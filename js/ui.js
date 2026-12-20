"use strict";
/* Shared UI: rotated stage, keypad mapping, list menus, toast, busy overlay. */
var UI = (function () {
    var stage, rotated = false;

    // ---- Stage: rotate the whole app 90deg clockwise on portrait screens so the
    // phone is held sideways with the display on the left and the keypad on the right.
    function fit() {
        var vw = window.innerWidth, vh = window.innerHeight;
        var mode = Store.settings().rotate;
        rotated = mode === "on" || (mode === "auto" && vh > vw);
        var w = rotated ? vh : vw, h = rotated ? vw : vh;
        stage.style.width = w + "px";
        stage.style.height = h + "px";
        stage.style.transform = rotated ? "translate(" + vw + "px,0) rotate(90deg)" : "none";
        // 1rem = 8px on a 128px-tall landscape stage (QQVGA); scales up on QVGA.
        document.documentElement.style.fontSize = (8 * Math.min(h / 128, w / 160)) + "px";
        if (UI.onResize) UI.onResize();
    }

    // ---- Keys. Returns a logical key name as the player sees it.
    // Rotated: phone Right = up, Left = down, Up = left, Down = right.
    var ROT = { ArrowRight: "up", ArrowLeft: "down", ArrowUp: "left", ArrowDown: "right" };
    var STRAIGHT = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    function keyName(e) {
        var k = e.key;
        if (k === "Up" || k === "Down" || k === "Left" || k === "Right") k = "Arrow" + k;
        if (k && k.indexOf("Arrow") === 0) return (rotated ? ROT : STRAIGHT)[k];
        if (k === "Enter" || k === "Accept" || k === " ") return "ok";
        if (k === "SoftLeft" || k === "Escape" || k === "F1" || k === "Call") return "lsk";
        if (k === "SoftRight" || k === "Backspace" || k === "F2" || k === "BrowserBack" || k === "GoBack" || k === "EndCall") return "rsk";
        if (k === "*" || k === "#" || (k && k.length === 1 && k >= "0" && k <= "9")) return k;
        var c = e.keyCode | 0;
        if (c >= 48 && c <= 57) return String(c - 48);
        if (c >= 96 && c <= 105) return String(c - 96);
        if (c === 106) return "*";
        if (c === 13) return "ok";
        if (c === 37) return keyName({ key: "ArrowLeft" });
        if (c === 38) return keyName({ key: "ArrowUp" });
        if (c === 39) return keyName({ key: "ArrowRight" });
        if (c === 40) return keyName({ key: "ArrowDown" });
        return null;
    }

    // Cloud Phone may send a "back" event for the right soft key instead of a keydown.
    var lastRsk = 0;
    function initBack(handler) {
        window.addEventListener("back", function (e) {
            e.preventDefault();
            if (Date.now() - lastRsk < 400) return;   // already handled as a keydown
            handler();
        });
    }
    function noteRsk() { lastRsk = Date.now(); }

    // ---- Toast / busy
    var toastT = null;
    function toast(msg, ms) {
        var t = document.getElementById("toast");
        t.textContent = msg;
        t.classList.remove("hidden");
        clearTimeout(toastT);
        toastT = setTimeout(function () { t.classList.add("hidden"); }, ms || 1800);
    }
    function busy(msg, frac) {
        var b = document.getElementById("busy");
        if (msg === false) { b.classList.add("hidden"); return; }
        b.classList.remove("hidden");
        b.querySelector(".msg").textContent = msg;
        var bar = b.querySelector(".bar");
        if (typeof frac === "number") { bar.classList.remove("hidden"); bar.firstChild.style.width = Math.round(frac * 100) + "%"; }
        else bar.classList.add("hidden");
    }

    // ---- Screens: a stack of list menus / custom views.
    // A screen: {title, right, items:[{label, value()?, action(), cls}], soft:[l,c,r], onKey(k)->bool, render(body), text}
    var stack = [];
    var el = {};
    function mount() {
        el.root = document.getElementById("menu");
        el.title = el.root.querySelector(".hdr .t");
        el.right = el.root.querySelector(".hdr .r");
        el.body = el.root.querySelector(".body");
        el.soft = el.root.querySelectorAll(".soft span");
    }
    function push(scr) { scr.sel = scr.sel || 0; scr.top = 0; stack.push(scr); show(); render(); }
    function pop() { var s = stack.pop(); if (s && s.onClose) s.onClose(); if (stack.length) render(); else hide(); }
    function replace(scr) { stack.pop(); push(scr); }
    function clear() { stack = []; hide(); }
    function show() { el.root.classList.remove("hidden"); }
    function hide() { el.root.classList.add("hidden"); if (UI.onMenuClosed) UI.onMenuClosed(); }
    function current() { return stack[stack.length - 1]; }
    function isOpen() { return stack.length > 0; }
    function render() {
        var s = current(); if (!s) return;
        el.title.textContent = s.title || "";
        el.right.textContent = typeof s.right === "function" ? s.right() : (s.right || "");
        var soft = s.soft || ["Select", "", "Back"];
        for (var i = 0; i < 3; i++) el.soft[i].textContent = soft[i] || "";
        el.body.innerHTML = "";
        if (s.render) { s.render(el.body); return; }
        if (s.text) {
            var t = document.createElement("div");
            t.className = "text";
            t.innerHTML = s.text;
            el.body.appendChild(t);
            if (!s.items || !s.items.length) return;
        }
        var list = document.createElement("div");
        list.className = "list";
        if (s.text) { list.style.position = "relative"; }
        el.body.appendChild(list);
        var items = s.items || [];
        // visible rows
        var rowH = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.75;
        var avail = (s.text ? el.body.clientHeight - list.offsetTop : el.body.clientHeight) - 2;
        var rows = Math.max(1, Math.floor(avail / rowH));
        if (s.sel < s.top) s.top = s.sel;
        if (s.sel >= s.top + rows) s.top = s.sel - rows + 1;
        for (var j = s.top; j < Math.min(items.length, s.top + rows); j++) {
            var it = items[j];
            var d = document.createElement("div");
            d.className = "item" + (j === s.sel ? " sel" : "") + (it.cls ? " " + it.cls : "");
            var l = document.createElement("span"); l.className = "lbl"; l.textContent = it.label;
            d.appendChild(l);
            var v = typeof it.value === "function" ? it.value() : it.value;
            if (v !== undefined && v !== null && v !== "") {
                var vv = document.createElement("span"); vv.className = "val"; vv.textContent = v; d.appendChild(vv);
            }
            list.appendChild(d);
        }
        if (s.right === undefined && items.length > rows) el.right.textContent = (s.sel + 1) + "/" + items.length;
    }
    function handleKey(k) {
        var s = current(); if (!s) return false;
        if (s.onKey && s.onKey(k)) return true;
        var items = s.items || [];
        if (k === "up" && items.length) { s.sel = (s.sel - 1 + items.length) % items.length; render(); }
        else if (k === "down" && items.length) { s.sel = (s.sel + 1) % items.length; render(); }
        else if (k === "ok" || k === "lsk") { var it = items[s.sel]; if (it && it.action) it.action(it); }
        else if (k === "rsk") { pop(); }
        else return false;
        return true;
    }

    // ---- File picker (Cloud Phone opens a native full-screen picker)
    function pickFile(accept, multiple) {
        return new Promise(function (res) {
            var inp = document.createElement("input");
            inp.type = "file";
            if (accept) inp.accept = accept;
            if (multiple) inp.multiple = true;
            inp.addEventListener("change", function () {
                res(Array.prototype.slice.call(inp.files || []));
                inp.remove();
            });
            document.body.appendChild(inp);
            inp.click();
        });
    }

    function boot() {
        stage = document.getElementById("stage");
        mount();
        fit();
        window.addEventListener("resize", fit);
    }

    function fmtSize(n) {
        if (n > 1048576) return (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + " MB";
        return Math.max(1, Math.round(n / 1024)) + " KB";
    }
    function fmtDate(t) {
        if (!t) return "";
        var d = new Date(t), now = new Date();
        var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
        if (d.toDateString() === now.toDateString()) return hm;
        return d.getDate() + "/" + (d.getMonth() + 1) + " " + hm;
    }

    return { boot: boot, fit: fit, keyName: keyName, initBack: initBack, noteRsk: noteRsk, toast: toast, busy: busy,
        push: push, pop: pop, replace: replace, clear: clear, render: render, current: current, isOpen: isOpen,
        handleKey: handleKey, pickFile: pickFile, fmtSize: fmtSize, fmtDate: fmtDate,
        isRotated: function () { return rotated; }, onResize: null, onMenuClosed: null };
})();
