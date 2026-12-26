"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { plugin: OutlineZoomPlugin, CLASSES, isBlockingEscapeOverlay } = require("../outline_zoom");

function createFakeDom() {
  const listeners = new Map();
  const makeEl = (tag, attrs = {}, text = "") => {
    const cls = new Set();
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs: { ...attrs },
      style: {
        _props: {},
        setProperty(k, v) { this._props[k] = v; },
      },
      _text: text,
      children: [],
      parentElement: null,
      isConnected: true,
      id: attrs.id || "",
      className: "",
      title: "",
      scrollTop: 0,
      scrollIntoViewCalled: 0,
      classList: {
        add: (...names) => names.forEach(n => cls.add(n)),
        remove: (...names) => names.forEach(n => cls.delete(n)),
        contains: name => cls.has(name),
      },
      getAttribute: name => el.attrs[name] ?? null,
      setAttribute: (name, val) => { el.attrs[name] = val; },
      appendChild(child) {
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx === -1) el.children.push(child);
        else el.children.splice(idx, 0, child);
        return child;
      },
      get firstChild() { return el.children[0] || null; },
      get textContent() {
        return el._text || el.children.map(c => c.textContent).join("");
      },
      set textContent(v) {
        el._text = v;
        if (v === "") el.children = [];
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      addEventListener(type, fn) {
        const list = listeners.get(el) || {};
        list[type] = list[type] || [];
        list[type].push(fn);
        listeners.set(el, list);
      },
      click() {
        const list = (listeners.get(el) || {}).click || [];
        list.forEach(fn => fn({ target: el }));
      },
      scrollIntoView() {
        el.scrollIntoViewCalled++;
      },
      querySelectorAll(selector) {
        const classNames = selector.split(",").map(s => s.trim()).filter(s => s.startsWith(".")).map(s => s.slice(1));
        const res = [];
        const walk = node => {
          for (const c of node.children) {
            if (classNames.some(cn => c.classList.contains(cn))) res.push(c);
            walk(c);
          }
        };
        walk(el);
        return res;
      },
    };
    return el;
  };

  const content = makeEl("content");
  const write = makeEl("div", { id: "write" });
  const h1 = makeEl("h1", { cid: "h1", mdtype: "heading" }, "总览");
  const h2 = makeEl("h2", { cid: "h2", mdtype: "heading" }, "VGGT");
  const p = makeEl("p", { cid: "p1" }, "正文");
  const h2b = makeEl("h2", { cid: "h2b", mdtype: "heading" }, "DA3");
  [h1, h2, p, h2b].forEach(n => write.appendChild(n));
  content.appendChild(write);

  const doc = {
    activeElement: null,
    createElement: tag => makeEl(tag),
    querySelector: sel => {
      if (sel === "#write") return write;
      if (sel === "content") return content;
      if (sel === "#outline-zoom-bar") return content.children.find(c => c.id === "outline-zoom-bar") || null;
      return null;
    },
  };

  return { doc, content, write, h1, h2, p, h2b };
}

test("plugin lifecycle: zoomIn -> zoomOut -> reset and context menu registration", () => {
  const dom = createFakeDom();
  const prevDoc = global.document;
  const prevWin = global.window;
  const winListeners = {};
  global.document = dom.doc;
  global.window = {
    addEventListener: (type, fn) => {
      winListeners[type] = winListeners[type] || [];
      winListeners[type].push(fn);
    },
    getComputedStyle: () => ({ display: "none", visibility: "hidden" }),
    getSelection: () => ({ anchorNode: dom.p }),
  };

  try {
    const events = {};
    const menus = [];
    const notifications = [];
    const instance = new OutlineZoomPlugin();
    instance.fixedName = "outline_zoom";
    instance.pluginName = "大纲聚焦";
    instance.config = { HOTKEY_ZOOM_IN: "ctrl+alt+z", HOTKEY_ZOOM_OUT: "ctrl+alt+ArrowUp", HOTKEY_RESET: "ctrl+alt+shift+z" };
    instance.utils = {
      entities: { eWrite: dom.write, eContent: dom.content },
      getAnchorNode: () => [dom.p],
      getFilePath: () => "/notes/12.26/Notes.md",
      getBasePlugin: name => (name === "right_click_menu" ? { config: { MENUS: menus } } : null),
      notification: { show: (msg, type) => notifications.push({ msg, type }) },
      eventHub: {
        eventType: {
          allPluginsHadInjected: "allPluginsHadInjected",
          beforeFileOpen: "beforeFileOpen",
          otherFileOpened: "otherFileOpened",
          fileContentLoaded: "fileContentLoaded",
          beforeToggleSourceMode: "beforeToggleSourceMode",
          outlineUpdated: "outlineUpdated",
        },
        addEventListener: (type, fn) => {
          events[type] = events[type] || [];
          events[type].push(fn);
        },
      },
    };

    instance.init();
    instance.process();

    // Context menu registers dynamically after allPluginsHadInjected
    events.allPluginsHadInjected.forEach(fn => fn());
    assert.equal(menus.length, 1);
    assert.equal(menus[0].NAME, "大纲聚焦");
    assert.equal(menus[0].LIST.includes("outline_zoom.zoom_in"), true);

    // Zoom into paragraph -> focuses owning H2 (VGGT)
    assert.equal(instance.call("toggle_or_zoom_in", { preferCursor: true }), true);
    assert.equal(instance.isZoomed(), true);
    assert.equal(dom.h1.classList.contains(CLASSES.CLASS_HIDDEN), true);
    assert.equal(dom.h2.classList.contains(CLASSES.CLASS_HIDDEN), false);
    assert.equal(dom.h2b.classList.contains(CLASSES.CLASS_HIDDEN), true);
    assert.equal(instance.barEl.classList.contains("oz-visible"), true);
    assert.deepEqual(instance.currentChain.map(c => c.label), ["Notes.md", "总览", "VGGT"]);

    // Escape steps out one level from H2 -> H1
    let prevented = false;
    winListeners.keydown.forEach(fn => fn({
      key: "Escape",
      isComposing: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => {},
    }));
    assert.equal(prevented, true);
    assert.equal(instance.isZoomed(), true);
    assert.deepEqual(instance.currentChain.map(c => c.label), ["Notes.md", "总览"]);
    assert.equal(dom.h1.classList.contains(CLASSES.CLASS_HIDDEN), false);

    // Switching files resets zoom silently
    events.beforeFileOpen.forEach(fn => fn());
    assert.equal(instance.isZoomed(), false);
    assert.equal(dom.write.classList.contains(CLASSES.CLASS_ACTIVE), false);
    assert.equal(instance.barEl.classList.contains("oz-visible"), false);
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test("isBlockingEscapeOverlay respects inputs and open overlays", () => {
  assert.equal(isBlockingEscapeOverlay({ activeElement: { tagName: "INPUT" }, querySelector: () => null }), true);
  assert.equal(isBlockingEscapeOverlay({ activeElement: { tagName: "DIV" }, querySelector: s => (s === ".modal.in" ? {} : null) }), true);
  assert.equal(isBlockingEscapeOverlay({ activeElement: { tagName: "DIV" }, querySelector: () => null }), false);
});
