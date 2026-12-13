// 毎日の自動追加: verify.js を通った候補から手数ごとに決まった数だけ選び、puzzles.js に足す。
// usage: node add.js YYYY-MM-DD ok.jsonl ...
// 選び方は一括追加(mergeT.js)と同じ: 盤面チェック(sanity)、出題時の探索が速い(tA,tD<=1500ms, tH<=8000ms)、
//   既存の問題から3マス未満の違い(左右反転を含む)は除く、玉方の同じ長さの応手が少なく駒の少ない順。
// 足した問題には added に日付(日本時間)を入れる。サイトはこの日付で「今日の新作」を出す。
// どこかでおかしいところが見つかったら puzzles.js は書き換えずに 1 で終わる。足せる問題がなければ 3 で終わる。
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = path.join(ROOT, 'puzzles.js');
const E = require(path.join(ROOT, 'shogi.js')); const check = require('./sanity.js');
global.window = {}; require(OUT); const EX = window.PUZZLES;
const QUOTA = { 1: 2, 3: 2, 5: 2, 7: 2, 9: 1, 11: 1, 13: 1, 15: 1 };
const date = process.argv[2]; if (!/^\d{4}-\d\d-\d\d$/.test(date || '')) { console.error('日付がおかしい', date); process.exit(1); }
if (EX.some(p => p.added === date)) { console.error(date + ' の分はもう足してある'); process.exit(3); }
const bo = s => { const p = E.fromSfen(s); return { b: Array.from(p.board), h: Array.from(p.hand[0]) }; };
const mir = x => { const b = new Array(81); for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) b[r * 9 + c] = x.b[r * 9 + 8 - c]; return { b, h: x.h }; };
const dist = (a, b) => { let d = 0; for (let i = 0; i < 81; i++) if (a.b[i] !== b.b[i]) { d++; if (d >= 3) return d; } for (let t = 1; t <= 7; t++) d += Math.abs(a.h[t] - b.h[t]); return d; };
const kkey = x => { const k = x.b.indexOf(-8); const r = (k / 9) | 0, c = k % 9; return r * 9 + Math.min(c, 8 - c); };
const pools = {}; const add = x => { const k = kkey(x); (pools[k] = pools[k] || []).push(x); };
const near = x => { const xm = mir(x); for (const y of pools[kkey(x)] || []) if (dist(x, y) < 3 || dist(xm, y) < 3) return true; return false; };
EX.forEach(p => add(bo(p.sfen)));
const exSf = new Set(EX.map(p => p.sfen)); const maxId = {}; EX.forEach(p => { const n = +p.id.split('-')[1]; maxId[p.plies] = Math.max(maxId[p.plies] || 0, n); });
const cand = []; for (const f of process.argv.slice(3)) if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean)) { try { cand.push(JSON.parse(l)); } catch (e) { } }
const ok = cand.filter(o => QUOTA[o.plies] && o.tA <= 1500 && o.tD <= 1500 && o.tH <= 8000 && !exSf.has(o.sfen))
  .map(o => ({ ...o, q: (o.ties || 0) + 0.6 * o.npc })).sort((a, b) => a.plies - b.plies || a.q - b.q);
const cnt = {}, out = [];
for (const o of ok) {
  if ((cnt[o.plies] || 0) >= QUOTA[o.plies]) continue;
  if (check(o.sfen).length) continue;
  const x = bo(o.sfen); if (near(x)) continue;
  if (o.solution.split(' ').length !== o.plies || (o.k >= 5 && (!o.line || o.line.length !== o.plies))) continue;
  add(x); cnt[o.plies] = (cnt[o.plies] || 0) + 1;
  const id = 'm' + o.plies + '-' + (maxId[o.plies] = (maxId[o.plies] || 0) + 1);
  const p = { id, plies: o.plies, k: o.k, sfen: o.sfen, solution: o.solution }; if (o.k >= 5) p.line = o.line;
  p.added = date; out.push(p);
}
console.error('候補', cand.length, '条件内', ok.length, '追加', JSON.stringify(cnt));
if (!out.length) process.exit(3);
const all = EX.concat(out); all.sort((a, b) => a.plies - b.plies || (+a.id.split('-')[1]) - (+b.id.split('-')[1]));
// 書く前に全体をもう一度確かめる
const ids = new Set(); let bad = 0;
for (const p of all) { if (ids.has(p.id)) { bad++; console.error('同じ番号', p.id); } ids.add(p.id); const e = check(p.sfen); if (e.length) { bad++; console.error('盤面', p.id, e.join(',')); } }
if (bad || all.length !== EX.length + out.length) { console.error('おかしいので足さない'); process.exit(1); }
const src = fs.readFileSync(OUT, 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
const text = head + 'window.PUZZLES = [\n' + all.map(p => JSON.stringify(p)).join(',\n') + '\n];\n';
global.window = {}; new Function('window', text)(global.window); if (window.PUZZLES.length !== all.length) { console.error('書き出しの確認に失敗'); process.exit(1); }
fs.writeFileSync(OUT, text);
console.log(out.map(p => p.id).join(' '));
