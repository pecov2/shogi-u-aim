// 毎朝の自動追加で、いま一番少ない玉の位置と手筋を選ぶ。出力: "zone want"(gen2 の引数の番号)
const path = require('path'); const F = require('./feat.js');
global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const ZN = { '中段': 1, '入玉形': 2, '端': 3, '一段目': 4, '上部': 5 }, TB = { '合駒': 1, '空き王手': 2, '両王手': 4, '不成': 8, '打ち歩詰め回避': 16 };
const zc = {}, tc = {}; Object.keys(ZN).forEach(k => zc[k] = 0); Object.keys(TB).forEach(k => tc[k] = 0);
for (const p of window.PUZZLES) { if (p.plies < 3 || p.plies > 7) continue; const f = F.features(p); if (!f) continue; if (f.zone in zc) zc[f.zone]++; f.tesuji.forEach(t => { if (t in tc) tc[t]++; }); }
const minKey = o => Object.keys(o).sort((a, b) => o[a] - o[b])[0];
// 毎日同じにならないよう、少ない方から3つのうち日付で回す
const pick = (o, d) => { const ks = Object.keys(o).sort((a, b) => o[a] - o[b]).slice(0, 3); return ks[d % ks.length]; };
const d = Math.floor(Date.now() / 86400000);
console.log(ZN[pick(zc, d)] + ' ' + TB[pick(tc, d + 1)]);
