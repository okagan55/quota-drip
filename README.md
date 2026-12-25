# Kota Göstergesi

Codex, Claude Code ve Antigravity kotalarını Antigravity IDE ya da VS Code içinde yan yana gösterir. Her kota bir serum torbasıdır: içindeki sıvı, kalan kotan.

![Örnek panel](media/preview.png)

*Görseldeki rakamlar örnektir. / Sample numbers.*

- **Alt çubuk:** her araç için kotayla birlikte boşalan küçük bir torba ve 5 saatlik ile haftalık kalandan düşük olanı. Üstüne gelince o aracın torbaları açılır, tıklayınca panel gelir. Antigravity'de Gemini grubu esas alınır, diğerleri panelde ve ipucunda görünür.
- **Renk:** %50 üstü yeşil, %20-50 sarı, altı kırmızı.
- **Ok:** kotayı eşit hızla harcasan şu an olacağın seviye. Sıvı okun altındaysa hızlı gidiyorsun.

## Kurulum

1. Codex, Claude Code ve `agy` araçlarından kullandıklarını kur, giriş yap.
2. `.vsix` dosyasını Releases sayfasından indir ya da `npm run package` ile üret.
3. IDE'de komut paletinden **Extensions: Install from VSIX...** seç.

## Veri nereden geliyor

| Araç | Kaynak |
|---|---|
| Codex | `~/.codex/sessions` içindeki son kota kaydı. Codex'i son kullandığın anı gösterir. |
| Claude Code | `claude -p "/usage"`, ardından `~/.claude.json` içindeki kota önbelleği |
| Antigravity | `agy usage --json` |

Eklentinin kendisi ağa bağlanmaz, token veya şifre dosyası açmaz. `claude` ve `agy` kendi oturumlarıyla sorgu yapar. Bu komutlar model çalıştırmaz. Bir güncelleme bunu değiştirirse eklenti ilk fark ettiğinde o aracı sorgulamayı bırakır.

Windows 11'de denendi. macOS ve Linux denenmedi. Bu dosya biçimleri resmi bir arayüz değildir, araçlar güncellenince bozulabilir. Destek sözü yoktur.

## English

Shows your remaining Codex, Claude Code and Antigravity quotas inside Antigravity IDE or VS Code, drawn as IV bags. The status bar shows a small bag per tool with the tighter of its 5-hour and weekly limits. Hover it for that tool's bags, click it for the panel. The arrow marks the level an even pace would leave.

Install the tools you use and sign in, then run **Extensions: Install from VSIX...** with the file from Releases or from `npm run package`. The language follows your system and can be set with `kota.language`.

The extension makes no network requests of its own and opens no credential files. It reads Codex session logs, and runs `claude -p "/usage"` and `agy usage --json`, which call no model. If an update ever changes that, the extension stops querying that tool the first time it notices. Tested on Windows 11 only. These formats are not official interfaces and may break. No support is promised.

MIT
