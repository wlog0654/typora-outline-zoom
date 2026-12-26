/* MIT License — Copyright (c) 2026 wlog0654 */
"use strict";

const HEADING_TAGS = ["H1", "H2", "H3", "H4", "H5", "H6"];
const LIST_TAGS = new Set(["UL", "OL"]);

const CLASS_ACTIVE = "oz-zoom-active";
const CLASS_LIST_MODE = "oz-zoom-list-mode";
const CLASS_HIDDEN = "oz-hidden";
const CLASS_LIST_ANCESTOR = "oz-list-ancestor";
const CLASS_ZOOM_ROOT = "oz-zoom-root";

const DEFAULT_CONFIG = {
  NAME: "大纲聚焦",
  ENABLE: true,
  MODE: "auto", // "auto" | "heading" | "list"
  HOTKEY_ZOOM_IN: "ctrl+alt+z",
  HOTKEY_ZOOM_OUT: "ctrl+alt+ArrowUp",
  HOTKEY_RESET: "ctrl+alt+shift+z",
  ESC_TO_ZOOM_OUT: true,
  TOGGLE_ON_SAME_TARGET: true,
  OUTLINE_CLICK_BEHAVIOR: "focus", // "focus" | "exit" | "ignore"
  SHOW_BREADCRUMB: true,
  SHOW_NOTIFICATION: true,
  BREADCRUMB_MAX_LENGTH: 36,
};

function getElement(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement || null;
}

function getHeadingLevel(el) {
  if (!el || el.nodeType !== 1) return 0;
  const tag = (el.tagName || "").toUpperCase();
  const idx = HEADING_TAGS.indexOf(tag);
  if (idx === -1) return 0;
  const mdtype = typeof el.getAttribute === "function" ? el.getAttribute("mdtype") : null;
  if (mdtype && mdtype !== "heading") return 0;
  return idx + 1;
}

function isListItem(el) {
  if (!el || el.nodeType !== 1) return false;
  return (el.tagName || "").toUpperCase() === "LI";
}

function isListContainer(el) {
  if (!el || el.nodeType !== 1) return false;
  return LIST_TAGS.has((el.tagName || "").toUpperCase());
}

function getDirectChildren(el) {
  if (!el || !el.children) return [];
  return Array.from(el.children);
}

function getDirectBlock(anchorNode, writeEl) {
  let cur = getElement(anchorNode);
  while (cur && cur !== writeEl) {
    if (cur.parentElement === writeEl) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function closestListItem(anchorNode, writeEl) {
  let cur = getElement(anchorNode);
  while (cur && cur !== writeEl) {
    if (isListItem(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function hasNestedList(li) {
  if (!li) return false;
  return getDirectChildren(li).some(isListContainer);
}

function getListAncestors(targetLi, writeEl) {
  const list = [];
  let cur = targetLi;
  while (cur && cur !== writeEl) {
    if (isListItem(cur)) list.push(cur);
    cur = cur.parentElement;
  }
  return list.reverse();
}

function getOwningHeading(children, blockEl) {
  const idx = children.indexOf(blockEl);
  if (idx === -1) return null;
  for (let i = idx; i >= 0; i--) {
    if (getHeadingLevel(children[i]) > 0) return children[i];
  }
  return null;
}

function findHeadingRange(children, targetHeading) {
  const startIndex = children.indexOf(targetHeading);
  if (startIndex === -1) return null;
  const targetLevel = getHeadingLevel(targetHeading);
  if (!targetLevel) return null;
  let endIndex = children.length;
  for (let i = startIndex + 1; i < children.length; i++) {
    const level = getHeadingLevel(children[i]);
    if (level > 0 && level <= targetLevel) {
      endIndex = i;
      break;
    }
  }
  return { startIndex, endIndex };
}

function getHeadingAncestors(children, targetHeading) {
  const startIndex = children.indexOf(targetHeading);
  if (startIndex === -1) return [];
  const targetLevel = getHeadingLevel(targetHeading);
  if (!targetLevel) return [];
  const chain = [targetHeading];
  let minLevel = targetLevel;
  for (let i = startIndex - 1; i >= 0 && minLevel > 1; i--) {
    const level = getHeadingLevel(children[i]);
    if (level > 0 && level < minLevel) {
      chain.push(children[i]);
      minLevel = level;
    }
  }
  return chain.reverse();
}

function truncateText(text, maxLen = 36) {
  const clean = String(text || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (maxLen > 1 && clean.length > maxLen) {
    return clean.slice(0, maxLen - 1) + "…";
  }
  return clean;
}

function extractNodeLabel(el, type, maxLen = 36) {
  if (!el) return "";
  if (type === "heading") {
    const label = truncateText(el.textContent, maxLen);
    return label || (el.tagName || "H").toUpperCase();
  }
  if (type === "list") {
    // Collect direct non-sublist children so parent breadcrumbs stay concise.
    const parts = [];
    for (const child of getDirectChildren(el)) {
      if (isListContainer(child)) continue;
      parts.push(child.textContent || "");
    }
    const label = truncateText(parts.join(" ") || el.textContent, maxLen);
    return label || "列表项";
  }
  return truncateText(el.textContent, maxLen);
}

function resolveZoomTarget(anchorNode, writeEl, options = {}) {
  const mode = options.mode || "auto";
  if (!anchorNode || !writeEl) return null;
  const directBlock = getDirectBlock(anchorNode, writeEl);
  if (!directBlock) return null;
  const children = getDirectChildren(writeEl);

  if (mode === "heading") {
    const heading = getOwningHeading(children, directBlock);
    return heading ? { type: "heading", element: heading } : null;
  }

  const li = closestListItem(anchorNode, writeEl);
  if (mode === "list") {
    return li ? { type: "list", element: li } : null;
  }

  // Auto mode: prioritize direct heading, then nested/parent list items, then owning heading.
  if (getHeadingLevel(directBlock) > 0) {
    return { type: "heading", element: directBlock };
  }
  if (li) {
    const depth = getListAncestors(li, writeEl).length;
    if (hasNestedList(li) || depth >= 2) {
      return { type: "list", element: li };
    }
  }
  const heading = getOwningHeading(children, directBlock);
  if (heading) {
    return { type: "heading", element: heading };
  }
  if (li) {
    return { type: "list", element: li };
  }
  return null;
}

function buildBreadcrumbChain(target, writeEl, options = {}) {
  const docTitle = truncateText(options.docTitle || "全部文档", options.maxLen || 36) || "全部文档";
  const maxLen = options.maxLen || 36;
  const chain = [{ type: "root", label: docTitle, element: null, badge: "" }];
  if (!target || !target.element || !writeEl) return chain;

  const children = getDirectChildren(writeEl);
  if (target.type === "heading") {
    const ancestors = getHeadingAncestors(children, target.element);
    for (const h of ancestors) {
      const level = getHeadingLevel(h);
      chain.push({
        type: "heading",
        level,
        badge: `H${level}`,
        label: extractNodeLabel(h, "heading", maxLen),
        element: h,
      });
    }
    return chain;
  }

  if (target.type === "list") {
    const rootBlock = getDirectBlock(target.element, writeEl);
    const owningHeading = rootBlock ? getOwningHeading(children, rootBlock) : null;
    if (owningHeading) {
      const headingAncestors = getHeadingAncestors(children, owningHeading);
      for (const h of headingAncestors) {
        const level = getHeadingLevel(h);
        chain.push({
          type: "heading",
          level,
          badge: `H${level}`,
          label: extractNodeLabel(h, "heading", maxLen),
          element: h,
        });
      }
    }
    const listAncestors = getListAncestors(target.element, writeEl);
    listAncestors.forEach((li, index) => {
      chain.push({
        type: "list",
        depth: index + 1,
        badge: "列表",
        label: extractNodeLabel(li, "list", maxLen),
        element: li,
      });
    });
    return chain;
  }

  return chain;
}

function clearZoomClasses(writeEl) {
  if (!writeEl) return;
  writeEl.classList.remove(CLASS_ACTIVE, CLASS_LIST_MODE);
  if (typeof writeEl.querySelectorAll === "function") {
    const marked = writeEl.querySelectorAll(
      `.${CLASS_HIDDEN}, .${CLASS_LIST_ANCESTOR}, .${CLASS_ZOOM_ROOT}`
    );
    for (const el of marked) {
      el.classList.remove(CLASS_HIDDEN, CLASS_LIST_ANCESTOR, CLASS_ZOOM_ROOT);
    }
  }
}

function applyZoomClasses(target, writeEl) {
  if (!target || !target.element || !writeEl) return false;
  clearZoomClasses(writeEl);

  const children = getDirectChildren(writeEl);
  if (target.type === "heading") {
    const range = findHeadingRange(children, target.element);
    if (!range) return false;
    for (let i = 0; i < children.length; i++) {
      if (i < range.startIndex || i >= range.endIndex) {
        children[i].classList.add(CLASS_HIDDEN);
      }
    }
    target.element.classList.add(CLASS_ZOOM_ROOT);
    writeEl.classList.add(CLASS_ACTIVE);
    return true;
  }

  if (target.type === "list") {
    let cur = target.element;
    let reachedWrite = false;
    while (cur && cur !== writeEl) {
      const parent = cur.parentElement;
      if (!parent) break;
      for (const sibling of getDirectChildren(parent)) {
        if (sibling !== cur) {
          sibling.classList.add(CLASS_HIDDEN);
        }
      }
      if (parent === writeEl) {
        reachedWrite = true;
        break;
      }
      parent.classList.add(CLASS_LIST_ANCESTOR);
      cur = parent;
    }
    if (!reachedWrite) {
      clearZoomClasses(writeEl);
      return false;
    }
    target.element.classList.add(CLASS_ZOOM_ROOT);
    writeEl.classList.add(CLASS_ACTIVE, CLASS_LIST_MODE);
    return true;
  }

  return false;
}

function isBlockingEscapeOverlay(doc) {
  if (!doc) return false;
  const active = doc.activeElement;
  if (active) {
    const tag = (active.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
  }
  const selectors = [
    ".modal.in",
    ".modal.show",
    "#md-searchpanel.searchpanel-search-mode",
    "#md-searchpanel.searchpanel-replace-mode",
    "#context-menu.show",
    ".plugin-menu-second.show",
    ".plugin-menu-third.show",
    ".ty-tooltip-show",
    "#megamenu-section.show",
  ];
  for (const sel of selectors) {
    if (typeof doc.querySelector === "function" && doc.querySelector(sel)) {
      return true;
    }
  }
  return false;
}

function onEvent(hub, type, fn) {
  if (!hub || !type) return;
  if (typeof hub.addEventListener === "function") hub.addEventListener(type, fn);
  else if (typeof hub.on === "function") hub.on(type, fn);
}

function getBasePluginCompat(utils, name) {
  if (!utils) return null;
  if (typeof utils.getBasePlugin === "function") return utils.getBasePlugin(name);
  if (typeof utils.getPlugin === "function") return utils.getPlugin(name);
  if (typeof utils.tryGetPlugin === "function") return utils.tryGetPlugin(name);
  return null;
}

function getDocTitle(filePath) {
  if (!filePath) return "全部文档";
  const normalized = String(filePath).replace(/\\/g, "/");
  const base = normalized.split("/").pop();
  return base || "全部文档";
}

// Fallback permits importing pure helpers in Node tests without Typora.
const PluginBase = typeof BasePlugin === "undefined" ? class {} : BasePlugin;

class OutlineZoomPlugin extends PluginBase {
  style = () => `
#outline-zoom-bar {
  position: sticky;
  top: var(--oz-top-offset, 0px);
  z-index: 897;
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  margin: 0 auto 8px auto;
  background: var(--side-bar-bg-color, var(--bg-color, rgba(250, 250, 250, 0.96)));
  color: var(--text-color, #333);
  border-bottom: 1px solid var(--border-color, rgba(128, 128, 128, 0.22));
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  backdrop-filter: blur(8px);
  font-size: 13px;
  line-height: 1.4;
  user-select: none;
}
#outline-zoom-bar.oz-visible {
  display: flex;
}
#outline-zoom-bar .oz-crumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
#outline-zoom-bar .oz-crumb {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 240px;
  padding: 2px 7px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--text-color, inherit);
  opacity: 0.78;
  cursor: pointer;
  font: inherit;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color 0.15s ease, opacity 0.15s ease;
}
#outline-zoom-bar .oz-crumb:hover {
  opacity: 1;
  background: var(--item-hover-bg-color, rgba(128, 128, 128, 0.14));
}
#outline-zoom-bar .oz-crumb.oz-current {
  opacity: 1;
  font-weight: 600;
  cursor: default;
  background: var(--active-file-bg-color, rgba(128, 128, 128, 0.12));
}
#outline-zoom-bar .oz-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 3px;
  opacity: 0.75;
  border: 1px solid currentColor;
  flex-shrink: 0;
}
#outline-zoom-bar .oz-sep {
  opacity: 0.45;
  padding: 0 1px;
}
#outline-zoom-bar .oz-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
#outline-zoom-bar .oz-btn {
  padding: 3px 9px;
  border-radius: 5px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.28));
  background: transparent;
  color: var(--text-color, inherit);
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
#outline-zoom-bar .oz-btn:hover {
  background: var(--item-hover-bg-color, rgba(128, 128, 128, 0.16));
}
#write.${CLASS_ACTIVE} .${CLASS_HIDDEN} {
  display: none !important;
}
#write.${CLASS_LIST_MODE} .${CLASS_LIST_ANCESTOR} {
  margin: 0 !important;
  padding: 0 !important;
  list-style: none !important;
}
#write.${CLASS_LIST_MODE} .${CLASS_LIST_ANCESTOR}::before,
#write.${CLASS_LIST_MODE} .${CLASS_LIST_ANCESTOR}::after {
  display: none !important;
}
#write.${CLASS_LIST_MODE} li.${CLASS_ZOOM_ROOT} {
  list-style: none !important;
  margin-left: 0 !important;
  padding-left: 0 !important;
}
@media print {
  #outline-zoom-bar {
    display: none !important;
  }
}
`;

  staticActions = [
    { act_value: "zoom_in", act_name: "聚焦当前分支 (Zoom In)" },
    { act_value: "zoom_out", act_name: "退回上一层 (Zoom Out)" },
    { act_value: "reset", act_name: "退出聚焦 (显示全文)" },
    { act_value: "zoom_heading", act_name: "聚焦所属标题章节" },
  ];

  hotkey = () => {
    const cfg = this._cfg();
    const list = [];
    if (cfg.HOTKEY_ZOOM_IN) {
      list.push({ hotkey: cfg.HOTKEY_ZOOM_IN, callback: () => this.call("toggle_or_zoom_in", { preferCursor: true }) });
    }
    if (cfg.HOTKEY_ZOOM_OUT) {
      list.push({ hotkey: cfg.HOTKEY_ZOOM_OUT, callback: () => this.call("zoom_out") });
    }
    if (cfg.HOTKEY_RESET) {
      list.push({ hotkey: cfg.HOTKEY_RESET, callback: () => this.call("reset") });
    }
    return list;
  };

  init = () => {
    this.currentTarget = null;
    this.currentChain = [];
    this.lastContextTarget = null;
    this.lastContextTime = 0;
    this.barEl = null;
    this.observer = null;
    this._refreshTimer = null;
  };

  process = () => {
    this._mountBar();
    this._registerContextMenu();
    this._bindLifecycleEvents();
    this._bindKeyboardAndPointerEvents();
    this._bindMutationObserver();
  };

  _cfg = () => ({ ...DEFAULT_CONFIG, ...(this.config || {}) });

  _writeEl = () => (this.utils && this.utils.entities && this.utils.entities.eWrite) || document.querySelector("#write");

  _contentEl = () => (this.utils && this.utils.entities && this.utils.entities.eContent) || document.querySelector("content");

  _notify = (msg, type = "info") => {
    if (!this._cfg().SHOW_NOTIFICATION) return;
    if (this.utils && this.utils.notification && typeof this.utils.notification.show === "function") {
      this.utils.notification.show(msg, type);
    }
  };

  _mountBar = () => {
    const content = this._contentEl();
    if (!content) return;
    let bar = document.querySelector("#outline-zoom-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "outline-zoom-bar";
      bar.setAttribute("role", "navigation");
      bar.setAttribute("aria-label", "Outline Zoom Breadcrumb");
      content.insertBefore(bar, content.firstChild);
    }
    this.barEl = bar;
  };

  _syncTopOffset = () => {
    if (!this.barEl) return;
    const content = this._contentEl();
    const tabBar = document.querySelector("#plugin-window-tab");
    let offset = 0;
    if (content && tabBar) {
      const style = window.getComputedStyle(tabBar);
      if (style.display !== "none" && style.visibility !== "hidden") {
        const tabRect = tabBar.getBoundingClientRect();
        const contentRect = content.getBoundingClientRect();
        if (tabRect.height > 0 && tabRect.bottom > contentRect.top) {
          offset = Math.ceil(tabRect.bottom - contentRect.top);
        }
      }
    }
    this.barEl.style.setProperty("--oz-top-offset", `${offset}px`);
  };

  _registerContextMenu = () => {
    const hub = this.utils && this.utils.eventHub;
    if (!hub) return;
    onEvent(hub, hub.eventType.allPluginsHadInjected, () => {
      const menu = getBasePluginCompat(this.utils, "right_click_menu");
      if (!menu || !menu.config || !Array.isArray(menu.config.MENUS)) return;
      const alreadyExists = menu.config.MENUS.some(group =>
        (group.LIST || []).some(item => typeof item === "string" && item.split(".")[0] === this.fixedName)
      );
      if (alreadyExists) return;
      menu.config.MENUS.push({
        NAME: this.pluginName || this._cfg().NAME,
        LIST: this.staticActions.map(action => `${this.fixedName}.${action.act_value}`),
      });
    });
  };

  _bindLifecycleEvents = () => {
    const hub = this.utils && this.utils.eventHub;
    if (!hub || !hub.eventType) return;
    const resetSafe = () => this.reset({ silent: true });
    for (const key of ["beforeFileOpen", "otherFileOpened", "fileContentLoaded", "beforeToggleSourceMode"]) {
      if (hub.eventType[key]) {
        onEvent(hub, hub.eventType[key], resetSafe);
      }
    }
    if (hub.eventType.outlineUpdated) {
      onEvent(hub, hub.eventType.outlineUpdated, () => {
        if (this.isZoomed()) this._scheduleRefresh();
      });
    }
  };

  _bindKeyboardAndPointerEvents = () => {
    const write = this._writeEl();
    if (write) {
      write.addEventListener("contextmenu", ev => {
        this.lastContextTarget = ev.target;
        this.lastContextTime = Date.now();
      }, true);
    }

    window.addEventListener("keydown", ev => {
      if (ev.key !== "Escape") return;
      if (!this._cfg().ESC_TO_ZOOM_OUT) return;
      if (!this.isZoomed()) return;
      if (ev.isComposing || isBlockingEscapeOverlay(document)) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.zoomOut();
    }, false);

    // Clicking a hidden heading in Typora's native Outline sidebar follows or exits zoom.
    const sidebar = document.querySelector(".sidebar-menu");
    if (sidebar) {
      sidebar.addEventListener("click", ev => {
        if (!this.isZoomed()) return;
        const behavior = this._cfg().OUTLINE_CLICK_BEHAVIOR;
        if (behavior === "ignore") return;
        const item = ev.target.closest(".outline-item");
        if (!item) return;
        const label = item.querySelector(".outline-label");
        const cid = label && label.dataset ? label.dataset.ref : "";
        if (!cid) return;
        const writeEl = this._writeEl();
        const heading = writeEl ? writeEl.querySelector(`[cid="${cid}"]`) : null;
        if (!heading) return;
        if (!heading.classList.contains(CLASS_HIDDEN)) return;
        if (behavior === "exit") {
          this.reset({ silent: true });
        } else {
          this.zoomTo({ type: "heading", element: heading }, { scroll: true });
        }
      }, true);
    }
  };

  _bindMutationObserver = () => {
    const write = this._writeEl();
    if (!write || typeof MutationObserver === "undefined") return;
    this.observer = new MutationObserver(() => {
      if (!this.isZoomed()) return;
      this._scheduleRefresh();
    });
    this.observer.observe(write, { childList: true, subtree: true, characterData: true });
  };

  _scheduleRefresh = () => {
    if (this._refreshTimer) clearTimeout(this._refreshTimer);
    this._refreshTimer = setTimeout(() => {
      this._refreshTimer = null;
      this._syncAfterMutation();
    }, 120);
  };

  _syncAfterMutation = () => {
    if (!this.currentTarget) return;
    const write = this._writeEl();
    const el = this.currentTarget.element;
    if (!write || !el || !el.isConnected || !write.contains(el)) {
      // Target node was deleted: step out to nearest surviving ancestor or exit zoom cleanly.
      const surviving = this.currentChain
        .slice(1, -1)
        .reverse()
        .find(item => item.element && item.element.isConnected && write && write.contains(item.element));
      if (surviving) {
        this.zoomTo({ type: surviving.type, element: surviving.element }, { scroll: false });
      } else {
        this.reset({ silent: true });
      }
      return;
    }
    this._renderBreadcrumb();
  };

  _resolveAnchor = (explicitAnchor, preferCursor = false) => {
    if (explicitAnchor) return explicitAnchor;
    if (!preferCursor && this.lastContextTarget && Date.now() - this.lastContextTime < 10000) {
      const write = this._writeEl();
      if (write && write.contains(this.lastContextTarget)) {
        return this.lastContextTarget;
      }
    }
    if (this.utils && typeof this.utils.getAnchorNode === "function") {
      try {
        const $anchor = this.utils.getAnchorNode();
        if ($anchor && $anchor[0]) return $anchor[0];
      } catch (_) {
        // Fallback to selection below.
      }
    }
    const sel = typeof window !== "undefined" && window.getSelection ? window.getSelection() : null;
    if (sel && sel.anchorNode) return sel.anchorNode;
    return this.lastContextTarget;
  };

  _ensureNotCollapsed = (target) => {
    if (!target || !target.element || !this.utils) return;
    if (target.type === "heading" && target.element.classList.contains("plugin-collapsed-paragraph")) {
      this.utils.callPluginFunction("collapse_paragraph", "trigger", target.element, true);
    }
    if (typeof this.utils.showHiddenElementByPlugin === "function") {
      this.utils.showHiddenElementByPlugin(target.element);
    }
  };

  isZoomed = () => Boolean(this.currentTarget);

  zoomTo = (target, options = {}) => {
    const write = this._writeEl();
    if (!target || !target.element || !write) return false;
    this._ensureNotCollapsed(target);
    const ok = applyZoomClasses(target, write);
    if (!ok) return false;
    this.currentTarget = target;
    this._renderBreadcrumb();
    if (options.scroll !== false) {
      const content = this._contentEl();
      if (content) content.scrollTop = 0;
    }
    return true;
  };

  zoomIn = (options = {}) => {
    const write = this._writeEl();
    if (!write) return false;
    const anchor = this._resolveAnchor(options.anchor, Boolean(options.preferCursor));
    const mode = options.mode || this._cfg().MODE;
    const target = resolveZoomTarget(anchor, write, { mode });
    if (!target) {
      this._notify("当前位置不在标题章节或列表中，无法聚焦。", "info");
      return false;
    }
    if (this.currentTarget && this.currentTarget.element === target.element) {
      if (options.toggleOnSame) {
        this.reset();
        return true;
      }
      this._notify("已经聚焦在当前分支。", "info");
      return false;
    }
    return this.zoomTo(target, { scroll: true });
  };

  zoomOut = () => {
    if (!this.isZoomed()) return false;
    const chain = this.currentChain;
    if (!chain || chain.length <= 2) {
      return this.reset();
    }
    const parent = chain[chain.length - 2];
    if (!parent || parent.type === "root" || !parent.element) {
      return this.reset();
    }
    return this.zoomTo({ type: parent.type, element: parent.element }, { scroll: true });
  };

  reset = (options = {}) => {
    const wasZoomed = this.isZoomed();
    const targetToRestore = this.currentTarget && this.currentTarget.element;
    const write = this._writeEl();
    clearZoomClasses(write);
    this.currentTarget = null;
    this.currentChain = [];
    if (this.barEl) {
      this.barEl.classList.remove("oz-visible");
      this.barEl.textContent = "";
    }
    if (wasZoomed && !options.silent && targetToRestore && targetToRestore.isConnected) {
      if (typeof targetToRestore.scrollIntoView === "function") {
        targetToRestore.scrollIntoView({ block: "center" });
      }
    }
    return wasZoomed;
  };

  _renderBreadcrumb = () => {
    const write = this._writeEl();
    const cfg = this._cfg();
    const filePath = this.utils && typeof this.utils.getFilePath === "function" ? this.utils.getFilePath() : "";
    this.currentChain = buildBreadcrumbChain(this.currentTarget, write, {
      docTitle: getDocTitle(filePath),
      maxLen: cfg.BREADCRUMB_MAX_LENGTH,
    });
    if (!this.barEl) this._mountBar();
    if (!this.barEl) return;
    if (!cfg.SHOW_BREADCRUMB || !this.currentTarget) {
      this.barEl.classList.remove("oz-visible");
      return;
    }

    this._syncTopOffset();
    this.barEl.textContent = "";

    const crumbsWrap = document.createElement("div");
    crumbsWrap.className = "oz-crumbs";

    this.currentChain.forEach((item, index) => {
      if (index > 0) {
        const sep = document.createElement("span");
        sep.className = "oz-sep";
        sep.textContent = "›";
        crumbsWrap.appendChild(sep);
      }
      const isCurrent = index === this.currentChain.length - 1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isCurrent ? "oz-crumb oz-current" : "oz-crumb";
      btn.title = item.label;
      if (item.badge) {
        const badge = document.createElement("span");
        badge.className = "oz-badge";
        badge.textContent = item.badge;
        btn.appendChild(badge);
      }
      const text = document.createElement("span");
      text.textContent = item.label;
      btn.appendChild(text);
      if (!isCurrent) {
        btn.addEventListener("click", () => {
          if (item.type === "root") {
            this.reset();
          } else {
            this.zoomTo({ type: item.type, element: item.element }, { scroll: true });
          }
        });
      }
      crumbsWrap.appendChild(btn);
    });

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "oz-actions";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "oz-btn";
    upBtn.textContent = "↑ 上一级";
    upBtn.title = cfg.ESC_TO_ZOOM_OUT ? "退回上一层 (Esc)" : "退回上一层";
    upBtn.addEventListener("click", () => this.zoomOut());

    const exitBtn = document.createElement("button");
    exitBtn.type = "button";
    exitBtn.className = "oz-btn";
    exitBtn.textContent = "✕ 退出";
    exitBtn.title = "退出聚焦，显示全文";
    exitBtn.addEventListener("click", () => this.reset());

    actionsWrap.appendChild(upBtn);
    actionsWrap.appendChild(exitBtn);

    this.barEl.appendChild(crumbsWrap);
    this.barEl.appendChild(actionsWrap);
    this.barEl.classList.add("oz-visible");
  };

  call = (action = "zoom_in", meta = {}) => {
    const cfg = this._cfg();
    const preferCursor = Boolean(meta && meta.preferCursor);
    switch (action) {
      case "toggle_or_zoom_in":
        return this.zoomIn({ toggleOnSame: cfg.TOGGLE_ON_SAME_TARGET, preferCursor });
      case "zoom_in":
        return this.zoomIn({ toggleOnSame: false, preferCursor });
      case "zoom_heading":
        return this.zoomIn({ mode: "heading", toggleOnSame: false, preferCursor });
      case "zoom_out":
        return this.zoomOut();
      case "reset":
        return this.reset();
      default:
        return this.zoomIn({ toggleOnSame: cfg.TOGGLE_ON_SAME_TARGET, preferCursor });
    }
  };
}

module.exports = {
  plugin: OutlineZoomPlugin,
  DEFAULT_CONFIG,
  CLASSES: {
    CLASS_ACTIVE,
    CLASS_LIST_MODE,
    CLASS_HIDDEN,
    CLASS_LIST_ANCESTOR,
    CLASS_ZOOM_ROOT,
  },
  getHeadingLevel,
  findHeadingRange,
  getHeadingAncestors,
  getListAncestors,
  getOwningHeading,
  resolveZoomTarget,
  buildBreadcrumbChain,
  applyZoomClasses,
  clearZoomClasses,
  isBlockingEscapeOverlay,
  extractNodeLabel,
};
