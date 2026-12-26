# typora-outline-zoom

> **For AI Agents**: [llms.txt](llms.txt) · [AGENTS.md](AGENTS.md)

为 Typora（基于 [obgnail/typora_plugin](https://github.com/obgnail/typora_plugin)）提供**大纲聚焦（Outline Zoom / Hoisting）**与**路径面包屑导航**功能。

写长笔记或深度调研时，把当前所在的标题章节或嵌套列表临时“放大成一整页”，隐藏文档其余部分并拉平列表缩进；写完按 `Esc` 或点击顶部面包屑即可逐层退回，不修改任何 Markdown 原文。

## 核心特性

- **双模式自动识别（`MODE = "auto"`）**：
  - 光标在标题或普通段落时，聚焦所属标题章节（`H1`–`H6`）。
  - 光标在嵌套列表项（含子列表或层级 ≥ 2）时，聚焦该列表分支并自动拉平左侧缩进。
  - 混合结构下自动串联完整路径：`文档名 › H1 › H2 › 列表项 › 子列表项`。
- **顶部粘性面包屑栏**：点击任意层级直接跳回，自动避让 `window_tab` 标签栏，自适应明暗主题。
- **零数据风险**：仅通过专用 CSS 类控制视觉隐藏（`.oz-hidden`），不修改 Markdown 文本，不破坏 Typora 撤销栈；在聚焦区内新建段落或列表项实时可见。
- **边界保护**：切换文件、进入源代码模式时自动退出聚焦；聚焦状态下点击左侧大纲栏中被隐藏的标题可自动切换聚焦；`Esc` 仅在无搜索栏/弹窗/右键菜单时生效。

## 前置条件

- 已安装 [obgnail/typora_plugin](https://github.com/obgnail/typora_plugin)
- Node.js >= 18（用于运行安装脚本与单元测试）

## 安装

```bash
# Linux 示例
node scripts/install.js --plugin-dir "/usr/share/typora/resources/plugin"

# Windows 示例
node scripts/install.js --plugin-dir "C:\Program Files\Typora\resources\plugin"
```

安装脚本会自动备份原有 `settings.user.toml` 与旧版插件至 `<plugin-dir>/outline-zoom-backups/`，并在可用时使用 `typora_plugin` 自带的 `smol-toml` 校验配置。完成后**重启 Typora** 即可生效。

## 卸载

```bash
node scripts/uninstall.js --plugin-dir "/usr/share/typora/resources/plugin"
```

保留配置仅移除插件文件可加 `--keep-config`。

## 默认快捷键与入口

| 操作 | 默认快捷键 | 右键菜单入口 |
| :--- | :--- | :--- |
| 聚焦当前分支 / 同节点再次触发则退出 | `Ctrl+Alt+Z` | `大纲聚焦 → 聚焦当前分支 (Zoom In)` |
| 退回上一层 | `Esc` 或 `Ctrl+Alt+Up` | `大纲聚焦 → 退回上一层 (Zoom Out)` |
| 退出聚焦（显示全文） | `Ctrl+Alt+Shift+Z` | `大纲聚焦 → 退出聚焦 (显示全文)` |
| 强制聚焦所属标题章节 | — | `大纲聚焦 → 聚焦所属标题章节` |

## 配置项（`settings.user.toml`）

安装后可在 `<plugin-dir>/global/settings/settings.user.toml` 的 `[outline_zoom]` 段落调整，完整默认配置见 [settings.example.toml](settings.example.toml)。

## 测试

```bash
npm test
```

## License

[MIT](LICENSE)
