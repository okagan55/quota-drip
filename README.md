# Quota Drip

Your remaining Codex, Claude Code and Antigravity quotas inside Antigravity IDE or VS Code, drawn as IV bags. The liquid is what you have left.

![The status bar items and the window that opens when you hover each one](media/hover.png)

*Three small bags in the status bar; hover one to see its limits. Sample numbers. The interface is in English or Turkish, following your system.*

- **Status bar:** one small bag per tool that empties with the quota, and the tighter of its 5-hour and weekly limits. For Antigravity this is the Gemini group.
- **Hover** for that tool's bags, **click** for the full panel.
- **Colour:** green above 50%, amber from 20 to 50%, red below.
- **Arrow:** the level an even pace would leave. Liquid below it means you are spending fast.

Clicking an item opens the full panel:

<img src="media/preview.png" alt="Sample panel" width="420">

## Only the tools you have

You do not need all three. A tool that is not installed is left out, and it is picked up by itself once you install it. If you have none of them, the panel says so. Other assistants such as Copilot or Cursor are not supported.

To hide a tool you have but do not use, add it to `quotaDrip.hide`.

## Install

1. Sign in to the tools you use.
2. Download the `.vsix` file from [Releases](https://github.com/okagan55/quota-drip/releases), or build it with `npm run package`.
3. In the IDE, run **Extensions: Install from VSIX...** from the command palette.

## Where the numbers come from

| Tool | Source |
|---|---|
| Codex | The last quota record in `~/.codex/sessions`, so it is as old as your last Codex use on this computer |
| Claude Code | `claude -p "/usage"`, then the quota cache in `~/.claude.json` |
| Antigravity | `agy usage --json` (needs the `agy` command line tool) |

The extension makes no network requests of its own and opens no credential files. `claude` and `agy` query with their own sign-in, and these commands call no model. If a version ever answers differently, the extension stops querying that tool until the IDE restarts.

Quotas exist only for subscription sign-ins. With an API key there is nothing to show.

Tested on Windows 11 only. macOS and Linux are untested, and tools installed inside WSL are not found. These formats are not official interfaces and may break when a tool updates. No support is promised. Not affiliated with OpenAI, Anthropic or Google.

## Türkçe

Codex, Claude Code ve Antigravity kotalarını serum torbası olarak gösterir. Torbadaki sıvı kalan kotandır. Yalnız bilgisayarında kurulu olan araçlar görünür, üçünün de olması gerekmez.

**Kurulum:** Kullandığın araçlara giriş yap, Releases sayfasından `.vsix` dosyasını indir, IDE'de **Extensions: Install from VSIX...** ile kur. Kullanmadığın bir aracı gizlemek için `quotaDrip.hide` ayarına ekle.

Eklenti şifre veya token dosyası açmaz, sorguları model çalıştırmaz. Yalnız Windows 11'de denendi, destek sözü yoktur.

MIT
