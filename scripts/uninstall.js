#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { isValidPluginDir } = require("./install");

function stripOutlineZoomSection(tomlText) {
  const newline = tomlText.includes("\r\n") ? "\r\n" : "\n";
  const lines = tomlText.split(/\r?\n/);
  const kept = [];
  let inSection = false;
  let removed = false;

  for (const line of lines) {
    const tableHeader = line.match(/^\s*\[+([^\]]+)\]+\s*(?:#.*)?$/);
    if (tableHeader) {
      const sectionName = tableHeader[1].trim();
      if (sectionName === "outline_zoom" || sectionName.startsWith("outline_zoom.")) {
        inSection = true;
        removed = true;
        continue;
      }
      inSection = false;
    }
    if (!inSection) {
      kept.push(line);
    }
  }

  if (!removed) return { text: tomlText, removed: false };
  const cleaned = kept.join(newline).replace(/(?:\r?\n){3,}/g, newline + newline).trimEnd();
  return { text: cleaned ? cleaned + newline : "", removed: true };
}

function writeFileWithFallback(targetPath, content, stamp) {
  const tempPath = `${targetPath}.${stamp}.tmp`;
  try {
    fs.writeFileSync(tempPath, content, "utf8");
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch (_) {}
    }
    if (error && (error.code === "EACCES" || error.code === "EPERM")) {
      fs.writeFileSync(targetPath, content, "utf8");
      return;
    }
    throw error;
  }
}

/** Uninstall outline_zoom.js and remove [outline_zoom] from settings.user.toml with backup. */
function uninstall(pluginDirectory, options = {}) {
  if (!pluginDirectory) {
    throw new Error("请通过 --plugin-dir 指定 typora_plugin 插件目录。");
  }
  const directory = fs.realpathSync(pluginDirectory);
  if (!isValidPluginDir(directory)) {
    throw new Error("目标不是有效的 obgnail/typora_plugin 目录。");
  }

  const pluginPath = path.join(directory, "outline_zoom.js");
  const configPath = path.join(directory, "global", "settings", "settings.user.toml");
  const hadPlugin = fs.existsSync(pluginPath);
  const hadConfig = fs.existsSync(configPath);
  const original = hadConfig ? fs.readFileSync(configPath, "utf8") : "";
  const stripped = options.keepConfig ? { text: original, removed: false } : stripOutlineZoomSection(original);

  if (stripped.removed) {
    const parserPath = path.join(directory, "global", "core", "lib", "smol-toml.js");
    if (fs.existsSync(parserPath)) {
      require(parserPath).parse(stripped.text);
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID();
  const backupDir = path.join(directory, "outline-zoom-backups", `uninstall-${stamp}`);
  if (hadPlugin || stripped.removed) {
    fs.mkdirSync(backupDir, { recursive: true });
    if (hadPlugin) fs.copyFileSync(pluginPath, path.join(backupDir, "outline_zoom.js"));
    if (hadConfig) fs.copyFileSync(configPath, path.join(backupDir, "settings.user.toml"));
  }

  if (hadPlugin) {
    fs.unlinkSync(pluginPath);
  }
  if (stripped.removed) {
    writeFileWithFallback(configPath, stripped.text, stamp);
  }

  return {
    directory,
    backupDir: hadPlugin || stripped.removed ? backupDir : null,
    pluginRemoved: hadPlugin,
    configRemoved: stripped.removed,
  };
}

function parseCliArgs(argv) {
  let pluginDir = "";
  let keepConfig = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--plugin-dir" && argv[i + 1]) {
      pluginDir = argv[++i];
    } else if (argv[i].startsWith("--plugin-dir=")) {
      pluginDir = argv[i].slice("--plugin-dir=".length);
    } else if (argv[i] === "--keep-config") {
      keepConfig = true;
    } else if (argv[i] === "-h" || argv[i] === "--help") {
      return { help: true };
    } else {
      return { invalid: true };
    }
  }
  return pluginDir ? { pluginDir, keepConfig } : { invalid: true };
}

if (require.main === module) {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.help || parsed.invalid) {
    const out = parsed.help ? console.log : console.error;
    out('用法: node scripts/uninstall.js --plugin-dir "<Typora>/resources/plugin" [--keep-config]');
    process.exitCode = parsed.help ? 0 : 1;
  } else {
    try {
      const result = uninstall(parsed.pluginDir, { keepConfig: parsed.keepConfig });
      console.log(`卸载完成：${result.directory}`);
      if (result.backupDir) console.log(`备份位置：${result.backupDir}`);
      console.log(`插件文件：${result.pluginRemoved ? "已移除" : "未找到"}`);
      console.log(`配置片段：${result.configRemoved ? "已移除" : "未变更"}`);
      console.log("请重启 Typora 使变更生效。");
    } catch (error) {
      console.error(`卸载失败：${error.message}`);
      process.exitCode = 1;
    }
  }
}

module.exports = { uninstall, stripOutlineZoomSection };
