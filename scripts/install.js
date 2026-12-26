#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

function isValidPluginDir(directory) {
  const settingsDir = path.join(directory, "global", "settings");
  const corePlugin = path.join(directory, "global", "core", "plugin.js");
  return fs.existsSync(settingsDir) && fs.existsSync(corePlugin);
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
      // Directory may be root-owned while settings.user.toml itself is user-writable.
      fs.writeFileSync(targetPath, content, "utf8");
      return;
    }
    throw error;
  }
}

function copyFileAtomic(sourcePath, destinationPath, stamp) {
  const tempPath = `${destinationPath}.${stamp}.tmp`;
  try {
    fs.copyFileSync(sourcePath, tempPath);
    fs.renameSync(tempPath, destinationPath);
  } catch (error) {
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch (_) {}
    }
    if (error && (error.code === "EACCES" || error.code === "EPERM")) {
      fs.copyFileSync(sourcePath, destinationPath);
      return;
    }
    throw error;
  }
}

/** Install outline_zoom.js into an existing obgnail/typora_plugin directory with backups. */
function install(pluginDirectory) {
  if (!pluginDirectory) {
    throw new Error("请通过 --plugin-dir 指定 typora_plugin 插件目录。");
  }
  const directory = fs.realpathSync(pluginDirectory);
  if (!isValidPluginDir(directory)) {
    throw new Error("目标不是有效的 obgnail/typora_plugin 目录（缺少 global/core/plugin.js 或 global/settings）。");
  }

  const projectRoot = path.join(__dirname, "..");
  const sourcePlugin = path.join(projectRoot, "outline_zoom.js");
  const exampleSettings = path.join(projectRoot, "settings.example.toml");
  const destination = path.join(directory, "outline_zoom.js");
  const settingsDir = path.join(directory, "global", "settings");
  const configPath = path.join(settingsDir, "settings.user.toml");

  const hadConfig = fs.existsSync(configPath);
  const hadPlugin = fs.existsSync(destination);
  const original = hadConfig ? fs.readFileSync(configPath, "utf8") : "";
  const configured = /^\s*\[outline_zoom\]\s*(?:#.*)?$/m.test(original);
  const newline = original.includes("\r\n") ? "\r\n" : "\n";
  const addition = fs.readFileSync(exampleSettings, "utf8").replace(/\r?\n/g, newline).trimEnd() + newline;
  const separator = !original ? "" : (original.endsWith(newline) ? newline : newline + newline);
  const updated = configured ? original : original + separator + addition;

  // Validate TOML with the installed framework's own parser when available.
  const parserPath = path.join(directory, "global", "core", "lib", "smol-toml.js");
  if (fs.existsSync(parserPath)) {
    require(parserPath).parse(updated);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID();
  const backupDir = path.join(directory, "outline-zoom-backups", stamp);
  fs.mkdirSync(backupDir, { recursive: true });
  if (hadConfig) fs.copyFileSync(configPath, path.join(backupDir, "settings.user.toml"));
  if (hadPlugin) fs.copyFileSync(destination, path.join(backupDir, "outline_zoom.js"));

  try {
    copyFileAtomic(sourcePlugin, destination, stamp);
    if (!configured) {
      writeFileWithFallback(configPath, updated, stamp);
    }
  } catch (error) {
    if (hadPlugin) {
      fs.copyFileSync(path.join(backupDir, "outline_zoom.js"), destination);
    } else if (fs.existsSync(destination)) {
      fs.unlinkSync(destination);
    }
    if (hadConfig) {
      fs.writeFileSync(configPath, original, "utf8");
    } else if (fs.existsSync(configPath)) {
      try { fs.unlinkSync(configPath); } catch (_) {}
    }
    throw error;
  }

  return { directory, backupDir, configurationAdded: !configured };
}

function parseCliArgs(argv) {
  let pluginDir = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--plugin-dir" && argv[i + 1]) {
      pluginDir = argv[++i];
    } else if (argv[i].startsWith("--plugin-dir=")) {
      pluginDir = argv[i].slice("--plugin-dir=".length);
    } else if (argv[i] === "-h" || argv[i] === "--help") {
      return { help: true };
    } else {
      return { invalid: true };
    }
  }
  return pluginDir ? { pluginDir } : { invalid: true };
}

if (require.main === module) {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.help || parsed.invalid) {
    const out = parsed.help ? console.log : console.error;
    out('用法: node scripts/install.js --plugin-dir "<Typora>/resources/plugin"');
    process.exitCode = parsed.help ? 0 : 1;
  } else {
    try {
      const result = install(parsed.pluginDir);
      console.log(`插件已安装：${result.directory}`);
      console.log(`原文件备份：${result.backupDir}`);
      console.log(result.configurationAdded ? "已追加 [outline_zoom] 默认配置到 settings.user.toml。" : "已保留现有的 [outline_zoom] 配置。");
      console.log("请重启 Typora 使插件生效。");
    } catch (error) {
      console.error(`安装失败：${error.message}`);
      process.exitCode = 1;
    }
  }
}

module.exports = { install, isValidPluginDir };
