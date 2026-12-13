// gen2 の元になる局面を作る。玉を指定の場所に置き、まわりに攻め駒・守り駒を少し置いた局面と、
// 同じ場所に玉がある既存の問題を混ぜて出す。usage: node seeds2.js zone count > file
const path = require('path'); const E = require(path.join(__dirname, '..', '..', 'shogi.js')); const F = require('./feat.js');
const ZN = { 1: '中段', 2: '入玉形', 3: '端', 4: '一段目', 5: '上部', 6: '隅', 0: null };
const zone = +process.argv[2], n = +process.argv[3];
const inZ = (r, c) => { const ce = Math.min(c, 8 - c);
  const z = r >= 6 ? 2 : (r <= 1 && ce <= 1) ? 6 : ce === 0 ? 3 : r === 0 ? 4 : r <= 2 ? 5 : 1; return zone === 0 || z === zone; };
const R = k => Math.floor(Math.random() * k);
const AT = [7, 6, 5, 5, 4, 4, 3, 2, 1, 15, 14, 9, 12, 7, 6]; const DT = [1, 4, 5, 3, 2, 6, 7, 1, 5];
const out = [];
global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const ex = window.PUZZLES.filter(p => { const f = F.features(p); return f && (zone === 0 || f.zone === ZN[zone]); }).map(p => p.sfen);
for (let i = ex.length - 1; i > 0; i--) { const j = R(i + 1); [ex[i], ex[j]] = [ex[j], ex[i]]; }
out.push(...ex.slice(0, Math.floor(n / 3)));
let guard = 0;
while (out.length < n && guard++ < n * 200) {
  const b = new Int8Array(81); let kr, kc; do { kr = R(9); kc = R(9); } while (!inZ(kr, kc)); b[kr * 9 + kc] = -8;
  const put = (v, d) => { for (let t = 0; t < 20; t++) { const r = kr + R(2 * d + 1) - d, c = kc + R(2 * d + 1) - d; if (r < 0 || r > 8 || c < 0 || c > 8 || b[r * 9 + c]) continue; b[r * 9 + c] = v; return; } };
  const na = 1 + R(3), nd = R(3); for (let i = 0; i < na; i++) put(AT[R(AT.length)], 3); for (let i = 0; i < nd; i++) put(-DT[R(DT.length)], 1);
  const hand = new Int8Array(8); const nh = 1 + R(2); for (let i = 0; i < nh; i++) hand[[5, 5, 4, 7, 6, 3, 2, 1][R(8)]]++;
  const pos = E.computeRemaining({ board: b, hand: [hand, new Int8Array(8)], turn: 1 });
  let sf; try { sf = E.toSfen(pos); } catch (e) { continue; }
  if (E.givesCheck(pos)) continue; out.push(sf);
}
console.log(out.join('\n'));
