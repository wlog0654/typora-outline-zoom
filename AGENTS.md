# AGENTS.md

Operational guide for AI agents working on `typora-outline-zoom`.

## Architecture & Boundaries
- Single-file first-level `BasePlugin` (`outline_zoom.js`) loaded by `obgnail/typora_plugin` from `<plugin-dir>/outline_zoom.js` with config in `<plugin-dir>/global/settings/settings.user.toml`.
- Zero external runtime or dev dependencies; all tests use Node's built-in `node:test` and `node:assert/strict`.
- Pure DOM/tree algorithms (`resolveZoomTarget`, `findHeadingRange`, `buildBreadcrumbChain`, `applyZoomClasses`, `clearZoomClasses`, `isBlockingEscapeOverlay`) are exported from `outline_zoom.js` so Node tests run without Typora.

## Safety Invariants (Must Preserve)
1. **CSS-only visibility**: Never mutate Markdown document text or inline `element.style.display` on `#write` nodes (avoid clobbering `collapse_paragraph`). Only toggle scoped `.oz-*` classes (`oz-zoom-active`, `oz-zoom-list-mode`, `oz-hidden`, `oz-list-ancestor`, `oz-zoom-root`).
2. **Exclude-hiding over allowlist-hiding**: Always hide excluded siblings via `.oz-hidden` instead of hiding `:not(.oz-keep)` so newly created paragraphs/list items inside a zoomed section stay visible immediately.
3. **Never monkey-patch Typora's private editor/input internals**: Do not intercept Enter/Tab editing or undo stack behavior.
4. **Safe `Escape` handling**: Never register `Escape` unconditionally in `hotkeyHub`. Intercept only when zoomed and `isBlockingEscapeOverlay(document)` is `false`.
5. **Cross-version `typora_plugin` compatibility**: Support both `eventHub.addEventListener` (v1.15.x) and `eventHub.on` (newer versions), and both `utils.getBasePlugin` and `utils.getPlugin`.
6. **Non-destructive installation**: `scripts/install.js` and `scripts/uninstall.js` must validate the target directory, back up existing files before mutation, validate TOML via `smol-toml.js` when available, and handle root-owned `global/settings/` with user-writable `settings.user.toml`.

## Verification Commands
```bash
npm test
node scripts/install.js --help
node scripts/uninstall.js --help
```

Isolated install/uninstall smoke test (do not mutate live Typora directories during automated checks):
- Covered automatically by `tests/installer.test.js` using `os.tmpdir()`.

## Documentation Sync
When changing config keys, actions, CLI flags, or files, keep `settings.example.toml`, `README.md`, `llms.txt`, and `AGENTS.md` in sync. Never write local machine paths or credentials into tracked files.
