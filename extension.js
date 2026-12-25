'use strict';
const vscode = require('vscode');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readAll } = require('./src/sources');
const view = require('./src/view');

function activate(context) {
  const dir = context.globalStorageUri.fsPath;
  fs.mkdirSync(dir, { recursive: true });
  const cacheFile = path.join(dir, 'last.json'); // shared, so several windows do not each run the CLIs
  let sources = null, webview = null, busy = null;

  const config = () => vscode.workspace.getConfiguration('quotaDrip');
  const interval = () => Math.max(2, Number(config().get('refreshMinutes')) || 10) * 60000;
  const lang = () => {
    const set = config().get('language');
    if (set === 'tr' || set === 'en') return set;
    return [vscode.env.language, Intl.DateTimeFormat().resolvedOptions().locale].some((l) => /^tr\b/i.test(l)) ? 'tr' : 'en';
  };

  // One item per tool, side by side in this order; each opens the panel.
  const items = ['codex', 'claude', 'agy'].map((id, i) => {
    const item = vscode.window.createStatusBarItem(`quotaDrip.${id}`, vscode.StatusBarAlignment.Right, 90 - i / 10);
    item.name = `Quota Drip: ${view.TEXT.en.names[id]}`;
    item.command = 'quotaDrip.panel.focus';
    return { id, item };
  });

  function paint() {
    if (webview && webview.visible) webview.webview.postMessage(view.body(sources, lang()));
    if (!sources) return;
    const kind = vscode.window.activeColorTheme.kind;
    const light = kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight;
    for (const { id, item } of items) {
      const source = view.visible(sources).find((s) => s.id === id);
      if (!source) { item.hide(); continue; }
      const left = view.headline(source);
      const state = left == null ? 'good' : view.state(left);
      item.text = view.itemText(source, lang());
      item.tooltip = new vscode.MarkdownString(view.tooltip(source, lang(), light));
      item.accessibilityInformation = { label: view.describe(source, lang()) };
      item.color = state === 'warn' ? new vscode.ThemeColor('editorWarning.foreground') : undefined;
      item.backgroundColor = state === 'crit' || state === 'empty'
        ? new vscode.ThemeColor(state === 'empty' ? 'statusBarItem.errorBackground' : 'statusBarItem.warningBackground') : undefined;
      item.show();
    }
  }

  function refresh(force) {
    if (busy) return busy;
    busy = (async () => {
      if (!force) {
        try {
          const saved = JSON.parse(await fs.promises.readFile(cacheFile, 'utf8'));
          if (Date.now() - saved.at < interval() - 30000) { sources = saved.sources; return; }
        } catch { /* no usable cache */ }
      }
      // The Claude Code extension ships its own binary, for people without the separate CLI.
      const claude = vscode.extensions.getExtension('anthropic.claude-code');
      sources = await readAll({
        claudePath: config().get('claudePath'),
        claudeDirs: claude ? [path.join(claude.extensionPath, 'resources', 'native-binary')] : [],
        agyPath: config().get('agyPath'),
        hide: config().get('hide'),
        cwd: dir,
        force,
      });
      await fs.promises.writeFile(cacheFile, JSON.stringify({ at: Date.now(), sources })).catch(() => {});
    })().finally(() => { busy = null; paint(); });
    return busy;
  }

  let timer;
  const schedule = () => { clearInterval(timer); timer = setInterval(() => refresh(false), interval()); };
  const clock = setInterval(paint, 60000); // countdowns only, reads nothing

  context.subscriptions.push(...items.map((i) => i.item),
    vscode.window.onDidChangeActiveColorTheme(paint),
    vscode.commands.registerCommand('quotaDrip.refresh', () =>
      vscode.window.withProgress({ location: { viewId: 'quotaDrip.panel' } }, () => refresh(true))),
    vscode.window.registerWebviewViewProvider('quotaDrip.panel', {
      resolveWebviewView(v) {
        webview = v;
        v.webview.options = { enableScripts: true, localResourceRoots: [] };
        v.webview.html = view.page(view.body(sources, lang()), crypto.randomBytes(16).toString('hex'));
        v.onDidChangeVisibility(paint);
        v.onDidDispose(() => { webview = null; });
      },
    }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('quotaDrip')) { schedule(); refresh(true); } }),
    { dispose: () => { clearInterval(timer); clearInterval(clock); } });

  schedule();
  refresh(false);
}

module.exports = { activate, deactivate() {} };
