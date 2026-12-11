/*
 * 詰将棋エンジン
 * - 盤面: Int8Array(81)。index = row*9 + col。row 0 = 一段目、col 0 = 9筋
 * - 駒: 正 = 攻方(先手, 上に進む)、負 = 玉方(後手, 下に進む)
 * - 駒種: 1歩 2香 3桂 4銀 5金 6角 7飛 8玉 / 成り: 9と 10成香 11成桂 12成銀 14馬 15龍
 * - 手番 pos.turn: 1 = 攻方, -1 = 玉方
 * - 持ち駒 pos.hand[0] = 攻方, pos.hand[1] = 玉方 (玉方は「残り全部」)
 */
(function (root) {
  'use strict';

  var PROMO = { 1: 9, 2: 10, 3: 11, 4: 12, 6: 14, 7: 15 };
  var UNPROMO = { 9: 1, 10: 2, 11: 3, 12: 4, 14: 6, 15: 7 };
  var TOTALS = [0, 18, 4, 4, 4, 4, 2, 2];
  var GOLD = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]];
  var DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  var STEPS = {
    1: [[-1, 0]],
    3: [[-2, -1], [-2, 1]],
    4: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 1]],
    5: GOLD, 9: GOLD, 10: GOLD, 11: GOLD, 12: GOLD,
    8: DIAG.concat(ORTH),
    14: ORTH,
    15: DIAG
  };
  var SLIDES = { 2: [[-1, 0]], 6: DIAG, 7: ORTH, 14: DIAG, 15: ORTH };

  var PN = { 1: '歩', 2: '香', 3: '桂', 4: '銀', 5: '金', 6: '角', 7: '飛', 8: '玉',
    9: 'と', 10: '成香', 11: '成桂', 12: '成銀', 14: '馬', 15: '龍' };
  var FW = ['０', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
  var KJ = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  var LET = { P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7, K: 8 };
  var LETTER = ['', 'P', 'L', 'N', 'S', 'G', 'B', 'R', 'K'];

  function far(side, row) { return side === 1 ? row : 8 - row; }

  /* 駒の利き(移動先)。味方駒の上には行けない。敵駒は取れる */
  function targetsOf(board, sq, piece) {
    var side = piece > 0 ? 1 : -1, t = piece > 0 ? piece : -piece;
    var r = (sq / 9) | 0, c = sq % 9, out = [], i, d, nr, nc, ns, q;
    var steps = STEPS[t];
    if (steps) {
      for (i = 0; i < steps.length; i++) {
        d = steps[i]; nr = r + d[0] * side; nc = c + d[1];
        if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
        ns = nr * 9 + nc; q = board[ns];
        if (q * side > 0) continue;
        out.push(ns);
      }
    }
    var sl = SLIDES[t];
    if (sl) {
      for (i = 0; i < sl.length; i++) {
        d = sl[i]; nr = r + d[0] * side; nc = c + d[1];
        while (nr >= 0 && nr <= 8 && nc >= 0 && nc <= 8) {
          ns = nr * 9 + nc; q = board[ns];
          if (q * side > 0) break;
          out.push(ns);
          if (q !== 0) break;
          nr += d[0] * side; nc += d[1];
        }
      }
    }
    return out;
  }

  function kingSq(board) {
    for (var s = 0; s < 81; s++) if (board[s] === -8) return s;
    return -1;
  }

  function attackedByAtt(board, sq) {
    for (var s = 0; s < 81; s++) {
      var pc = board[s];
      if (pc > 0 && targetsOf(board, s, pc).indexOf(sq) >= 0) return true;
    }
    return false;
  }

  /* 駒の動かし方として正しい手(王手かどうか・玉の安全は見ない) */
  function pseudoMoves(pos, dropSquares) {
    var side = pos.turn, board = pos.board, hand = pos.hand[side === 1 ? 0 : 1], mvs = [];
    var s, i, d;
    for (s = 0; s < 81; s++) {
      var pc = board[s];
      if (pc * side <= 0) continue;
      var t = pc > 0 ? pc : -pc;
      var tg = targetsOf(board, s, pc);
      var fr = far(side, (s / 9) | 0);
      for (i = 0; i < tg.length; i++) {
        var to = tg[i], tr = far(side, (to / 9) | 0);
        var canP = !!PROMO[t] && (fr <= 2 || tr <= 2);
        var must = ((t === 1 || t === 2) && tr === 0) || (t === 3 && tr <= 1);
        if (canP) mvs.push({ from: s, to: to, drop: 0, promote: true });
        if (!must) mvs.push({ from: s, to: to, drop: 0, promote: false });
      }
    }
    for (d = 1; d <= 7; d++) {
      if (!hand[d]) continue;
      var list = dropSquares;
      var n = list ? list.length : 81;
      for (i = 0; i < n; i++) {
        var s2 = list ? list[i] : i;
        if (board[s2] !== 0) continue;
        var r = far(side, (s2 / 9) | 0);
        if ((d === 1 || d === 2) && r === 0) continue;
        if (d === 3 && r <= 1) continue;
        if (d === 1) {
          var c = s2 % 9, dup = false;
          for (var rr = 0; rr < 9; rr++) if (board[rr * 9 + c] === side) { dup = true; break; }
          if (dup) continue;
        }
        mvs.push({ from: -1, to: s2, drop: d, promote: false });
      }
    }
    return mvs;
  }

  function applyMove(pos, mv) {
    var board = pos.board.slice();
    var hand = [pos.hand[0].slice(), pos.hand[1].slice()];
    var side = pos.turn, h = hand[side === 1 ? 0 : 1];
    if (mv.drop) {
      h[mv.drop]--;
      board[mv.to] = side * mv.drop;
    } else {
      var pc = board[mv.from], cap = board[mv.to];
      if (cap !== 0) {
        var ct = cap > 0 ? cap : -cap;
        if (ct > 8) ct = UNPROMO[ct];
        if (ct !== 8) h[ct]++;
      }
      board[mv.from] = 0;
      if (mv.promote) pc = side * PROMO[pc > 0 ? pc : -pc];
      board[mv.to] = pc;
    }
    return { board: board, hand: hand, turn: -side };
  }

  function givesCheck(posAfter) {
    var k = kingSq(posAfter.board);
    return k >= 0 && attackedByAtt(posAfter.board, k);
  }

  /* 攻方の合法手 = 王手になる手。打ち歩詰めは除く */
  function legalAttacker(pos) {
    var board = pos.board, ksq = kingSq(board), out = [];
    if (ksq < 0) return out;
    var mvs = pseudoMoves(pos);
    for (var i = 0; i < mvs.length; i++) {
      var m = mvs[i], np;
      if (m.drop) {
        board[m.to] = m.drop;
        var tg = targetsOf(board, m.to, m.drop);
        board[m.to] = 0;
        if (tg.indexOf(ksq) < 0) continue;
        np = applyMove(pos, m);
        if (m.drop === 1 && legalDefender(np).length === 0) continue; // 打ち歩詰め
      } else {
        np = applyMove(pos, m);
        if (!attackedByAtt(np.board, ksq)) continue;
      }
      out.push(m);
    }
    return out;
  }

  /* 玉方の合法手(玉が取られない手)。合駒は王手の線上にだけ打てる */
  function legalDefender(pos) {
    var board = pos.board, ksq = kingSq(board), out = [];
    if (ksq < 0) return out;
    var kr = (ksq / 9) | 0, kc = ksq % 9, nCheck = 0, between = [];
    for (var s = 0; s < 81; s++) {
      var pc = board[s];
      if (pc <= 0) continue;
      if (targetsOf(board, s, pc).indexOf(ksq) >= 0) {
        nCheck++;
        var sr = (s / 9) | 0, sc = s % 9, dr = kr - sr, dc = kc - sc;
        var ad = Math.max(Math.abs(dr), Math.abs(dc));
        if (ad >= 2 && (dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc))) {
          var ur = dr > 0 ? 1 : dr < 0 ? -1 : 0, uc = dc > 0 ? 1 : dc < 0 ? -1 : 0;
          for (var i = 1; i < ad; i++) between.push((sr + ur * i) * 9 + sc + uc * i);
        }
      }
    }
    var dropSq = nCheck === 0 ? null : (nCheck >= 2 ? [] : between);
    var mvs = pseudoMoves(pos, dropSq);
    for (var j = 0; j < mvs.length; j++) {
      var m = mvs[j];
      var np = applyMove(pos, m);
      var k2 = m.from === ksq ? m.to : ksq;
      if (!attackedByAtt(np.board, k2)) out.push(m);
    }
    return out;
  }

  /* 攻方が王手をかけた直後(npは玉方番)、あと kAfter 回の攻方の手で詰むか */
  function mateAfter(np, kAfter) {
    var dm = legalDefender(np);
    if (dm.length === 0) return true;
    if (kAfter <= 0) return false;
    for (var i = 0; i < dm.length; i++) {
      if (!attackerCanMate(applyMove(np, dm[i]), kAfter)) return false;
    }
    return true;
  }

  /* 作問ツール用: 置換表と探索量の上限(ブラウザでは使わない) */
  var TT = null, budget = Infinity, nodes = 0;
  function setSearch(opts) { TT = opts && opts.tt ? new Map() : null; budget = (opts && opts.budget) || Infinity; nodes = 0; }
  function posKey(pos) {
    var a = pos.board, h = pos.hand[0], s = '';
    for (var i = 0; i < 81; i++) s += String.fromCharCode(a[i] + 10);
    for (var t = 1; t <= 7; t++) s += h[t];
    return s;
  }

  /* 攻方番の局面で、k手以内(攻方の手数)に必ず詰むか */
  function attackerCanMate(pos, k) {
    if (k <= 0) return false;
    if (++nodes > budget) throw new Error('BUDGET');
    var key, ent;
    if (TT) {
      key = posKey(pos); ent = TT.get(key);
      if (ent) { if (k >= ent.win) return true; if (k <= ent.lose) return false; }
    }
    var mvs = legalAttacker(pos), res = false;
    for (var i = 0; i < mvs.length; i++) {
      if (mateAfter(applyMove(pos, mvs[i]), k - 1)) { res = true; break; }
    }
    if (TT) {
      if (!ent) { ent = { win: 99, lose: 0 }; TT.set(key, ent); }
      if (res) { if (k < ent.win) ent.win = k; } else if (k > ent.lose) ent.lose = k;
    }
    return res;
  }

  function mateLength(pos, maxK) {
    for (var k = 1; k <= maxK; k++) if (attackerCanMate(pos, k)) return k;
    return 0;
  }

  /* k手以内に詰む攻方の手を全部返す */
  function winningMoves(pos, k) {
    var mvs = legalAttacker(pos), out = [];
    for (var i = 0; i < mvs.length; i++) {
      if (mateAfter(applyMove(pos, mvs[i]), k - 1)) out.push(mvs[i]);
    }
    return out;
  }

  /* 玉方の最善(最長抵抗)。同じ長さなら駒打ちより動かす手を優先 */
  function bestDefense(np, kAfter) {
    var dm = legalDefender(np), best = null;
    for (var i = 0; i < dm.length; i++) {
      var len = mateLength(applyMove(np, dm[i]), kAfter);
      if (len === 0) len = 99;
      var score = len * 10 + (dm[i].drop ? 0 : 1);
      if (!best || score > best.score) best = { mv: dm[i], len: len, score: score };
    }
    return best;
  }

  function sqText(sq) { return FW[9 - (sq % 9)] + KJ[((sq / 9) | 0) + 1]; }

  function moveText(pos, mv) {
    var mark = pos.turn === 1 ? '▲' : '△';
    if (mv.drop) return mark + sqText(mv.to) + PN[mv.drop] + '打';
    var pc = pos.board[mv.from]; pc = pc < 0 ? -pc : pc;
    return mark + sqText(mv.to) + PN[pc] + (mv.promote ? '成' : '') + '(' + sqText(mv.from) + ')';
  }

  /* 正解手順(攻方は最短、玉方は最長抵抗) */
  function principalVariation(pos, k) {
    var line = [], cur = pos, kk = mateLength(pos, k);
    while (kk >= 1) {
      var wins = winningMoves(cur, kk), am = null, i;
      for (i = 0; i < wins.length; i++) {
        var l1 = mateLength(cur, kk); // 最短手数
        if (mateAfter(applyMove(cur, wins[i]), l1 - 1)) { am = wins[i]; kk = l1; break; }
      }
      if (!am) am = wins[0];
      line.push({ side: 1, mv: am, text: moveText(cur, am) });
      var np = applyMove(cur, am);
      var dm = legalDefender(np);
      if (dm.length === 0) break;
      var bd = bestDefense(np, kk - 1);
      line.push({ side: -1, mv: bd.mv, text: moveText(np, bd.mv) });
      cur = applyMove(np, bd.mv);
      kk = kk - 1;
    }
    return line;
  }

  /* ---- SFEN風の入出力 ---- */
  function computeRemaining(pos) {
    var cnt = [0, 0, 0, 0, 0, 0, 0, 0], i, t;
    for (i = 0; i < 81; i++) {
      t = pos.board[i] < 0 ? -pos.board[i] : pos.board[i];
      if (!t) continue;
      if (t > 8) t = UNPROMO[t];
      if (t <= 7) cnt[t]++;
    }
    for (t = 1; t <= 7; t++) {
      cnt[t] += pos.hand[0][t];
      pos.hand[1][t] = Math.max(0, TOTALS[t] - cnt[t]);
    }
    return pos;
  }

  function fromSfen(str) {
    var parts = str.trim().split(/\s+/), rows = parts[0].split('/');
    var board = new Int8Array(81), r, i;
    for (r = 0; r < 9; r++) {
      var c = 0, promo = false, row = rows[r];
      for (i = 0; i < row.length; i++) {
        var ch = row[i];
        if (ch >= '1' && ch <= '9') { c += +ch; continue; }
        if (ch === '+') { promo = true; continue; }
        var up = ch === ch.toUpperCase(), t = LET[ch.toUpperCase()];
        if (promo) { t = PROMO[t]; promo = false; }
        board[r * 9 + c] = (up ? 1 : -1) * t;
        c++;
      }
    }
    var pos = { board: board, hand: [new Int8Array(8), new Int8Array(8)], turn: 1 };
    var hs = parts[1] || '-';
    if (hs !== '-') {
      var m, re = /(\d*)([PLNSGBR])/g;
      while ((m = re.exec(hs))) pos.hand[0][LET[m[2]]] += m[1] ? +m[1] : 1;
    }
    return computeRemaining(pos);
  }

  function toSfen(pos) {
    var rows = [], r, c;
    for (r = 0; r < 9; r++) {
      var s = '', empty = 0;
      for (c = 0; c < 9; c++) {
        var pc = pos.board[r * 9 + c];
        if (pc === 0) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        var t = pc > 0 ? pc : -pc, pro = t > 8 && t !== 8;
        if (pro) t = UNPROMO[t];
        var l = LETTER[t];
        s += (pro ? '+' : '') + (pc > 0 ? l : l.toLowerCase());
      }
      if (empty) s += empty;
      rows.push(s);
    }
    var hs = '';
    for (var t2 = 7; t2 >= 1; t2--) {
      var n = pos.hand[0][t2];
      if (n) hs += (n > 1 ? n : '') + LETTER[t2];
    }
    return rows.join('/') + ' ' + (hs || '-');
  }

  var api = {
    PN: PN, FW: FW, KJ: KJ, PROMO: PROMO, UNPROMO: UNPROMO, TOTALS: TOTALS,
    targetsOf: targetsOf, kingSq: kingSq, attackedByAtt: attackedByAtt,
    pseudoMoves: pseudoMoves, applyMove: applyMove, givesCheck: givesCheck,
    legalAttacker: legalAttacker, legalDefender: legalDefender,
    mateAfter: mateAfter, attackerCanMate: attackerCanMate, mateLength: mateLength,
    winningMoves: winningMoves, bestDefense: bestDefense, principalVariation: principalVariation,
    moveText: moveText, sqText: sqText, fromSfen: fromSfen, toSfen: toSfen,
    computeRemaining: computeRemaining
  };
  api.setSearch = setSearch;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Shogi = api;
})(typeof window !== 'undefined' ? window : globalThis);
