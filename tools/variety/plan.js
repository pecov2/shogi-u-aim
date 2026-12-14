// 毎朝の自動追加で、いま少ない玉の位置と手筋を選ぶ(kind.js の分類で、三手〜七手詰を数える)。
// 出力: "zone want"(tools/variety/gen3.c の引数の番号)。隅は少なくないので選ばない
const path = require('path'); const K = require('./kind.js');
global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const ZN = { '中段': 1, '入玉形': 2, '端': 3, '一段目': 4, '上部': 5 };
const TB = { '合駒': 1, '空き王手': 2, '両王手': 4, '不成': 8, '打ち歩詰め回避': 16, '中合': 32, '移動合': 64, '遠打': 128, '焦点の捨て駒': 256, '都詰め': 1024 };
const zc = {}, tc = {}; Object.keys(ZN).forEach(k => zc[k] = 0); Object.keys(TB).forEach(k => tc[k] = 0);
for (const p of window.PUZZLES) { if (p.plies < 3 || p.plies > 7) continue; const k = K.kinds(p); if (!k) continue; if (k.zone in zc) zc[k.zone]++; k.tesuji.forEach(t => { if (t in tc) tc[t]++; }); }
// 毎日同じにならないよう、少ない方から3つ(手筋は4つ)のうち日付で回す
const pick = (o, d, n) => { const ks = Object.keys(o).sort((a, b) => o[a] - o[b]).slice(0, n); return ks[d % ks.length]; };
const d = Math.floor(Date.now() / 86400000);
console.log(ZN[pick(zc, d, 3)] + ' ' + TB[pick(tc, d + 1, 4)]);
