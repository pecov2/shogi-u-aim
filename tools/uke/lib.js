// 受け問題の生成・検証用ライブラリ。サイトの shogi.js のルール(合法手・王手・打ち歩詰め)をそのまま使う。
// 局面は {board, hand:[攻方, 玉方], turn}。玉方の持駒は明示(残りの駒は駒箱)。
'use strict';
const path = require('path');
const E = require(process.env.SHOGI_JS || require('path').resolve(__dirname, '../../shogi.js'));

let TT = new Map(), nodes = 0, budget = Infinity;
function reset(b) { TT = new Map(); nodes = 0; budget = b || Infinity; }
function key(pos) {
  const a = pos.board; let s = '';
  for (let i = 0; i < 81; i++) s += String.fromCharCode(a[i] + 40);
  for (let t = 1; t <= 7; t++) s += pos.hand[0][t] + ',' + pos.hand[1][t] + ';';
  return s;
}
// 攻方番。k手(攻方の手数)以内に王手の連続で詰むか
function canMate(pos, k) {
  if (k <= 0) return false;
  if (++nodes > budget) throw new Error('BUDGET');
  const kk = key(pos); let ent = TT.get(kk);
  if (ent) { if (k >= ent.win) return true; if (k <= ent.lose) return false; }
  const mvs = E.legalAttacker(pos); let res = false;
  for (const m of mvs) { if (mateAfter(E.applyMove(pos, m), k - 1)) { res = true; break; } }
  if (!ent) { ent = { win: 99, lose: 0 }; TT.set(kk, ent); }
  if (res) { if (k < ent.win) ent.win = k; } else if (k > ent.lose) ent.lose = k;
  return res;
}
function mateAfter(np, kAfter) {
  const dm = E.legalDefender(np);
  if (dm.length === 0) return true;
  if (kAfter <= 0) return false;
  for (const d of dm) if (!canMate(E.applyMove(np, d), kAfter)) return false;
  return true;
}
function mateLen(pos, maxK) { for (let k = 1; k <= maxK; k++) if (canMate(pos, k)) return k; return 0; }

// SFEN: 盤 攻方持駒 玉方持駒 (持駒は大文字で書く。-は無し)
function parseHand(s) {
  const h = new Int8Array(8); if (!s || s === '-') return h;
  const LET = { P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7 }; let m; const re = /(\d*)([PLNSGBR])/g;
  while ((m = re.exec(s))) h[LET[m[2]]] += m[1] ? +m[1] : 1;
  return h;
}
function handStr(h) { const L = ['', 'P', 'L', 'N', 'S', 'G', 'B', 'R']; let s = ''; for (let t = 7; t >= 1; t--) if (h[t]) s += (h[t] > 1 ? h[t] : '') + L[t]; return s || '-'; }
function fromSfen(str) {
  const p = str.trim().split(/\s+/);
  const pos = E.fromSfen(p[0] + ' ' + (p[1] || '-'));
  pos.hand[1] = parseHand(p[2]);
  pos.turn = -1;
  return pos;
}
function toSfen(pos) { return E.toSfen(pos).split(' ')[0] + ' ' + handStr(pos.hand[0]) + ' ' + handStr(pos.hand[1]); }

// 盤面の正しさ: 玉1枚(玉方)、攻方に玉なし、駒数、二歩、行き所のない駒
function validate(pos) {
  const cnt = [0, 0, 0, 0, 0, 0, 0, 0]; let kings = 0, attKing = 0;
  for (let i = 0; i < 81; i++) {
    const pc = pos.board[i]; if (!pc) continue;
    let t = Math.abs(pc); const side = pc > 0 ? 1 : -1, r = (i / 9) | 0;
    if (t === 8) { if (side < 0) kings++; else attKing++; continue; }
    const far = side === 1 ? r : 8 - r;
    if ((t === 1 || t === 2) && far === 0) return 'dead';
    if (t === 3 && far <= 1) return 'dead';
    if (t > 8) t = E.UNPROMO[t];
    cnt[t]++;
  }
  if (kings !== 1 || attKing) return 'kings';
  for (let t = 1; t <= 7; t++) if (cnt[t] + pos.hand[0][t] + pos.hand[1][t] > E.TOTALS[t]) return 'count';
  for (const side of [1, -1]) for (let c = 0; c < 9; c++) {
    let n = 0; for (let r = 0; r < 9; r++) if (pos.board[r * 9 + c] === side) n++;
    if (n > 1) return 'nifu';
  }
  return null;
}
function inCheck(pos) { const k = E.kingSq(pos.board); return E.attackedByAtt(pos.board, k); }
function checkers(pos) {
  const k = E.kingSq(pos.board); let n = 0;
  for (let s = 0; s < 81; s++) { const pc = pos.board[s]; if (pc > 0 && E.targetsOf(pos.board, s, pc).indexOf(k) >= 0) n++; }
  return n;
}
function sameMove(a, b) { return a.to === b.to && (a.drop || 0) === (b.drop || 0) && (a.drop || a.from === b.from) && !!a.promote === !!b.promote; }
function enc(m) { return [m.drop ? -1 : m.from, m.to, m.drop || 0, m.promote ? 1 : 0]; }

// 玉方番の局面で、詰みを逃れる手を探す。W: ほかの手はこの手数以内に詰むこと。D: 正解のあと、この手数まで詰みがないこと
// 戻り値: {save, n} save は唯一の逃れ手(なければ null)。条件を外れたら null
function uniqueSave(pos, W, D, B) {
  const dm = E.legalDefender(pos); let save = null;
  // 逃れそうな手(玉の移動・駒取り)を先に調べ、逃れが2つ見つかったらすぐやめる
  const k = E.kingSq(pos.board);
  const ord = dm.map(d => [d, d.from === k ? 0 : (!d.drop && pos.board[d.to] > 0) ? 1 : d.drop ? 3 : 2]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  reset(B);
  for (const d of ord) {
    let mated;
    try { mated = canMate(E.applyMove(pos, d), W); } catch (e) { return null; }
    if (mated) continue;
    if (save) return null; // 逃れが2つ以上
    save = d;
  }
  if (!save) return null;
  reset(B);
  try { if (canMate(E.applyMove(pos, save), D)) return null; } catch (e) { return null; }
  return { save, n: dm.length };
}

module.exports = { E, reset, canMate, mateAfter, mateLen, fromSfen, toSfen, validate, inCheck, checkers, sameMove, enc, uniqueSave, key };
