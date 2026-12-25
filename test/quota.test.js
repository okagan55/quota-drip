'use strict';
const test = require('node:test');
const assert = require('node:assert');
const s = require('../src/sources');
const v = require('../src/view');
const now = Date.parse('2026-01-10T12:00:00Z');
const sec = now / 1000;
const row = (id, used, reset) => JSON.stringify({ timestamp: '2026-01-10T11:00:00Z', payload: { rate_limits: { limit_id: id, primary: { used_percent: used, window_minutes: 300, resets_at: reset }, secondary: { used_percent: 62, window_minutes: 10080, resets_at: sec + 86400 } } } });

test('codex: newest codex record wins, cut lines and other limits are skipped', () => {
  const rec = s.lastCodexRecord(['ut":1,"rate_limits":{"x', row('codex', 10, sec + 60), row('codex', 30, sec + 60), row('other', 99, sec + 60), ''].join('\n'));
  const w = s.parseCodex(rec, now).groups[0].windows;
  assert.deepEqual(w.map((x) => [x.kind, x.remaining, x.assumed]), [['short', 70, false], ['week', 38, false]]);
});
test('a window whose reset has passed is full and marked as inferred', () => {
  const w = s.makeWindow(300, 5, now - 1, now);
  assert.deepEqual([w.remaining, w.assumed, w.resetsAt], [100, true, null]);
});
test('claude: cache is read, and a run that used the model is detected', () => {
  const r = s.parseClaude({ fetchedAtMs: now, utilization: { five_hour: { utilization: 22, resets_at: '2026-01-10T14:00:00Z' }, seven_day: null } }, now);
  assert.equal(r.groups[0].windows.length, 1);
  assert.equal(r.groups[0].windows[0].remaining, 78);
  assert.equal(s.parseClaude({ utilization: {} }, now).error, 'empty');
  assert.equal(s.claudeUsedModel('[{"type":"result","num_turns":0,"total_cost_usd":0}]'), false);
  assert.equal(s.claudeUsedModel('[{"type":"result","num_turns":1,"total_cost_usd":0.1}]'), true);
});
test('agy: groups, order, missing reset, and the spending guard', () => {
  const make = (tokens, name) => JSON.stringify({ usage: { total_tokens: tokens }, command: { name, data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.5 }, { window: '5h', remaining_fraction: 1, reset_time: '2026-01-10T13:00:00Z' }] }] } } });
  const r = s.parseAgy(make(0, 'usage'), now);
  assert.deepEqual(r.groups[0].windows.map((w) => [w.kind, w.remaining]), [['short', 100], ['week', 50]]);
  assert.equal(s.parseAgy(make(9, 'usage'), now).error, 'blocked');
  assert.equal(s.parseAgy('{"response":"hi"}', now).error, 'blocked');
});
test('view: thresholds, pace, rounding and escaping', () => {
  assert.deepEqual([100, 51, 50, 20, 19, 0].map(v.state), ['good', 'good', 'warn', 'warn', 'crit', 'empty']);
  assert.equal(v.pace({ resetsAt: now + 150 * 60000, minutes: 300 }, now), 50);
  const src = [{ id: 'agy', asOf: now, groups: [{ name: '<b>', windows: [s.makeWindow(300, 0.4, null, now)] }] }, { id: 'codex', error: 'failed' }];
  const html = v.body(src, 'tr', now);
  assert.ok(!html.includes('<b>') && html.includes('%1<'));
  assert.deepEqual(src.map((x) => v.itemText(x, 'en')), ['$(quotadrip-bag1) AGY 1%', '$(quotadrip-bag0) Codex –']);
  const at = (r) => v.itemText({ id: 'codex', groups: [{ windows: [{ remaining: r }] }] }, 'tr');
  assert.deepEqual([0, 38, 94, 100].map(at), ['$(quotadrip-bag0) Codex %0', '$(quotadrip-bag2) Codex %38', '$(quotadrip-bag5) Codex %94', '$(quotadrip-bag5) Codex %100']);
  const tip = v.tooltip(src[0], 'tr', false, now);
  const svg = Buffer.from(tip.match(/base64,([^)]+)\)$/)[1], 'base64').toString();
  assert.ok(svg.startsWith('<svg') && !svg.includes('<b>') && !svg.includes('NaN'));
  const two = { ...src[0], groups: [src[0].groups[0], { name: 'x · B', windows: [s.makeWindow(10080, 40, now + 9e6, now)] }] };
  const size = (x) => x.match(/width="\d+" height="\d+"/)[0];
  assert.equal(size(v.tooltipSvg(two, 'tr', false, now)), size(svg));
  assert.ok(!v.tooltipSvg(two, 'tr', false, now).includes('NaN'));
  assert.ok(!v.tooltip(src[1], 'tr', false, now).includes('data:'));
});
test('people without some of the tools', async () => {
  const one = { id: 'claude', asOf: now, groups: [{ name: 'Claude Code', windows: [s.makeWindow(300, 80, null, now)] }] };
  const html = v.body([{ id: 'codex', error: 'missing' }, one, { id: 'agy', error: 'missing' }], 'en', now);
  assert.ok(html.includes('Claude Code') && !html.includes('Codex') && !html.includes('Antigravity'));
  assert.ok(v.body([{ id: 'codex', error: 'missing' }], 'en', now).includes('No supported tool'));
  assert.deepEqual(await s.guarded('x', null, '', false), { id: 'x', error: 'missing' });
  assert.equal((await s.guarded('x', null, 'C:/wrong', false)).error, 'path');
});
test('failing tools are retried less often, refresh always retries, prompts stop for good', async () => {
  let calls = 0;
  const fail = async () => { calls++; throw new Error(); };
  for (let i = 0; i < 6; i++) await s.guarded('y', 'bin', '', false, fail);
  assert.equal(calls, 2);
  await s.guarded('y', 'bin', '', true, fail);
  assert.equal(calls, 3);
  assert.ok(s.backoff(50) === 6 * 3600000);
  assert.equal(s.parseAgy('Sure, here is', now).error, 'blocked');
  assert.equal(s.claudeUsedModel('Sure, here is'), true);
  await s.guarded('z', 'bin', '', true, async () => ({ id: 'z', error: 'blocked' }));
  assert.equal((await s.guarded('z', 'bin', '', true, async () => { throw new Error('must not run'); })).error, 'blocked');
});
