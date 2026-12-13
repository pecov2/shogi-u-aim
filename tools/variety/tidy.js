// 似ている問題を整理する(一度だけ使う)。各グループで代表1問を残し、消した問題の番号は alias.js で代表へ案内する。
// usage: node tools/variety/tidy.js [--write]
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const F = require('./feat.js');
global.window = {}; require(path.join(ROOT, 'puzzles.js')); const P = window.PUZZLES;
const RARE_T = new Set(['合駒', '打ち歩詰め回避', '空き王手', '両王手', '不成']), RARE_Z = new Set(['中段', '入玉形', '端']);
const num = p => +p.id.split('-')[1];
const items = P.map(p => { const f = F.features(p); const i = F.info(p); i.p = p;
  i.pri = (f.tesuji.some(t => RARE_T.has(t)) ? 2 : 0) + (RARE_Z.has(f.zone) ? 1 : 0); return i; });
const byPl = {}; items.forEach(i => (byPl[i.plies] = byPl[i.plies] || []).push(i));
const keep = [], alias = {}; const stat = {};
for (const pl of Object.keys(byPl)) {
  const arr = byPl[pl].sort((a, b) => b.pri - a.pri || num(a.p) - num(b.p));
  const kept = [], bySig = new Map(); let dSig = 0, dBoard = 0, dSuf = 0;
  for (const it of arr) {
    let to = bySig.get(it.sig) || (it.suf && bySig.get(it.suf)), why = bySig.get(it.sig) ? 'sig' : 'suf';
    if (!to) { why = 'board'; let best = 99;
      for (const k of kept) { const d = F.boardDist(it.rel, k.rel); if (d <= F.limit(it.rel, k.rel) && d < best) { best = d; to = k; } } }
    if (to) { alias[it.id] = to.id; if (why === 'sig') dSig++; else if (why === 'suf') dSuf++; else dBoard++; continue; }
    kept.push(it); bySig.set(it.sig, it); if (it.suf) bySig.set(it.suf, it);
  }
  stat[pl] = { before: arr.length, after: kept.length, sameLine: dSig, sameEnding: dSuf, nearBoard: dBoard };
  keep.push(...kept.map(k => k.p));
}
console.log(stat); console.log('total', P.length, '->', keep.length, 'removed', Object.keys(alias).length);
if (process.argv.includes('--write')) {
  keep.sort((a, b) => a.plies - b.plies || num(a) - num(b));
  const src = fs.readFileSync(path.join(ROOT, 'puzzles.js'), 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
  fs.writeFileSync(path.join(ROOT, 'puzzles.js'), head + 'window.PUZZLES = [\n' + keep.map(p => JSON.stringify(p)).join(',\n') + '\n];\n');
  const ap = path.join(ROOT, 'alias.js'); let old = {}; if (fs.existsSync(ap)) { global.window = {}; require(ap); old = window.PUZZLE_ALIAS || {}; }
  // 消した問題を案内先にしていた古い案内も、新しい代表へつなぎ直す
  const all = Object.assign({}, old, alias); for (const k of Object.keys(all)) { let t = all[k], n = 0; while (all[t] && n++ < 20) t = all[t]; all[k] = t; }
  fs.writeFileSync(ap, '/* 整理して消した問題の番号 → 残した似た問題の番号。古いリンク(#m3-12 など)と解いた記録をこちらへ案内する(app.js)。\n   毎日の自動追加(tools/daily/add.js)は、ここにある番号も使わない。 */\nwindow.PUZZLE_ALIAS = ' + JSON.stringify(all) + ';\n');
  console.log('written');
}
