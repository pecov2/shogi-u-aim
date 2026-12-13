// 受け問題の生成器。使い方: node gen.js <seed> <秒数> <1|3>  → 標準出力に1行1問(JSON)
'use strict';
const L = require('./lib.js'), E = L.E;
const seed0 = +process.argv[2] || 1, secs = +process.argv[3] || 60, mode = +process.argv[4] || 1;
let s = seed0 >>> 0;
function rnd() { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }
function ri(n) { return (rnd() * n) | 0; }
function pick(a) { return a[ri(a.length)]; }
const BIAS = !!process.env.UKE_BIAS;
const W = 3, D = +(process.env.UKE_D || 5), B = 400000;

function randomPos() {
  const board = new Int8Array(81);
  const kr = pick([0, 0, 0, 1, 1, 2]), kc = ri(9), ksq = kr * 9 + kc;
  board[ksq] = -8;
  const near = (rad, rmax) => { for (let t = 0; t < 30; t++) { const r = kr + ri(2 * rad + 1) - rad, c = kc + ri(2 * rad + 1) - rad; if (r < 0 || r > rmax || c < 0 || c > 8) continue; const q = r * 9 + c; if (!board[q]) return q; } return -1; };
  const nd = 1 + ri(4);
  for (let i = 0; i < nd; i++) { const q = near(2, 4); if (q >= 0) board[q] = -pick([5, 5, 4, 4, 1, 1, 1, 3, 2, 6, 7, 9]); }
  const na = 2 + ri(4);
  for (let i = 0; i < na; i++) { const q = near(i < 2 ? 2 : 4, 8); if (q >= 0) board[q] = pick([1, 1, 5, 5, 4, 4, 3, 2, 6, 7, 9, 14, 15, 15, 14]); }
  const h0 = new Int8Array(8), h1 = new Int8Array(8);
  const nah = ri(3); for (let i = 0; i < nah; i++) h0[pick([1, 2, 3, 4, 5, 5, 4, 6, 7])]++;
  const ndh = ri(4); for (let i = 0; i < ndh; i++) h1[pick([1, 1, 2, 3, 3, 4, 5, 5])]++;
  return { board, hand: [h0, h1], turn: -1 };
}
// 遠くからの王手(飛・香・角・龍・馬)を作り、合駒や中合いの受けが出やすい形
function distantCheckPos() {
  const pos = randomPos(), b = pos.board, k = E.kingSq(b), kr = (k / 9) | 0, kc = k % 9;
  const dirs = [[1, 0], [0, 1], [0, -1], [1, 1], [1, -1]];
  const d = pick(dirs), diag = d[0] && d[1];
  const dist = 2 + ri(5);
  const r = kr + d[0] * dist, c = kc + d[1] * dist;
  if (r < 0 || r > 8 || c < 0 || c > 8) return pos;
  for (let i = 1; i <= dist; i++) b[(kr + d[0] * i) * 9 + kc + d[1] * i] = 0;
  b[r * 9 + c] = diag ? pick([6, 14]) : (d[1] === 0 && d[0] === 1 ? pick([2, 7, 15]) : pick([7, 15]));
  if (rnd() < 0.85) { pos.hand[1] = new Int8Array(8); const n = 1 + ri(3); for (let i = 0; i < n; i++) pos.hand[1][pick([1, 1, 2, 3, 4, 5, 5, 6])]++; }
  return pos;
}
function kind(pos, m) {
  if (m.drop) return 'drop';
  const k = E.kingSq(pos.board);
  if (m.from === k) return pos.board[m.to] > 0 ? 'kcap' : 'king';
  return pos.board[m.to] > 0 ? 'capture' : 'move';
}
function threat(pos) { // 玉方が手を指さなかったら詰むか(詰めろか)
  const ap = { board: pos.board, hand: pos.hand, turn: 1 };
  L.reset(B); try { return L.canMate(ap, W); } catch (e) { return false; }
}
// 1手受けとして使えるか。使えれば {save, n, check}
function one(pos) {
  if (L.validate(pos)) return null;
  const nc = L.checkers(pos);
  if (nc > 1) return null;
  if (!nc && !threat(pos)) return null;
  const dm = E.legalDefender(pos);
  if (dm.length < 4) return null;
  const u = L.uniqueSave(pos, W, D, B);
  if (!u) return null;
  return { save: u.save, n: u.n, check: nc === 1 };
}
const t0 = Date.now(); let tries = 0, found = 0;
while (Date.now() - t0 < secs * 1000) {
  tries++;
  const pos = (BIAS && rnd() < 0.6) ? distantCheckPos() : randomPos();
  const r = one(pos);
  if (!r) continue;
  if (BIAS) { const kd = kind(pos, r.save); if ((kd === 'capture' || kd === 'kcap') && rnd() < 0.85) continue; }
  const out = { sfen: L.toSfen(pos), check: r.check, n: r.n, kind: kind(pos, r.save), save: E.moveText(pos, r.save), mv: L.enc(r.save) };
  if (mode === 3) {
    // 正解のあと、攻方の王手のうち、玉方の逃れがひとつだけになる王手を探す
    const p1 = E.applyMove(pos, r.save);
    const acs = E.legalAttacker(p1); let best = null;
    for (const a of acs) {
      const p2 = E.applyMove(p1, a);
      if (E.legalDefender(p2).length < 3) continue;
      const u = L.uniqueSave(p2, W, D, B);
      if (!u) continue;
      // 攻めの王手のあと、正解以外の受けは詰む → いちばん選択肢が多いものを選ぶ
      if (!best || u.n > best.n) best = { a, u, p2 };
    }
    if (!best) continue;
    out.att = E.moveText(p1, best.a); out.amv = L.enc(best.a);
    out.save2 = E.moveText(best.p2, best.u.save); out.mv2 = L.enc(best.u.save); out.n2 = best.u.n; out.kind2 = kind(best.p2, best.u.save);
  }
  found++;
  process.stdout.write(JSON.stringify(out) + '\n');
}
process.stderr.write('tries ' + tries + ' found ' + found + '\n');
