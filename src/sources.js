'use strict';
// Reads the three quotas. No credentials are opened and no model is called.
// Every source returns { id, asOf, groups: [{ name, windows: [{ kind, minutes, remaining, resetsAt, assumed }] }] }
// or { id, error }. Times are epoch milliseconds, remaining is 0-100.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const WEEK = 10080;
const clamp = (n) => Math.max(0, Math.min(100, n));

function makeWindow(minutes, remaining, resetsAt, now) {
  const passed = resetsAt != null && resetsAt <= now;
  return {
    kind: minutes >= 1440 ? 'week' : 'short',
    minutes,
    remaining: passed ? 100 : clamp(remaining),
    resetsAt: passed ? null : resetsAt,
    assumed: passed, // the reading predates a reset, so 100 is inferred
  };
}

// ---------- Codex: last rate_limits record in its own session logs ----------
function lastCodexRecord(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits":{')) continue;
    try {
      const row = JSON.parse(lines[i]);
      const limits = row.payload && row.payload.rate_limits;
      if (!limits || (limits.limit_id && limits.limit_id !== 'codex')) continue;
      if (!limits.primary && !limits.secondary) continue;
      return { at: Date.parse(row.timestamp), limits };
    } catch { /* first line of a tail may be cut */ }
  }
  return null;
}

function parseCodex(record, now) {
  const windows = [record.limits.primary, record.limits.secondary].filter(Boolean)
    .map((w) => makeWindow(w.window_minutes, 100 - w.used_percent, w.resets_at ? w.resets_at * 1000 : null, now));
  return { id: 'codex', asOf: record.at, groups: [{ name: 'Codex', windows }] };
}

async function readTail(file, size, bytes = 1024 * 1024) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    return buffer.toString('utf8');
  } finally { await handle.close(); }
}

async function readCodex(now = Date.now()) {
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  let names;
  try { names = await fs.promises.readdir(root, { recursive: true }); } catch { return { id: 'codex', error: 'missing' }; }
  const files = [];
  for (const name of names) {
    if (!name.endsWith('.jsonl')) continue;
    const file = path.join(root, name);
    try { const s = await fs.promises.stat(file); files.push({ file, size: s.size, mtime: s.mtimeMs }); } catch { /* removed meanwhile */ }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  let best = null;
  for (const f of files.slice(0, 40)) {
    if (best && f.mtime < best.at) break; // older files cannot hold a newer record
    const found = lastCodexRecord(await readTail(f.file, f.size));
    if (found && (!best || found.at > best.at)) best = found;
  }
  return best ? parseCodex(best, now) : { id: 'codex', error: 'empty' };
}

// ---------- helpers for the two CLIs ----------
const WIN = process.platform === 'win32';
const USUAL_DIRS = [path.join(os.homedir(), '.local', 'bin'), ...(WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin'])];

function findExecutable(name, configured, candidates) {
  if (configured) return fs.existsSync(configured) ? configured : null;
  const file = WIN ? `${name}.exe` : name;
  const dirs = [...candidates, ...USUAL_DIRS, ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
  return dirs.map((d) => path.join(d, file)).find((p) => fs.existsSync(p)) || null;
}

function run(file, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { cwd, timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)));
    child.stdin.end();
  });
}

// If a CLI version treated these commands as real prompts, polling would burn quota.
// The first sign of that stops the source until the IDE restarts.
const blocked = new Set();

// A tool that keeps failing (signed out, offline) is retried less and less often, up to 6 hours apart.
const failures = new Map();
const backoff = (count) => (count < 2 ? 0 : Math.min(6 * 3600000, 10 * 60000 * 2 ** (count - 1)));

async function guarded(id, bin, configured, force, read) {
  // Not installed is normal and stays hidden; a wrong path in settings is a mistake worth showing.
  if (!bin) return { id, error: configured ? 'path' : 'missing' };
  if (blocked.has(id)) return { id, error: 'blocked' };
  const past = failures.get(id);
  if (past && !force && Date.now() < past.at + backoff(past.count)) return past.result;
  const result = await read().catch(() => ({ id, error: 'failed' }));
  if (result.error === 'blocked') blocked.add(id);
  if (result.error) failures.set(id, { at: Date.now(), count: (past ? past.count : 0) + 1, result });
  else failures.delete(id);
  return result;
}

// ---------- Claude Code: "/usage" refreshes a cache in .claude.json ----------
function claudeUsedModel(stdout) {
  let rows;
  try { rows = JSON.parse(stdout); } catch { return true; } // unknown answer, assume the worst
  const result = (Array.isArray(rows) ? rows : [rows]).find((r) => r.type === 'result');
  return !result || result.num_turns > 0 || result.total_cost_usd > 0;
}

function parseClaude(cache, now) {
  const u = cache.utilization || {};
  const pick = (w, minutes) => w && typeof w.utilization === 'number'
    ? [makeWindow(minutes, 100 - w.utilization, w.resets_at ? Date.parse(w.resets_at) : null, now)] : [];
  const windows = [...pick(u.five_hour, 300), ...pick(u.seven_day, WEEK)];
  return windows.length
    ? { id: 'claude', asOf: cache.fetchedAtMs, groups: [{ name: 'Claude Code', windows }] }
    : { id: 'claude', error: 'empty' };
}

function readClaude({ claudePath, claudeDirs = [], cwd, force }) {
  const npm = process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin')] : [];
  const bin = findExecutable('claude', claudePath, []) || findExecutable('claude', '', [...npm, ...claudeDirs]);
  return guarded('claude', claudePath && !fs.existsSync(claudePath) ? null : bin, claudePath, force, async () => {
    let failed = false;
    try {
      const out = await run(bin, ['-p', '/usage', '--output-format', 'json', '--no-session-persistence',
        '--strict-mcp-config', '--settings', '{"disableAllHooks":true}'], cwd);
      if (claudeUsedModel(out)) return { id: 'claude', error: 'blocked' };
    } catch { failed = true; }
    const file = path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json');
    const cache = JSON.parse(await fs.promises.readFile(file, 'utf8')).cachedUsageUtilization;
    if (!cache) return { id: 'claude', error: failed ? 'failed' : 'empty' };
    // Offline for a while is fine, the panel shows the age. Older leftovers say nothing useful.
    if (Date.now() - cache.fetchedAtMs > 86400000) return { id: 'claude', error: failed ? 'failed' : 'empty' };
    return parseClaude(cache, Date.now());
  });
}

// ---------- Antigravity: "agy usage --json" ----------
function parseAgy(stdout, now) {
  let data;
  try { data = JSON.parse(stdout); } catch { return { id: 'agy', error: 'blocked' }; }
  if (!data.command || data.command.name !== 'usage' || (data.usage && data.usage.total_tokens > 0)) return { id: 'agy', error: 'blocked' };
  const groups = (data.command.data.groups || []).map((g) => ({
    name: `Antigravity · ${g.name.replace(/ models$/i, '').replace(' and ', ' / ')}`,
    windows: (g.buckets || []).filter((b) => typeof b.remaining_fraction === 'number')
      .map((b) => makeWindow(b.window === 'weekly' ? WEEK : 300, b.remaining_fraction * 100, b.reset_time ? Date.parse(b.reset_time) : null, now))
      .sort((a, b) => a.minutes - b.minutes),
  })).filter((g) => g.windows.length);
  return groups.length ? { id: 'agy', asOf: now, groups } : { id: 'agy', error: 'empty' };
}

function readAgy({ agyPath, cwd, force }) {
  const local = process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'agy', 'bin')] : [];
  const bin = findExecutable('agy', agyPath, local);
  return guarded('agy', bin, agyPath, force, async () => parseAgy(await run(bin, ['usage', '--json'], cwd), Date.now()));
}

// Tools listed in options.hide are not queried at all.
async function readAll(options) {
  const readers = { codex: () => readCodex(), claude: () => readClaude(options), agy: () => readAgy(options) };
  const hide = options.hide || [];
  return Promise.all(Object.keys(readers).filter((id) => !hide.includes(id))
    .map((id) => Promise.resolve().then(readers[id]).catch(() => ({ id, error: 'failed' }))));
}

module.exports = { readAll, lastCodexRecord, parseCodex, parseClaude, parseAgy, claudeUsedModel, makeWindow, guarded, backoff };
