'use strict';
const TEXT = {
  tr: {
    short: '5 saat', week: 'Hafta', warn: 'Azalıyor', crit: 'Kritik', empty: 'Bitti',
    resets: (t) => `${t} sonra dolar`, unused: 'Sayaç başlamadı', assumed: 'Süresi doldu, yenilenmiş olmalı', assumedTip: '≈ doldu', ago: (t) => `${t} önce`,
    read: (t) => `${t} önce okundu`, now: 'şimdi okundu', d: 'g', h: 'sa', m: 'dk', loading: 'Kotalar okunuyor…',
    none: 'Bu bilgisayarda desteklenen bir araç bulunamadı.', supported: 'Codex, Claude Code ve Antigravity (agy) desteklenir. Birini kurup giriş yapınca burada görünür.',
    pct: (n) => `%${n}`, left: 'kalan', arrow: 'Ok, eşit hızla harcasan olacağın seviye. Sıvı okun altındaysa hızlı gidiyorsun.',
    names: { codex: 'Codex', claude: 'Claude Code', agy: 'Antigravity' },
    errors: {
      path: 'Ayarlarda verilen yolda bulunamadı. Yolu düzelt ya da boş bırak.',
      empty: 'Kota bilgisi yok. Aracı bir kez kullanıp yenile. API anahtarıyla kullanımda kota olmaz.',
      failed: 'Okunamadı. Aracın girişinin açık olduğunu kontrol edip yenile.',
      blocked: 'Kota harcamamak için sorgu durduruldu. Aracı ya da eklentiyi güncelle, sonra IDE\'yi yeniden başlat.',
    },
  },
  en: {
    short: '5 hours', week: 'Week', warn: 'Running low', crit: 'Critical', empty: 'Empty',
    resets: (t) => `refills in ${t}`, unused: 'Timer not started', assumed: 'Window ended, should be refilled', assumedTip: '≈ refilled', ago: (t) => `${t} ago`,
    read: (t) => `read ${t} ago`, now: 'read just now', d: 'd', h: 'h', m: 'm', loading: 'Reading quotas…',
    none: 'No supported tool was found on this computer.', supported: 'Codex, Claude Code and Antigravity (agy) are supported. Install one and sign in, and it will appear here.',
    pct: (n) => `${n}%`, left: 'left', arrow: 'The arrow marks the level an even pace would leave. Liquid below it means you are spending fast.',
    names: { codex: 'Codex', claude: 'Claude Code', agy: 'Antigravity' },
    errors: {
      path: 'Not found at the path given in settings. Fix the path or leave it empty.',
      empty: 'No quota information. Use the tool once, then refresh. API key use has no quota.',
      failed: 'Could not be read. Check that the tool is signed in, then refresh.',
      blocked: 'Stopped querying so it does not spend quota. Update the tool or this extension, then restart the IDE.',
    },
  },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const state = (r) => (r <= 0 ? 'empty' : r < 20 ? 'crit' : r <= 50 ? 'warn' : 'good');
// Never round a nearly empty bag to 0 or a used one to 100.
const shown = (r) => (r > 0 && r < 1 ? 1 : r > 99 && r < 100 ? 99 : Math.round(r));

function duration(ms, t) {
  const min = Math.max(1, Math.round(ms / 60000));
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d) return h ? `${d} ${t.d} ${h} ${t.h}` : `${d} ${t.d}`;
  if (h) return m ? `${h} ${t.h} ${m} ${t.m}` : `${h} ${t.h}`;
  return `${m} ${t.m}`;
}

// Share of the window still ahead, i.e. the level an even pace would leave.
function pace(w, now) {
  if (!w.resetsAt) return null;
  const p = ((w.resetsAt - now) / (w.minutes * 60000)) * 100;
  return p > 0 && p <= 100 ? p : null;
}

const resetText = (w, now, t) => (w.assumed ? t.assumed : w.resetsAt ? t.resets(duration(w.resetsAt - now, t)) : t.unused);
const readText = (asOf, now, t) => (now - asOf < 60000 ? t.now : t.read(duration(now - asOf, t)));

const TOP = 17, BOTTOM = 75; // liquid range inside the bag drawing
const BAG = 'M13 9 H47 Q53 9 53 15 V62 Q53 70 45 73 L37 76 H23 L15 73 Q7 70 7 62 V15 Q7 9 13 9 Z';

// The drawing itself, shared by the panel and the tooltip. 60 x 98 units.
function art(w, now, id) {
  const y = BOTTOM - (BOTTOM - TOP) * (w.remaining / 100);
  const p = pace(w, now);
  const py = p == null ? 0 : BOTTOM - (BOTTOM - TOP) * (p / 100);
  const marks = [25, 50, 75].map((v) => {
    const my = BOTTOM - (BOTTOM - TOP) * (v / 100);
    return `<path class="mark" d="M53 ${my} h${v === 50 ? -10 : -6}"/>`;
  }).join('');
  return `<clipPath id="${id}"><path d="${BAG}"/></clipPath>
<path class="hook" d="M30 0 V4"/><path class="tab" d="M24 9 V6 Q24 3.5 27 3.5 H33 Q36 3.5 36 6 V9"/>
<g clip-path="url(#${id})"><rect class="glass" width="60" height="80"/>
${w.remaining > 0 ? `<path class="liquid" d="M0 ${y} q7.5 -2.4 15 0 t15 0 t15 0 t15 0 V80 H0 Z"/>` : ''}${marks}</g>
<path class="outline" d="${BAG}"/><path class="port" d="M27 76 V83 H33 V76"/>
${w.remaining > 0 ? '<path class="drop" d="M30 86 Q34 91.5 30 94 Q26 91.5 30 86 Z"/>' : ''}
${p == null ? '' : `<path class="pace" d="M1 ${py - 3.6} L8 ${py} L1 ${py + 3.6} Z"/>`}`;
}

function bag(w, now, t, id) {
  const s = state(w.remaining);
  const label = `${t[w.kind]}: ${t.pct(shown(w.remaining))} ${t.left}, ${resetText(w, now, t)}`;
  return `<div class="dose ${s}" title="${esc(label)}">
<svg viewBox="0 0 60 98" role="img" aria-label="${esc(label)}">${art(w, now, id)}</svg>
<div class="read"><div class="kind">${esc(t[w.kind])}</div><div class="num">${esc(t.pct(shown(w.remaining)))}</div>
${s === 'good' ? '' : `<div class="flag"><i></i>${esc(t[s])}</div>`}<div class="when">${esc(resetText(w, now, t))}</div></div></div>`;
}

// People rarely use all three tools; the ones not installed are left out everywhere.
const visible = (sources) => sources.filter((s) => s.error !== 'missing');

function body(sources, lang, now = Date.now()) {
  const t = TEXT[lang];
  if (!sources) return `<p class="note">${esc(t.loading)}</p>`;
  const present = visible(sources);
  if (!present.length) return `<p class="error">${esc(t.none)}</p><p class="error">${esc(t.supported)}</p>`;
  let n = 0;
  const cards = present.flatMap((s) => (s.error
    ? [`<section><h2>${esc(t.names[s.id])}</h2><div class="rail"></div><p class="error">${esc(t.errors[s.error] || t.errors.failed)}</p></section>`]
    : s.groups.map((g) => `<section><h2>${esc(g.name)}<span>${esc(readText(s.asOf, now, t))}</span></h2><div class="rail"></div>
<div class="doses">${g.windows.map((w) => bag(w, now, t, `b${n++}`)).join('')}</div></section>`)));
  const arrows = present.some((s) => !s.error);
  return `${cards.join('')}${arrows ? `<p class="note">${esc(t.arrow)}</p>` : ''}`;
}

// One number per tool: the tighter window of its first group.
function headline(source) {
  if (source.error) return null;
  return Math.min(...source.groups[0].windows.map((w) => w.remaining));
}

const SHORT = { codex: 'Codex', claude: 'Claude', agy: 'AGY' };

// Status bar text: a small bag whose fill follows the quota, then name and number.
function itemText(source, lang) {
  const h = headline(source);
  if (h == null) return `$(quotadrip-bag0) ${SHORT[source.id]} –`;
  // Only a truly empty quota gets the empty bag, only an almost full one the full bag.
  const level = h <= 0 ? 0 : Math.max(1, Math.min(5, Math.round(h / 20)));
  return `$(quotadrip-bag${level}) ${SHORT[source.id]} ${TEXT[lang].pct(shown(h))}`;
}

// Plain sentence for screen readers and as the image's alt text.
function describe(source, lang, now = Date.now()) {
  const t = TEXT[lang];
  if (source.error) return `${t.names[source.id]}: ${t.errors[source.error] || t.errors.failed}`;
  return source.groups.map((g) => `${g.name}: ${g.windows.map((w) => `${t[w.kind]} ${t.pct(shown(w.remaining))}`).join(', ')}`).join('; ');
}

const LIQUID = { good: '#0f9d7e', warn: '#fbb315', crit: '#dc3c3d', empty: '#dc3c3d' };

// Tooltip picture. An image cannot see the theme's CSS variables, so inks are passed by kind.
function tooltipSvg(source, lang, light, now = Date.now()) {
  const t = TEXT[lang];
  const ink = light ? '#3b3b3b' : '#d4d4d4', dim = light ? '#616161' : '#9d9d9d';
  const width = 272, height = 110; // the same window for every tool
  const old = now - source.asOf > 30 * 60000 ? t.ago(duration(now - source.asOf, t)) : '';
  const many = source.groups.length > 1;
  const when = (w) => (w.assumed ? t.assumedTip : w.resetsAt ? `\u21bb ${duration(w.resetsAt - now, t)}` : '');
  const color = (w) => `style="--l:${LIQUID[state(w.remaining)]}"`;
  const num = (w) => esc(t.pct(shown(w.remaining)));
  let n = 0;
  let rows;
  if (many) {
    // Several groups share the window: one thin line each, columns named once in the header.
    const step = 84 / source.groups.length, k = Math.min(0.4, (step - 2) / 98);
    const x = (w) => (w.kind === 'week' ? 178 : 82);
    const kinds = [...new Map(source.groups.flatMap((g) => g.windows).map((w) => [w.kind, w])).values()];
    rows = kinds.map((w) => `<text x="${x(w) + 30}" y="13" class="dim">${esc(t[w.kind])}</text>`).join('')
      + source.groups.map((g, r) => `<g transform="translate(0 ${26 + r * step})"><text y="${step / 2 + 2}" class="row">${esc(g.name.split(' · ').pop())}</text>${g.windows
        .map((w) => `<g transform="translate(${x(w)} 0)" ${color(w)}><g transform="scale(${k})">${art(w, now, `t${n++}`)}</g>
<text x="30" y="${step / 2 - 2}" class="small">${num(w)}</text><text x="30" y="${step / 2 + 11}" class="tiny">${esc(when(w))}</text></g>`).join('')}</g>`).join('');
  } else {
    rows = source.groups[0].windows.map((w, c) => `<g transform="translate(${c * 134} 25)" ${color(w)}><g transform="scale(.82)">${art(w, now, `t${n++}`)}</g>
<text x="57" y="22" class="dim">${esc(t[w.kind])}</text><text x="56" y="46" class="num">${num(w)}</text>
<text x="57" y="63" class="dim">${esc(when(w))}</text></g>`).join('');
  }
  const head = `<text y="13" class="name">${esc(many ? t.names[source.id] : source.groups[0].name)}</text>
${old && !many ? `<text x="${width - 6}" y="13" text-anchor="end" class="dim">${esc(old)}</text>` : ''}
<rect y="22" width="${width - 6}" height="2.5" rx="1.2" fill="${ink}" opacity=".32"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>
text{font-family:"Segoe UI",system-ui,-apple-system,sans-serif;fill:${ink}}.name{font-size:13px;font-weight:600}.num{font-size:23px;font-weight:600}.small{font-size:15px;font-weight:600}.row{font-size:11.5px}.dim{font-size:11px;fill:${dim}}.tiny{font-size:10px;fill:${dim}}
.hook,.tab,.outline,.port{fill:none;stroke:${ink};stroke-opacity:.55;stroke-width:1.7;stroke-linejoin:round}
.glass{fill:var(--l);opacity:.13}.liquid,.drop{fill:var(--l)}.mark{stroke:${ink};stroke-opacity:.5}.pace{fill:${ink}}
</style><g transform="translate(2 0)">${head}${rows}</g></svg>`;
}

function tooltip(source, lang, light, now = Date.now()) {
  if (source.error) return describe(source, lang, now);
  const alt = describe(source, lang, now).replace(/[[\]\\]/g, '');
  return `![${alt}](data:image/svg+xml;base64,${Buffer.from(tooltipSvg(source, lang, light, now)).toString('base64')})`;
}

const CSS = `
:root{--good:#0f9d7e;--warn:#fbb315;--crit:#dc3c3d;--ink:var(--vscode-foreground,#1f1f1f);--dim:var(--vscode-descriptionForeground,#616161)}
body{margin:0;padding:14px 16px 20px;color:var(--ink);font:13px/1.4 var(--vscode-font-family,"Segoe UI",sans-serif)}
section{margin:0 0 22px}
h2{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:0 10px;margin:0 0 7px;font-size:13px;font-weight:600}
h2 span{font-weight:400;font-size:11px;color:var(--dim)}
.rail{height:3px;border-radius:2px;background:var(--ink);opacity:.32}
.doses{display:grid;grid-template-columns:repeat(auto-fit,minmax(126px,1fr));gap:4px 10px}
.dose{display:flex;gap:9px;align-items:flex-start;min-width:0;--liq:var(--good)}
.dose.warn{--liq:var(--warn)}.dose.crit,.dose.empty{--liq:var(--crit)}
svg{flex:none;width:58px;height:95px;overflow:visible}
.hook,.tab,.outline,.port{fill:none;stroke:var(--ink);stroke-opacity:.55;stroke-width:1.6;stroke-linejoin:round}
.hook{stroke-width:2}
.glass{fill:var(--liq);opacity:.13}.liquid{fill:var(--liq)}.drop{fill:var(--liq)}
.mark{stroke:var(--ink);stroke-opacity:.5;stroke-width:1}
.pace{fill:var(--ink)}
.read{padding-top:13px;min-width:0}
.kind,.when{font-size:11px;color:var(--dim)}
.num{font-size:25px;line-height:1.15;font-weight:600;letter-spacing:-.02em}
.flag{display:flex;align-items:center;gap:5px;font-size:11px;font-weight:600}
.flag i{width:7px;height:7px;border-radius:50% 50% 50% 0;transform:rotate(135deg);background:var(--liq)}
.error{margin:9px 0 0;color:var(--dim)}
.note{margin:0;font-size:11px;color:var(--dim)}
body.vscode-high-contrast .glass{opacity:0}
`;

function page(content, nonce) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">${CSS}</style></head><body><main>${content}</main>
<script nonce="${nonce}">addEventListener('message',(e)=>{document.querySelector('main').innerHTML=e.data})</script></body></html>`;
}

module.exports = { visible, body, page, itemText, describe, tooltip, tooltipSvg, headline, state, pace, duration, TEXT };
