// 解いた感触が似すぎている問題をまとめる(2026年12月の2回目の整理。一度だけ使う)。kind.js の分類を使う。
//  1. 同じ手数で feel(詰め上がり・初手・手筋・持ち駒・盤上の攻め駒の種類)がまったく同じ問題は、代表1問だけ残す
//  2. feelLoose(詰め上がり・初手・手筋)が同じ問題は、手数ごとに CAP 問までにする。玉の位置がちがうものを先に残す
// 消した問題の番号は alias.js で残した問題へ案内する(古いリンクと解いた記録の引き継ぎ)。
// usage: node tools/variety/tidy2.js [CAP] [--write]
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const F = require('./feat.js'), K = require('./kind.js');
global.window = {}; require(path.join(ROOT, 'puzzles.js')); const P = window.PUZZLES;
const CAP = +(process.argv.find(a => /^\d+$/.test(a)) || 10);
const RARE_T = new Set(['合駒', '中合', '移動合', '打ち歩詰め回避', '空き王手', '両王手', '不成', '遠打', '都詰め', '焦点の捨て駒']);
const RARE_Z = new Set(['中段', '入玉形', '端', '上部']);
const num = p => +p.id.split('-')[1];
const items = P.map(p => { const k = K.kinds(p); return { p, k, feel: K.feel(p, k), loose: K.feelLoose(p, k),
  pri: k.tesuji.filter(t => RARE_T.has(t)).length * 2 + (RARE_Z.has(k.zone) ? 1 : 0) }; });
items.sort((a, b) => b.pri - a.pri || a.p.plies - b.p.plies || num(a.p) - num(b.p));
const alias = {}, stat = {}; const st = pl => (stat[pl] = stat[pl] || { before: 0, sameFeel: 0, capped: 0 });
items.forEach(i => st(i.p.plies).before++);
// 1. 同じ feel
const byFeel = new Map(); const kept1 = [];
for (const it of items) { const to = byFeel.get(it.feel); if (to) { alias[it.p.id] = to.p.id; st(it.p.plies).sameFeel++; continue; } byFeel.set(it.feel, it); kept1.push(it); }
// 2. feelLoose ごとに CAP 問まで
const byLoose = new Map(); kept1.forEach(it => { const a = byLoose.get(it.loose) || []; a.push(it); byLoose.set(it.loose, a); });
const keep = [];
for (const arr of byLoose.values()) {
  if (arr.length <= CAP) { keep.push(...arr); continue; }
  const sel = [], zones = new Set(), heroes = new Set();
  for (const it of arr) if (sel.length < CAP && !zones.has(it.k.zone)) { zones.add(it.k.zone); sel.push(it); it.sel = 1; }
  for (const it of arr) if (sel.length < CAP && !it.sel && !heroes.has(it.k.hand + it.k.att)) { heroes.add(it.k.hand + it.k.att); sel.push(it); it.sel = 1; }
  for (const it of arr) if (sel.length < CAP && !it.sel) { sel.push(it); it.sel = 1; }
  keep.push(...sel);
  const rels = sel.map(s => F.rel(s.p));
  for (const it of arr) { if (it.sel) continue; const r = F.rel(it.p); let best = 0, bd = 1e9;
    sel.forEach((s, j) => { const d = F.boardDist(r, rels[j]) + (s.k.zone === it.k.zone ? 0 : 5); if (d < bd) { bd = d; best = j; } });
    alias[it.p.id] = sel[best].p.id; st(it.p.plies).capped++; }
}
for (const pl of Object.keys(stat)) stat[pl].after = keep.filter(i => i.p.plies === +pl).length;
console.log(stat); console.log('total', P.length, '->', keep.length, 'removed', Object.keys(alias).length);
if (process.argv.includes('--write')) {
  const out = keep.map(i => i.p).sort((a, b) => a.plies - b.plies || num(a) - num(b));
  const src = fs.readFileSync(path.join(ROOT, 'puzzles.js'), 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
  fs.writeFileSync(path.join(ROOT, 'puzzles.js'), head + 'window.PUZZLES = [\n' + out.map(p => JSON.stringify(p)).join(',\n') + '\n];\n');
  const ap = path.join(ROOT, 'alias.js'); let old = {}; if (fs.existsSync(ap)) { global.window = {}; require(ap); old = window.PUZZLE_ALIAS || {}; }
  // 前の整理で今回消した問題を案内先にしていた番号も、新しい代表へつなぎ直す
  const all = Object.assign({}, old, alias); for (const k of Object.keys(all)) { let t = all[k], n = 0; while (all[t] && n++ < 20) t = all[t]; all[k] = t; }
  const ids = new Set(out.map(p => p.id)); const bad = Object.entries(all).filter(([k, v]) => !ids.has(v));
  if (bad.length) { console.error('案内先がない', bad.slice(0, 5)); process.exit(1); }
  fs.writeFileSync(ap, '/* 整理して消した問題の番号 → 残した似た問題の番号。古いリンク(#m3-12 など)と解いた記録をこちらへ案内する(app.js)。\n   毎日の自動追加(tools/daily/add.js)は、ここにある番号も使わない。 */\nwindow.PUZZLE_ALIAS = ' + JSON.stringify(all) + ';\n');
  console.log('written');
}
