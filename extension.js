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

  const config = () => vscode.workspace.getConfiguration('kota');
  const interval = () => Math.max(2, Number(config().get('refreshMinutes')) || 10) * 60000;
  const lang = () => {
    const set = config().get('language');
    if (set === 'tr' || set === 'en') return set;
    return [vscode.env.language, Intl.DateTimeFormat().resolvedOptions().locale].some((l) => /^tr\b/i.test(l)) ? 'tr' : 'en';
  };

  const item = vscode.window.createStatusBarItem('kota.status', vscode.StatusBarAlignment.Right, 90);
  item.name = 'Kota Göstergesi';
  item.command = 'kota.panel.focus';
  item.text = '$(beaker) …';
  item.show();

  function paint() {
    if (webview && webview.visible) webview.webview.postMessage(view.body(sources, lang()));
    if (!sources) return;
    item.text = `$(beaker) ${view.statusText(sources, lang())}`;
    item.tooltip = new vscode.MarkdownString(view.tooltip(sources, lang()));
    const lowest = Math.min(100, ...sources.map(view.headline).filter((h) => h != null));
    item.backgroundColor = lowest < 20
      ? new vscode.ThemeColor(lowest <= 0 ? 'statusBarItem.errorBackground' : 'statusBarItem.warningBackground') : undefined;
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
      sources = await readAll({ claudePath: config().get('claudePath'), agyPath: config().get('agyPath'), cwd: dir });
      await fs.promises.writeFile(cacheFile, JSON.stringify({ at: Date.now(), sources })).catch(() => {});
    })().finally(() => { busy = null; paint(); });
    return busy;
  }

  let timer;
  const schedule = () => { clearInterval(timer); timer = setInterval(() => refresh(false), interval()); };
  const clock = setInterval(paint, 60000); // countdowns only, reads nothing

  context.subscriptions.push(item,
    vscode.commands.registerCommand('kota.refresh', () =>
      vscode.window.withProgress({ location: { viewId: 'kota.panel' } }, () => refresh(true))),
    vscode.window.registerWebviewViewProvider('kota.panel', {
      resolveWebviewView(v) {
        webview = v;
        v.webview.options = { enableScripts: true, localResourceRoots: [] };
        v.webview.html = view.page(view.body(sources, lang()), crypto.randomBytes(16).toString('hex'));
        v.onDidChangeVisibility(paint);
        v.onDidDispose(() => { webview = null; });
      },
    }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('kota')) { schedule(); paint(); } }),
    { dispose: () => { clearInterval(timer); clearInterval(clock); } });

  schedule();
  refresh(false);
}

module.exports = { activate, deactivate() {} };
