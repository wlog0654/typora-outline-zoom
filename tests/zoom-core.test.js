"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CLASSES,
  getHeadingLevel,
  findHeadingRange,
  getHeadingAncestors,
  resolveZoomTarget,
  buildBreadcrumbChain,
  applyZoomClasses,
  clearZoomClasses,
  extractNodeLabel,
} = require("../outline_zoom");

class MockClassList {
  constructor() {
    this._set = new Set();
  }
  add(...names) { names.forEach(n => this._set.add(n)); }
  remove(...names) { names.forEach(n => this._set.delete(n)); }
  contains(name) { return this._set.has(name); }
}

class MockElement {
  constructor(tagName, attrs = {}, text = "") {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attrs = { ...attrs };
    this._text = text;
    this.children = [];
    this.parentElement = null;
    this.classList = new MockClassList();
    this.isConnected = true;
  }
  getAttribute(name) {
    return this.attrs[name] ?? null;
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  get textContent() {
    if (this._text) return this._text;
    return this.children.map(c => c.textContent).join("");
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  querySelectorAll(selector) {
    const classNames = selector
      .split(",")
      .map(s => s.trim())
      .filter(s => s.startsWith("."))
      .map(s => s.slice(1));
    const matches = [];
    const walk = node => {
      for (const child of node.children) {
        if (classNames.some(cls => child.classList.contains(cls))) {
          matches.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return matches;
  }
}

function buildSampleDoc() {
  const write = new MockElement("div", { id: "write" });
  const intro = new MockElement("p", { cid: "p0" }, "导言");
  const h1 = new MockElement("h1", { cid: "h1", mdtype: "heading" }, "学习足迹");
  const h2a = new MockElement("h2", { cid: "h2a", mdtype: "heading" }, "Transformer");
  const pA = new MockElement("p", { cid: "pA" }, "注意力机制");
  const h2b = new MockElement("h2", { cid: "h2b", mdtype: "heading" }, "VGGT");
  const h3 = new MockElement("h3", { cid: "h3", mdtype: "heading" }, "几何先验");
  const pB = new MockElement("p", { cid: "pB" }, "相机解耦是表象");

  const ulRoot = new MockElement("ul", { cid: "ul1", mdtype: "list" });
  const liOuter1 = new MockElement("li", { cid: "li1" });
  const pLiOuter1 = new MockElement("p", {}, "先验权衡");
  const ulNested = new MockElement("ul", { cid: "ul2", mdtype: "list" });
  const liInner1 = new MockElement("li", { cid: "li1_1" });
  const pLiInner1 = new MockElement("p", {}, "相机解耦");
  const liInner2 = new MockElement("li", { cid: "li1_2" });
  const pLiInner2 = new MockElement("p", {}, "米制尺度");
  const ulDeep = new MockElement("ul", { cid: "ul3", mdtype: "list" });
  const liDeep = new MockElement("li", { cid: "li1_2_1" });
  const pLiDeep = new MockElement("p", {}, "40m 归一化");
  liDeep.appendChild(pLiDeep);
  ulDeep.appendChild(liDeep);
  liInner2.appendChild(pLiInner2);
  liInner2.appendChild(ulDeep);
  liInner1.appendChild(pLiInner1);
  ulNested.appendChild(liInner1);
  ulNested.appendChild(liInner2);
  liOuter1.appendChild(pLiOuter1);
  liOuter1.appendChild(ulNested);

  const liOuter2 = new MockElement("li", { cid: "li2" });
  const pLiOuter2 = new MockElement("p", {}, "其他清单项");
  liOuter2.appendChild(pLiOuter2);

  ulRoot.appendChild(liOuter1);
  ulRoot.appendChild(liOuter2);

  const h2c = new MockElement("h2", { cid: "h2c", mdtype: "heading" }, "DA3");
  const pC = new MockElement("p", { cid: "pC" }, "25.11 基模");

  [intro, h1, h2a, pA, h2b, h3, pB, ulRoot, h2c, pC].forEach(el => write.appendChild(el));

  return {
    write, intro, h1, h2a, pA, h2b, h3, pB,
    ulRoot, liOuter1, pLiOuter1, ulNested, liInner1, pLiInner1,
    liInner2, pLiInner2, ulDeep, liDeep, pLiDeep, liOuter2, pLiOuter2,
    h2c, pC,
  };
}

test("heading level, range, and ancestor chain calculations", () => {
  const doc = buildSampleDoc();
  assert.equal(getHeadingLevel(doc.h1), 1);
  assert.equal(getHeadingLevel(doc.h3), 3);
  assert.equal(getHeadingLevel(doc.pB), 0);

  const rangeVggt = findHeadingRange(doc.write.children, doc.h2b);
  assert.deepEqual(rangeVggt, { startIndex: 4, endIndex: 8 });

  const rangePrior = findHeadingRange(doc.write.children, doc.h3);
  assert.deepEqual(rangePrior, { startIndex: 5, endIndex: 8 });

  const ancestors = getHeadingAncestors(doc.write.children, doc.h3);
  assert.deepEqual(ancestors, [doc.h1, doc.h2b, doc.h3]);
});

test("resolveZoomTarget auto mode chooses headings vs nested lists accurately", () => {
  const doc = buildSampleDoc();

  // Direct heading
  assert.deepEqual(resolveZoomTarget(doc.h2b, doc.write, { mode: "auto" }), {
    type: "heading",
    element: doc.h2b,
  });

  // Paragraph under heading -> owning heading
  assert.deepEqual(resolveZoomTarget(doc.pB, doc.write, { mode: "auto" }), {
    type: "heading",
    element: doc.h3,
  });

  // Paragraph before first heading -> null
  assert.equal(resolveZoomTarget(doc.intro, doc.write, { mode: "auto" }), null);

  // Nested list item (depth >= 2) -> list target
  assert.deepEqual(resolveZoomTarget(doc.pLiInner2, doc.write, { mode: "auto" }), {
    type: "list",
    element: doc.liInner2,
  });

  // Top-level list item with child sublist -> list target
  assert.deepEqual(resolveZoomTarget(doc.pLiOuter1, doc.write, { mode: "auto" }), {
    type: "list",
    element: doc.liOuter1,
  });

  // Top-level leaf list item under heading -> owning heading
  assert.deepEqual(resolveZoomTarget(doc.pLiOuter2, doc.write, { mode: "auto" }), {
    type: "heading",
    element: doc.h3,
  });

  // Heading-only mode ignores list nesting
  assert.deepEqual(resolveZoomTarget(doc.pLiInner2, doc.write, { mode: "heading" }), {
    type: "heading",
    element: doc.h3,
  });
});

test("heading zoom hides only excluded siblings and clears cleanly", () => {
  const doc = buildSampleDoc();
  const ok = applyZoomClasses({ type: "heading", element: doc.h2b }, doc.write);
  assert.equal(ok, true);
  assert.equal(doc.write.classList.contains(CLASSES.CLASS_ACTIVE), true);
  assert.equal(doc.write.classList.contains(CLASSES.CLASS_LIST_MODE), false);

  // Hidden outside range
  for (const el of [doc.intro, doc.h1, doc.h2a, doc.pA, doc.h2c, doc.pC]) {
    assert.equal(el.classList.contains(CLASSES.CLASS_HIDDEN), true);
  }
  // Visible inside range
  for (const el of [doc.h2b, doc.h3, doc.pB, doc.ulRoot]) {
    assert.equal(el.classList.contains(CLASSES.CLASS_HIDDEN), false);
  }
  assert.equal(doc.h2b.classList.contains(CLASSES.CLASS_ZOOM_ROOT), true);

  // New paragraph inserted inside zoomed section is visible immediately (not .oz-hidden)
  const newPara = new MockElement("p", { cid: "pNew" }, "新增想法");
  doc.write.children.splice(7, 0, newPara);
  newPara.parentElement = doc.write;
  assert.equal(newPara.classList.contains(CLASSES.CLASS_HIDDEN), false);

  clearZoomClasses(doc.write);
  assert.equal(doc.write.classList.contains(CLASSES.CLASS_ACTIVE), false);
  assert.equal(doc.intro.classList.contains(CLASSES.CLASS_HIDDEN), false);
  assert.equal(doc.h2b.classList.contains(CLASSES.CLASS_ZOOM_ROOT), false);
});

test("list zoom flattens ancestors, hides siblings, and builds full hybrid breadcrumb", () => {
  const doc = buildSampleDoc();
  const target = { type: "list", element: doc.liInner2 };
  const ok = applyZoomClasses(target, doc.write);
  assert.equal(ok, true);
  assert.equal(doc.write.classList.contains(CLASSES.CLASS_ACTIVE), true);
  assert.equal(doc.write.classList.contains(CLASSES.CLASS_LIST_MODE), true);

  // Unrelated top-level blocks hidden
  assert.equal(doc.h2b.classList.contains(CLASSES.CLASS_HIDDEN), true);
  assert.equal(doc.h2c.classList.contains(CLASSES.CLASS_HIDDEN), true);
  assert.equal(doc.ulRoot.classList.contains(CLASSES.CLASS_HIDDEN), false);

  // Ancestors marked for flattening, non-branch content hidden
  assert.equal(doc.ulRoot.classList.contains(CLASSES.CLASS_LIST_ANCESTOR), true);
  assert.equal(doc.liOuter1.classList.contains(CLASSES.CLASS_LIST_ANCESTOR), true);
  assert.equal(doc.ulNested.classList.contains(CLASSES.CLASS_LIST_ANCESTOR), true);
  assert.equal(doc.pLiOuter1.classList.contains(CLASSES.CLASS_HIDDEN), true);
  assert.equal(doc.liOuter2.classList.contains(CLASSES.CLASS_HIDDEN), true);
  assert.equal(doc.liInner1.classList.contains(CLASSES.CLASS_HIDDEN), true);

  // Target and descendants untouched & visible
  assert.equal(doc.liInner2.classList.contains(CLASSES.CLASS_ZOOM_ROOT), true);
  assert.equal(doc.pLiInner2.classList.contains(CLASSES.CLASS_HIDDEN), false);
  assert.equal(doc.liDeep.classList.contains(CLASSES.CLASS_HIDDEN), false);

  const chain = buildBreadcrumbChain(target, doc.write, { docTitle: "Notes.md" });
  assert.deepEqual(
    chain.map(c => `${c.type}:${c.label}`),
    [
      "root:Notes.md",
      "heading:学习足迹",
      "heading:VGGT",
      "heading:几何先验",
      "list:先验权衡",
      "list:米制尺度",
    ]
  );

  // Label extraction ignores child sublist text
  assert.equal(extractNodeLabel(doc.liOuter1, "list"), "先验权衡");
});
