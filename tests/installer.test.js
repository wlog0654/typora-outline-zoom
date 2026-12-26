"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { install } = require("../scripts/install");
const { uninstall, stripOutlineZoomSection } = require("../scripts/uninstall");

function createFakePluginDir(initialSettings = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "typora-outline-zoom-test-"));
  fs.mkdirSync(path.join(dir, "global", "core"), { recursive: true });
  fs.mkdirSync(path.join(dir, "global", "settings"), { recursive: true });
  fs.writeFileSync(path.join(dir, "global", "core", "plugin.js"), "module.exports = {};\n", "utf8");
  if (initialSettings !== null) {
    fs.writeFileSync(path.join(dir, "global", "settings", "settings.user.toml"), initialSettings, "utf8");
  }
  return dir;
}

test("install copies plugin, appends settings safely without trailing newline, and is idempotent", () => {
  const dir = createFakePluginDir('[right_click_menu]\nDO_NOT_HIDE = true');
  try {
    const first = install(dir);
    assert.equal(first.configurationAdded, true);
    assert.equal(fs.existsSync(path.join(dir, "outline_zoom.js")), true);
    assert.equal(fs.existsSync(path.join(first.backupDir, "settings.user.toml")), true);

    const toml = fs.readFileSync(path.join(dir, "global", "settings", "settings.user.toml"), "utf8");
    assert.match(toml, /DO_NOT_HIDE = true\n\n\[outline_zoom\]/);
    assert.match(toml, /HOTKEY_ZOOM_IN = "ctrl\+alt\+z"/);

    // Second install preserves existing config
    const second = install(dir);
    assert.equal(second.configurationAdded, false);
    const tomlAfter = fs.readFileSync(path.join(dir, "global", "settings", "settings.user.toml"), "utf8");
    assert.equal(tomlAfter, toml);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("uninstall removes plugin file and [outline_zoom] section while preserving other sections", () => {
  const initial = '[pie_menu]\nENABLE = true\n\n[right_click_menu]\nDO_NOT_HIDE = true\n';
  const dir = createFakePluginDir(initial);
  try {
    install(dir);
    const result = uninstall(dir);
    assert.equal(result.pluginRemoved, true);
    assert.equal(result.configRemoved, true);
    assert.equal(fs.existsSync(path.join(dir, "outline_zoom.js")), false);

    const remaining = fs.readFileSync(path.join(dir, "global", "settings", "settings.user.toml"), "utf8");
    assert.doesNotMatch(remaining, /\[outline_zoom\]/);
    assert.match(remaining, /\[pie_menu\]/);
    assert.match(remaining, /\[right_click_menu\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("install rejects invalid directories", () => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "typora-outline-zoom-invalid-"));
  try {
    assert.throws(() => install(emptyDir), /有效的 obgnail\/typora_plugin 目录/);
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test("stripOutlineZoomSection handles middle-of-file sections cleanly", () => {
  const input = "[a]\nx = 1\n\n[outline_zoom]\nENABLE = true\nMODE = \"auto\"\n\n[b]\ny = 2\n";
  const { text, removed } = stripOutlineZoomSection(input);
  assert.equal(removed, true);
  assert.equal(text, "[a]\nx = 1\n\n[b]\ny = 2\n");
});
