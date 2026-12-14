// 今の問題を kind.js で分類して数える。usage: node tools/variety/stats.js [cache.json]
// 出力: 手数ごとの 詰め上がり・手筋・初手・主役の駒・玉の位置 の数と、同じ感触(feel)の問題がいくつあるか
const fs = require('fs'), path = require('path');
const K = require('./kind.js');
global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const P = window.PUZZLES; const cache = {};
const tab = {}; const inc = (pl, cat, key) => { const a = (tab[pl] = tab[pl] || {}); const b = (a[cat] = a[cat] || {}); b[key] = (b[key] || 0) + 1; };
const feels = {}, loose = {};
for (const p of P) {
  const k = K.kinds(p); if (!k) { console.error('replay ng', p.id); continue; } cache[p.id] = k;
  for (const pl of [p.plies, 'all']) {
    inc(pl, '詰め上がり', k.finish); inc(pl, '初手', k.first.slice(0, 1)); inc(pl, '主役', k.hero); inc(pl, '玉の位置', k.zone);
    if (!k.tesuji.length) inc(pl, '手筋', '(なし)'); k.tesuji.forEach(t => inc(pl, '手筋', t));
  }
  const f = K.feel(p, k); (feels[f] = feels[f] || []).push(p.id); const l = K.feelLoose(p, k); (loose[l] = loose[l] || []).push(p.id);
}
const show = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', ');
for (const pl of Object.keys(tab)) { console.log('== ' + pl); for (const c of Object.keys(tab[pl])) console.log(' ' + c + ': ' + show(tab[pl][c])); }
const dup = Object.values(feels).filter(a => a.length > 1); console.log('feel groups', Object.keys(feels).length, 'with dup', dup.length, 'extra', dup.reduce((a, b) => a + b.length - 1, 0));
const top = Object.entries(loose).sort((a, b) => b[1].length - a[1].length).slice(0, 25); console.log('loose top'); top.forEach(([k, v]) => console.log('  ' + v.length + ' ' + k));
console.log('loose groups', Object.keys(loose).length);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(cache));
