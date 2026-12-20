/*
 * AI対局のエンジン(自作)。画面(play.js)と Web Worker の両方でこのファイルを読み込む。
 * - 盤: 13段 x 11筋の枠付き配列(端は WALL)。実際のマスは 段2..10・筋1..9。
 *   画面との受け渡しは 81マスの番号(0 = 9一, 8 = 1一, 80 = 1九)と USI 形式の指し手。
 * - 駒: 正 = 先手(下から上へ進む)、負 = 後手。1歩 2香 3桂 4銀 5金 6角 7飛 8玉 9と 10成香 11成桂 12成銀 14馬 15龍
 * - 探索: 反復深化のアルファベータ(PVS・置換表・Null Move・LMR・静止探索)。評価は駒の価値・玉の囲い・攻め駒の近さ・持ち駒の脅威。
 */
(function (root) {
  'use strict';

  var W = 11, SZ = 143, WALL = 64;
  var PROMO = [0, 9, 10, 11, 12, 0, 14, 15, 0, 0, 0, 0, 0, 0, 0, 0];
  var BASE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 0, 6, 7];
  var D8 = [-12, -11, -10, -1, 1, 10, 11, 12];
  var GOLD = [-12, -11, -10, -1, 1, 11];
  var STEP = [], SLIDE = [];
  STEP[1] = [-11]; STEP[2] = []; STEP[3] = [-23, -21]; STEP[4] = [-12, -11, -10, 10, 12]; STEP[5] = GOLD;
  STEP[6] = []; STEP[7] = []; STEP[8] = D8; STEP[9] = GOLD; STEP[10] = GOLD; STEP[11] = GOLD; STEP[12] = GOLD;
  STEP[14] = [-11, -1, 1, 11]; STEP[15] = [-12, -10, 10, 12];
  SLIDE[1] = []; SLIDE[2] = [-11]; SLIDE[3] = []; SLIDE[4] = []; SLIDE[5] = []; SLIDE[6] = [-12, -10, 10, 12];
  SLIDE[7] = [-11, -1, 1, 11]; SLIDE[8] = []; SLIDE[9] = []; SLIDE[10] = []; SLIDE[11] = []; SLIDE[12] = [];
  SLIDE[14] = [-12, -10, 10, 12]; SLIDE[15] = [-11, -1, 1, 11];

  // 方向ごとに「その方向へ一歩で利く駒」「その方向へ走って利く駒」のビット
  var STEPM = [], SLIDEM = [];
  (function () {
    for (var i = 0; i < 8; i++) {
      var a = 0, b2 = 0;
      for (var t = 1; t <= 15; t++) {
        if (STEP[t] && STEP[t].indexOf(D8[i]) >= 0) a |= 1 << t;
        if (SLIDE[t] && SLIDE[t].indexOf(D8[i]) >= 0) b2 |= 1 << t;
      }
      STEPM[i] = a; SLIDEM[i] = b2;
    }
  })();

  var REAL = [], ROW = new Int8Array(SZ), COL = new Int8Array(SZ), TO81 = new Int16Array(SZ), FROM81 = new Int16Array(81);
  (function () {
    for (var i = 0; i < SZ; i++) { ROW[i] = -1; TO81[i] = -1; }
    for (var r = 0; r < 9; r++) for (var c = 0; c < 9; c++) {
      var sq = (r + 2) * W + (c + 1);
      REAL.push(sq); ROW[sq] = r; COL[sq] = c; TO81[sq] = r * 9 + c; FROM81[r * 9 + c] = sq;
    }
  })();

  /* ---------- 評価の数値 ---------- */
  var VAL = [0, 90, 250, 280, 400, 460, 620, 720, 0, 440, 440, 450, 450, 0, 850, 950];
  var HVAL = [0, 100, 270, 300, 430, 500, 690, 790];
  var ATTW = [0, 3, 4, 6, 10, 10, 7, 7, 0, 10, 10, 10, 10, 0, 13, 14];
  var ATTD = [0, 30, 20, 9, 3, 0, 0, 0, 0];
  var DEFW = [0, 5, 2, 4, 10, 12, 2, 2, 0, 8, 8, 8, 8, 0, 6, 4];
  var DEFD = [0, 26, 18, 6, 0, 0, 0, 0, 0];
  var HT = [0, 4, 8, 10, 14, 16, 18, 22];
  var KROW = [30, 24, 0, -40, -80, -110, -120, -120, -120];
  var KCOL = [-18, -8, 8, 14, 8];

  /* ---------- 局面のハッシュ ---------- */
  var seed = 0x2545F491;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; }
  var Z1 = new Int32Array(32 * SZ), Z2 = new Int32Array(32 * SZ), ZH1 = new Int32Array(2 * 8 * 20), ZH2 = new Int32Array(2 * 8 * 20);
  var i0;
  for (i0 = 0; i0 < Z1.length; i0++) { Z1[i0] = rnd(); Z2[i0] = rnd(); }
  for (i0 = 0; i0 < ZH1.length; i0++) { ZH1[i0] = rnd(); ZH2[i0] = rnd(); }
  var ZT1 = rnd(), ZT2 = rnd();
  function zi(p, sq) { return (p + 16) * SZ + sq; }
  function zh(si, t, n) { return (si * 8 + t) * 20 + n; }

  /* ---------- 局面 ---------- */
  var MAXPLY = 1024;
  function emptyPos() {
    var b = new Int8Array(SZ), i;
    for (i = 0; i < SZ; i++) b[i] = WALL;
    for (i = 0; i < 81; i++) b[REAL[i]] = 0;
    return {
      b: b, hand: [new Int8Array(8), new Int8Array(8)], turn: 1, ksq: [0, 0], h1: 0, h2: 0, mat: 0,
      sp: 0, mvS: new Int32Array(MAXPLY), capS: new Int8Array(MAXPLY), h1S: new Int32Array(MAXPLY), h2S: new Int32Array(MAXPLY),
      matS: new Int32Array(MAXPLY), hist1: new Int32Array(MAXPLY + 8), hist2: new Int32Array(MAXPLY + 8), hn: 0
    };
  }
  function rehash(pos) {
    var h1 = 0, h2 = 0, m = 0, i, sq, p, si, t;
    for (i = 0; i < 81; i++) {
      sq = REAL[i]; p = pos.b[sq];
      if (!p) continue;
      h1 ^= Z1[zi(p, sq)]; h2 ^= Z2[zi(p, sq)];
      m += p > 0 ? VAL[p] : -VAL[-p];
      if (p === 8) pos.ksq[0] = sq; else if (p === -8) pos.ksq[1] = sq;
    }
    for (si = 0; si < 2; si++) for (t = 1; t <= 7; t++) {
      h1 ^= ZH1[zh(si, t, pos.hand[si][t])]; h2 ^= ZH2[zh(si, t, pos.hand[si][t])];
      m += (si === 0 ? 1 : -1) * HVAL[t] * pos.hand[si][t];
    }
    if (pos.turn < 0) { h1 ^= ZT1; h2 ^= ZT2; }
    pos.h1 = h1; pos.h2 = h2; pos.mat = m;
  }

  var SF = { p: 1, l: 2, n: 3, s: 4, g: 5, b: 6, r: 7, k: 8 };
  var SFC = ['', 'p', 'l', 'n', 's', 'g', 'b', 'r', 'k'];
  var START = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

  function fromSfen(sfen) {
    var pos = emptyPos(), parts = sfen.trim().split(/\s+/), rows = parts[0].split('/'), r, c, i, ch, pro;
    for (r = 0; r < 9; r++) {
      c = 0; pro = false;
      for (i = 0; i < rows[r].length; i++) {
        ch = rows[r][i];
        if (ch === '+') { pro = true; continue; }
        if (ch >= '1' && ch <= '9') { c += +ch; continue; }
        var lo = ch.toLowerCase(), t = SF[lo];
        if (pro) t = PROMO[t];
        pos.b[(r + 2) * W + c + 1] = ch === lo ? -t : t;
        c++; pro = false;
      }
    }
    pos.turn = parts[1] === 'w' ? -1 : 1;
    var hs = parts[2] || '-', n = 0;
    if (hs !== '-') for (i = 0; i < hs.length; i++) {
      ch = hs[i];
      if (ch >= '0' && ch <= '9') { n = n * 10 + (+ch); continue; }
      var lo2 = ch.toLowerCase();
      pos.hand[ch === lo2 ? 1 : 0][SF[lo2]] += n || 1; n = 0;
    }
    rehash(pos);
    pos.hn = 0; pos.hist1[0] = pos.h1; pos.hist2[0] = pos.h2; pos.hn = 1;
    return pos;
  }
  function toSfen(pos, num) {
    var out = [], r, c, e, p, s = '';
    for (r = 0; r < 9; r++) {
      s = ''; e = 0;
      for (c = 0; c < 9; c++) {
        p = pos.b[(r + 2) * W + c + 1];
        if (!p) { e++; continue; }
        if (e) { s += e; e = 0; }
        var t = p > 0 ? p : -p, base = BASE[t], ch = SFC[base];
        if (t > 8) s += '+';
        s += p > 0 ? ch.toUpperCase() : ch;
      }
      if (e) s += e;
      out.push(s);
    }
    var hs = '', order = [7, 6, 5, 4, 3, 2, 1], si, k;
    for (si = 0; si < 2; si++) for (k = 0; k < 7; k++) {
      var t2 = order[k], n = pos.hand[si][t2];
      if (!n) continue;
      hs += (n > 1 ? n : '') + (si === 0 ? SFC[t2].toUpperCase() : SFC[t2]);
    }
    return out.join('/') + ' ' + (pos.turn > 0 ? 'b' : 'w') + ' ' + (hs || '-') + ' ' + (num || 1);
  }

  /* ---------- 利き ---------- */
  // sq に s 側(1 先手 / -1 後手)の駒が利いているか
  function attacked(b, sq, s) {
    var i, d, x, p, v;
    for (i = 0; i < 8; i++) {
      d = D8[i] * s; x = sq - d; p = b[x];
      if (p !== 0) {
        v = p * s;
        if (v > 0 && v < 16 && ((STEPM[i] | SLIDEM[i]) >> v & 1)) return true;
        continue;
      }
      if (!SLIDEM[i]) continue;
      x -= d;
      while ((p = b[x]) === 0) x -= d;
      v = p * s;
      if (v > 0 && v < 16 && (SLIDEM[i] >> v & 1)) return true;
    }
    p = 3 * s;
    return b[sq + 23 * s] === p || b[sq + 21 * s] === p;
  }
  function inCheck(pos) { var s = pos.turn; return attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s); }

  /* ---------- 指し手 ---------- */
  // m = from | to<<8 | promote<<16 | dropType<<17   (打つ手は from = 0)
  function mk(f, t, pr, dt) { return f | (t << 8) | (pr << 16) | (dt << 17); }
  function inZone(sq, s) { var r = ROW[sq]; return s > 0 ? r <= 2 : r >= 6; }
  function farRow(sq, s) { return s > 0 ? ROW[sq] : 8 - ROW[sq]; }

  // mode 0: 探索用(歩・角・飛は成れるなら成る手だけ) / 1: 全部(画面・検証用) / 2: 駒を取る手と歩の成り
  function gen(pos, out, mode) {
    var b = pos.b, s = pos.turn, n = 0, i, j, sq, p, t, st, sl, d, to, q;
    for (i = 0; i < 81; i++) {
      sq = REAL[i]; p = b[sq];
      if (p * s <= 0) continue;
      t = p * s;
      st = STEP[t];
      for (j = 0; j < st.length; j++) {
        to = sq + st[j] * s; q = b[to];
        if (q === WALL || q * s > 0) continue;
        n = addMv(out, n, sq, to, t, s, q, mode);
      }
      sl = SLIDE[t];
      for (j = 0; j < sl.length; j++) {
        d = sl[j] * s; to = sq + d;
        for (;;) {
          q = b[to];
          if (q === WALL || q * s > 0) break;
          n = addMv(out, n, sq, to, t, s, q, mode);
          if (q !== 0) break;
          to += d;
        }
      }
    }
    if (mode === 2) return n;
    var hand = pos.hand[s > 0 ? 0 : 1], has = 0, pawnFiles = 0, c;
    for (t = 1; t <= 7; t++) if (hand[t]) has |= 1 << t;
    if (!has) return n;
    if (has & 2) for (i = 0; i < 81; i++) { if (b[REAL[i]] === s) pawnFiles |= 1 << COL[REAL[i]]; }
    for (i = 0; i < 81; i++) {
      sq = REAL[i];
      if (b[sq] !== 0) continue;
      var fr = farRow(sq, s);
      for (t = 7; t >= 1; t--) {
        if (!(has >> t & 1)) continue;
        if (t <= 2 && fr === 0) continue;
        if (t === 3 && fr <= 1) continue;
        if (t === 1) { c = COL[sq]; if (pawnFiles >> c & 1) continue; }
        out[n++] = mk(0, sq, 0, t);
      }
    }
    return n;
  }
  function addMv(out, n, from, to, t, s, q, mode) {
    var canP = PROMO[t] && (inZone(from, s) || inZone(to, s));
    var fr = farRow(to, s);
    var must = ((t === 1 || t === 2) && fr === 0) || (t === 3 && fr <= 1);
    if (mode === 2 && q === 0 && !(canP && t === 1)) return n;
    if (canP) out[n++] = mk(from, to, 1, 0);
    if (!must) {
      if (canP && mode !== 1 && (t === 1 || t === 6 || t === 7)) return n;
      out[n++] = mk(from, to, 0, 0);
    }
    return n;
  }

  function make(pos, m) {
    var s = pos.turn, b = pos.b, from = m & 255, to = (m >> 8) & 255, pr = (m >> 16) & 1, dt = (m >> 17) & 15;
    var si = s > 0 ? 0 : 1, hand = pos.hand[si], sp = pos.sp++, h1 = pos.h1, h2 = pos.h2, mat = pos.mat, cap = 0, p, t, np, k;
    pos.mvS[sp] = m; pos.h1S[sp] = h1; pos.h2S[sp] = h2; pos.matS[sp] = mat;
    if (dt) {
      p = dt * s;
      b[to] = p; h1 ^= Z1[zi(p, to)]; h2 ^= Z2[zi(p, to)];
      k = zh(si, dt, hand[dt]); h1 ^= ZH1[k]; h2 ^= ZH2[k];
      hand[dt]--;
      k = zh(si, dt, hand[dt]); h1 ^= ZH1[k]; h2 ^= ZH2[k];
      mat += s * (VAL[dt] - HVAL[dt]);
    } else {
      p = b[from]; t = p * s; cap = b[to];
      h1 ^= Z1[zi(p, from)]; h2 ^= Z2[zi(p, from)];
      if (cap) {
        var ct = BASE[cap * -s];
        h1 ^= Z1[zi(cap, to)]; h2 ^= Z2[zi(cap, to)];
        k = zh(si, ct, hand[ct]); h1 ^= ZH1[k]; h2 ^= ZH2[k];
        hand[ct]++;
        k = zh(si, ct, hand[ct]); h1 ^= ZH1[k]; h2 ^= ZH2[k];
        mat += s * (VAL[cap * -s] + HVAL[ct]);
      }
      if (pr) { np = PROMO[t] * s; mat += s * (VAL[PROMO[t]] - VAL[t]); } else np = p;
      b[from] = 0; b[to] = np;
      h1 ^= Z1[zi(np, to)]; h2 ^= Z2[zi(np, to)];
      if (t === 8) pos.ksq[si] = to;
    }
    pos.capS[sp] = cap;
    pos.turn = -s; h1 ^= ZT1; h2 ^= ZT2;
    pos.h1 = h1; pos.h2 = h2; pos.mat = mat;
    pos.hist1[pos.hn] = h1; pos.hist2[pos.hn] = h2; pos.hn++;
  }
  function unmake(pos) {
    var sp = --pos.sp, m = pos.mvS[sp], s = -pos.turn, b = pos.b, si = s > 0 ? 0 : 1, hand = pos.hand[si];
    var from = m & 255, to = (m >> 8) & 255, pr = (m >> 16) & 1, dt = (m >> 17) & 15, cap = pos.capS[sp];
    pos.hn--;
    if (dt) { b[to] = 0; hand[dt]++; }
    else {
      var np = b[to], p = pr ? BASE[np * s] * s : np;
      b[from] = p; b[to] = cap;
      if (cap) hand[BASE[cap * -s]]--;
      if (p === 8 * s) pos.ksq[si] = from;
    }
    pos.turn = s; pos.h1 = pos.h1S[sp]; pos.h2 = pos.h2S[sp]; pos.mat = pos.matS[sp];
  }
  function makeNull(pos) {
    var sp = pos.sp++;
    pos.mvS[sp] = 0; pos.h1S[sp] = pos.h1; pos.h2S[sp] = pos.h2; pos.matS[sp] = pos.mat; pos.capS[sp] = 0;
    pos.turn = -pos.turn; pos.h1 ^= ZT1; pos.h2 ^= ZT2;
    pos.hist1[pos.hn] = pos.h1; pos.hist2[pos.hn] = pos.h2; pos.hn++;
  }
  function unmakeNull(pos) {
    var sp = --pos.sp; pos.hn--;
    pos.turn = -pos.turn; pos.h1 = pos.h1S[sp]; pos.h2 = pos.h2S[sp]; pos.mat = pos.matS[sp];
  }

  // 直前の手(make 済み)が合法か: 指した側の玉に利きがない & 打ち歩詰めでない
  function lastLegal(pos) {
    var s = -pos.turn, m = pos.mvS[pos.sp - 1];
    if (attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s)) return false;
    if (((m >> 17) & 15) === 1) {
      var to = (m >> 8) & 255, ek = pos.ksq[s > 0 ? 1 : 0];
      if (to - 11 * s === ek && !hasLegal(pos)) return false;
    }
    return true;
  }
  var genBufs = [];
  function buf(ply) { return genBufs[ply] || (genBufs[ply] = new Int32Array(700)); }
  function hasLegal(pos) {
    var mv = new Int32Array(700), n = gen(pos, mv, 1), i, s = pos.turn;
    for (i = 0; i < n; i++) {
      make(pos, mv[i]);
      var ok = !attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s);
      unmake(pos);
      if (ok) return true; // 打ち歩で返すことはないので打ち歩詰めの確認はここでは不要(歩を打って王手を外す手は、相手玉への打ち歩詰めにならない)
    }
    return false;
  }
  function legalMoves(pos) {
    var mv = new Int32Array(700), n = gen(pos, mv, 1), out = [], i;
    for (i = 0; i < n; i++) {
      make(pos, mv[i]);
      if (lastLegal(pos)) out.push(mv[i]);
      unmake(pos);
    }
    return out;
  }

  /* ---------- USI ---------- */
  function sqUsi(sq) { return (9 - COL[sq]) + String.fromCharCode(97 + ROW[sq]); }
  function usiSq(str) { var f = +str[0], r = str.charCodeAt(1) - 97; return (r + 2) * W + (9 - f) + 1; }
  function toUsi(m) {
    if (!m) return '';
    var dt = (m >> 17) & 15, to = (m >> 8) & 255;
    if (dt) return SFC[dt].toUpperCase() + '*' + sqUsi(to);
    return sqUsi(m & 255) + sqUsi(to) + ((m >> 16) & 1 ? '+' : '');
  }
  function fromUsi(pos, u) {
    var list = legalMoves(pos), i;
    for (i = 0; i < list.length; i++) if (toUsi(list[i]) === u) return list[i];
    return 0;
  }

  /* ---------- 評価 ---------- */
  function kingVuln(b, k, s) {
    var n = 0, i, q;
    for (i = 0; i < 8; i++) { q = b[k + D8[i]]; if (q !== WALL && q * s <= 0) n++; }
    return n;
  }
  function evaluate(pos) {
    var b = pos.b, sc = pos.mat, kS = pos.ksq[0], kG = pos.ksq[1], i, sq, p, t, r, c, dE, dO, d, x, mob;
    var rS = ROW[kS], cS = COL[kS], rG = ROW[kG], cG = COL[kG];
    for (i = 0; i < 81; i++) {
      sq = REAL[i]; p = b[sq];
      if (!p) continue;
      r = ROW[sq]; c = COL[sq];
      if (p > 0) {
        t = p;
        if (t === 8) continue;
        dE = Math.max(Math.abs(r - rG), Math.abs(c - cG));
        dO = Math.max(Math.abs(r - rS), Math.abs(c - cS));
        sc += (ATTW[t] * ATTD[dE]) / 10 + (DEFW[t] * DEFD[dO]) / 10;
      } else {
        t = -p;
        if (t === 8) continue;
        dE = Math.max(Math.abs(r - rS), Math.abs(c - cS));
        dO = Math.max(Math.abs(r - rG), Math.abs(c - cG));
        sc -= (ATTW[t] * ATTD[dE]) / 10 + (DEFW[t] * DEFD[dO]) / 10;
      }
      if (t === 7 || t === 15 || t === 6 || t === 14) {
        var dirs = SLIDE[t], j;
        mob = 0;
        for (j = 0; j < dirs.length; j++) {
          d = dirs[j]; x = sq + d;
          while (b[x] === 0) { mob++; x += d; }
          if (b[x] !== WALL && b[x] * p < 0) mob++;
        }
        sc += (p > 0 ? 1 : -1) * mob * (t === 7 || t === 15 ? 4 : 3);
      }
    }
    // 玉の位置: 自陣の奥・端寄りが安全
    sc += KROW[8 - rS] + KCOL[Math.abs(cS - 4)];
    sc -= KROW[rG] + KCOL[Math.abs(cG - 4)];
    // 持ち駒の脅威 x 玉の周りの空き
    var thS = 0, thG = 0;
    for (t = 1; t <= 7; t++) { thS += HT[t] * pos.hand[0][t]; thG += HT[t] * pos.hand[1][t]; }
    sc += thS * (2 + kingVuln(b, kG, -1)) / 2 - thG * (2 + kingVuln(b, kS, 1)) / 2;
    return ((pos.turn > 0 ? sc : -sc) + 15) | 0;
  }

  /* ---------- 探索 ---------- */
  var MATE = 30000, INF = 32000;
  var TTB = 19, TTS = 1 << TTB, TTM = TTS - 1;
  var ttK = new Int32Array(TTS), ttMv = new Int32Array(TTS), ttSc = new Int16Array(TTS), ttD = new Int8Array(TTS), ttF = new Int8Array(TTS);
  var killers = new Int32Array(256), hist = new Int32Array(32 * SZ);
  var S = { nodes: 0, stop: false, deadline: 0, maxNodes: 0, qLimit: 10, useQ: true, rootPly: 0 };

  function ttClear() { ttK.fill(0); ttMv.fill(0); ttD.fill(0); ttF.fill(0); hist.fill(0); killers.fill(0); }
  function now() { return (typeof performance !== 'undefined' ? performance : Date).now(); }
  function checkTime() {
    if ((S.nodes & 2047) === 0) {
      if (S.deadline && now() > S.deadline) S.stop = true;
      if (S.maxNodes && S.nodes > S.maxNodes) S.stop = true;
    }
  }
  function isRep(pos) {
    var hn = pos.hn - 1, i, lim = Math.max(0, hn - 24);
    for (i = hn - 4; i >= lim; i -= 2) if (pos.hist1[i] === pos.h1 && pos.hist2[i] === pos.h2) return true;
    return false;
  }

  function scoreMoves(pos, mv, sc, n, ttm, ply) {
    var b = pos.b, s = pos.turn, i, m, to, cap, from, dt;
    var k1 = killers[ply * 2], k2 = killers[ply * 2 + 1];
    for (i = 0; i < n; i++) {
      m = mv[i];
      if (m === ttm) { sc[i] = 1e9; continue; }
      to = (m >> 8) & 255; from = m & 255; dt = (m >> 17) & 15;
      cap = b[to];
      if (cap) sc[i] = 1e7 + VAL[cap * -s] * 16 - (dt ? 0 : VAL[b[from] * s] >> 3);
      else if ((m >> 16) & 1) sc[i] = 9e6;
      else if (m === k1) sc[i] = 8e6;
      else if (m === k2) sc[i] = 7.9e6;
      else sc[i] = hist[((dt ? dt * s : b[from]) + 16) * SZ + to];
    }
  }
  function pick(mv, sc, n, i) {
    var bi = i, bs = sc[i], j, t;
    for (j = i + 1; j < n; j++) if (sc[j] > bs) { bs = sc[j]; bi = j; }
    if (bi !== i) { t = mv[i]; mv[i] = mv[bi]; mv[bi] = t; t = sc[i]; sc[i] = sc[bi]; sc[bi] = t; }
    return mv[i];
  }
  var scBufs = [];
  function sbuf(ply) { return scBufs[ply] || (scBufs[ply] = new Float64Array(700)); }

  function qs(pos, alpha, beta, ply, qd) {
    S.nodes++; checkTime();
    if (S.stop) return 0;
    var s = pos.turn, chk = attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s), mv = buf(ply), sc = sbuf(ply), n, i, m, v, best, legal = 0;
    if (chk) {
      if (qd >= 4 || ply >= 120) return evaluate(pos);
      n = gen(pos, mv, 0); scoreMoves(pos, mv, sc, n, 0, ply);
      best = -INF;
      for (i = 0; i < n; i++) {
        m = pick(mv, sc, n, i);
        make(pos, m);
        if (!lastLegal(pos)) { unmake(pos); continue; }
        legal++;
        v = -qs(pos, -beta, -alpha, ply + 1, qd + 1);
        unmake(pos);
        if (S.stop) return 0;
        if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) return v; } }
      }
      return legal ? best : -MATE + ply;
    }
    var stand = evaluate(pos);
    if (!S.useQ || stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd >= S.qLimit || ply >= 120) return stand;
    n = gen(pos, mv, 2); scoreMoves(pos, mv, sc, n, 0, ply);
    best = stand;
    for (i = 0; i < n; i++) {
      m = pick(mv, sc, n, i);
      var cap = pos.b[(m >> 8) & 255];
      if (cap && stand + VAL[cap * -s] + HVAL[BASE[cap * -s]] + 150 < alpha) continue;
      make(pos, m);
      if (attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s)) { unmake(pos); continue; }
      v = -qs(pos, -beta, -alpha, ply + 1, qd + 1);
      unmake(pos);
      if (S.stop) return 0;
      if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) return v; } }
    }
    return best;
  }

  function ttIdx(pos) { return pos.h1 & TTM; }
  function toTT(v, ply) { return v > MATE - 1000 ? v + ply : v < -MATE + 1000 ? v - ply : v; }
  function fromTT(v, ply) { return v > MATE - 1000 ? v - ply : v < -MATE + 1000 ? v + ply : v; }

  function search(pos, depth, alpha, beta, ply, allowNull) {
    var s = pos.turn, pv = beta - alpha > 1;
    if (ply > 0) {
      if (isRep(pos)) return 0;
      // 詰みまでの手数で枝刈り
      if (alpha < -MATE + ply) alpha = -MATE + ply;
      if (beta > MATE - ply - 1) beta = MATE - ply - 1;
      if (alpha >= beta) return alpha;
    }
    var chk = attacked(pos.b, pos.ksq[s > 0 ? 0 : 1], -s);
    if (chk && ply < 60) depth++;
    if (depth <= 0) return qs(pos, alpha, beta, ply, 0);
    S.nodes++; checkTime();
    if (S.stop) return 0;
    if (ply >= 120) return evaluate(pos);

    var ti = ttIdx(pos), ttm = 0;
    if (ttK[ti] === pos.h2) {
      ttm = ttMv[ti];
      if (!pv && ttD[ti] >= depth && ply > 0) {
        var tv = fromTT(ttSc[ti], ply), f = ttF[ti];
        if (f === 0 || (f === 1 && tv >= beta) || (f === 2 && tv <= alpha)) return tv;
      }
    }
    var ev = chk ? -INF : evaluate(pos);
    if (!pv && !chk && ply > 0) {
      if (depth <= 3 && ev - 130 * depth >= beta && beta < MATE - 1000) return ev;
      if (allowNull && depth >= 3 && ev >= beta) {
        makeNull(pos);
        var nv = -search(pos, depth - 3, -beta, -beta + 1, ply + 1, false);
        unmakeNull(pos);
        if (S.stop) return 0;
        if (nv >= beta && nv < MATE - 1000) return nv;
      }
    }

    var mv = buf(ply), sc = sbuf(ply), n = gen(pos, mv, 0), i, m, v, best = -INF, bm = 0, legal = 0, searched = 0, a0 = alpha;
    scoreMoves(pos, mv, sc, n, ttm, ply);
    var list = mv, lsc = sc; // 子の節点は ply+1 の配列を使うので、この配列は壊れない
    for (i = 0; i < n; i++) {
      m = pick(list, lsc, n, i);
      var to = (m >> 8) & 255, cap = pos.b[to], pr = (m >> 16) & 1, quiet = !cap && !pr;
      make(pos, m);
      if (!lastLegal(pos)) { unmake(pos); continue; }
      legal++;
      var gives = attacked(pos.b, pos.ksq[s > 0 ? 1 : 0], s);
      if (!pv && !chk && !gives && quiet && best > -MATE + 1000) {
        if (depth <= 2 && ev + 140 * depth <= alpha) { unmake(pos); continue; }
        if (depth <= 3 && searched >= 6 + depth * depth * 4) { unmake(pos); continue; }
      }
      if (searched === 0) v = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        var red = 0;
        if (depth >= 3 && searched >= 3 && quiet && !gives && !chk && m !== killers[ply * 2] && m !== killers[ply * 2 + 1]) {
          red = 1 + (searched >= 8 ? 1 : 0) + (depth >= 6 && searched >= 16 ? 1 : 0);
          if (pv && red > 1) red--;
        }
        v = -search(pos, depth - 1 - red, -alpha - 1, -alpha, ply + 1, true);
        if (v > alpha && red) v = -search(pos, depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (v > alpha && v < beta) v = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      unmake(pos);
      searched++;
      if (S.stop) return 0;
      if (v > best) {
        best = v; bm = m;
        if (v > alpha) {
          alpha = v;
          if (ply === 0) S.rootBest = m, S.rootScore = v;
          if (v >= beta) {
            if (quiet) {
              if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
              var hi = (((m >> 17) & 15) ? ((m >> 17) & 15) * s : pos.b[m & 255]) + 16;
              hist[hi * SZ + to] += depth * depth;
              if (hist[hi * SZ + to] > 1e6) for (var z = 0; z < hist.length; z++) hist[z] >>= 1;
            }
            break;
          }
        }
      }
    }
    if (!legal) return -MATE + ply;
    if (best === -INF) return alpha;
    ttK[ti] = pos.h2; ttMv[ti] = bm; ttSc[ti] = toTT(best, ply); ttD[ti] = depth;
    ttF[ti] = best >= beta ? 1 : best > a0 ? 0 : 2;
    return best;
  }

  function pvLine(pos, first, max) {
    var line = [], m = first, k = 0;
    while (m && k < max) {
      var ok = false, L = legalMoves(pos), i;
      for (i = 0; i < L.length; i++) if (L[i] === m) { ok = true; break; }
      if (!ok) break;
      line.push(m); make(pos, m); k++;
      var ti = ttIdx(pos);
      m = ttK[ti] === pos.h2 ? ttMv[ti] : 0;
    }
    while (k--) unmake(pos);
    return line;
  }

  /*
   * 強さの段階。noise は根の手に足すぶれ(大きいほど悪手を指す)、depth は読む深さ、ms は考える時間の上限。
   */
  var LEVELS = {
    1: { depth: 1, useQ: false, noise: 260, ms: 400 },
    2: { depth: 1, useQ: true, noise: 150, ms: 500 },
    3: { depth: 2, useQ: true, noise: 70, ms: 700 },
    4: { depth: 4, useQ: true, noise: 0, ms: 800, minDepth: 2 },
    5: { depth: 64, useQ: true, noise: 0, ms: 1500, minDepth: 4 },
    6: { depth: 64, useQ: true, noise: 0, ms: 6000, minDepth: 5 },
    hint: { depth: 64, useQ: true, noise: 0, ms: 1500, minDepth: 3 },
    coach: { depth: 64, useQ: true, noise: 0, ms: 700, minDepth: 3 },
    pz: { depth: 64, useQ: true, noise: 0, ms: 1200, minDepth: 4 }
  };

  function rootScores(pos, depth) {
    // ぶれを入れる段階: 根の全部の手を正しい窓で読み、点数を出す
    var L = legalMoves(pos), out = [], i, v;
    for (i = 0; i < L.length; i++) {
      make(pos, L[i]);
      v = -search(pos, depth - 1, -INF, INF, 1, true);
      unmake(pos);
      out.push({ m: L[i], v: v });
      if (S.stop && out.length > 0) break;
    }
    return out;
  }

  // 局面 pos で一番よい手を返す。{ move, score(手番から見た点), depth, nodes, pv }
  function think(pos, opt) {
    var lv = typeof opt.level === 'object' ? opt.level : LEVELS[opt.level] || LEVELS[3];
    var t0 = now(), ms = opt.ms || lv.ms;
    S.nodes = 0; S.stop = false; S.deadline = 0; S.maxNodes = 0; S.useQ = lv.useQ; S.qLimit = lv.useQ ? 10 : 0;
    killers.fill(0);
    var L = legalMoves(pos);
    if (!L.length) return { move: 0, score: -MATE, depth: 0, nodes: 0, pv: [] };
    if (L.length === 1 && !opt.analyze) return { move: L[0], score: 0, depth: 0, nodes: 0, pv: [L[0]] };
    var rand = opt.random || Math.random;
    if (lv.noise) {
      S.deadline = t0 + ms * 4;
      var res = rootScores(pos, lv.depth), best = null, bv = -Infinity, i;
      for (i = 0; i < res.length; i++) {
        var r = res[i].v + (rand() * 2 - 1) * lv.noise;
        if (res[i].v > MATE - 1000) r = res[i].v; // 詰みは見逃さない(1手詰めは入門でも指す)
        if (r > bv) { bv = r; best = res[i]; }
      }
      return { move: best.m, score: best.v, depth: lv.depth, nodes: S.nodes, pv: [best.m] };
    }
    var bestMove = L[0], bestScore = 0, depthDone = 0, d, a, b2, v;
    S.deadline = 0;
    var hard = t0 + ms * 1.4;
    for (d = 1; d <= lv.depth; d++) {
      S.rootBest = 0; S.rootScore = -INF;
      S.deadline = d > (lv.minDepth || 1) ? hard : t0 + ms * 5;
      a = -INF; b2 = INF;
      if (d >= 4 && Math.abs(bestScore) < MATE - 1000) { a = bestScore - 60; b2 = bestScore + 60; }
      for (;;) {
        v = search(pos, d, a, b2, 0, true);
        if (S.stop) break;
        if (v <= a) { a = -INF; continue; }
        if (v >= b2) { b2 = INF; continue; }
        break;
      }
      if (S.stop) { if (S.rootBest && S.rootScore > bestScore - 30) bestMove = S.rootBest; break; }
      var ti = ttIdx(pos);
      if (ttK[ti] === pos.h2 && ttMv[ti]) bestMove = ttMv[ti]; else if (S.rootBest) bestMove = S.rootBest;
      bestScore = v; depthDone = d;
      if (Math.abs(v) > MATE - 1000 && d >= 3) break;
      if (now() - t0 > ms * 0.4 && d >= (lv.minDepth || 1)) break;
    }
    return { move: bestMove, score: bestScore, depth: depthDone, nodes: S.nodes, pv: pvLine(pos, bestMove, 12) };
  }

  function perft(pos, d) {
    if (d === 0) return 1;
    var mv = new Int32Array(700), n = gen(pos, mv, 1), i, c = 0;
    for (i = 0; i < n; i++) {
      make(pos, mv[i]);
      if (lastLegal(pos)) c += d === 1 ? 1 : perft(pos, d - 1);
      unmake(pos);
    }
    return c;
  }

  function play(sfen, moves) {
    var pos = fromSfen(sfen || START), i;
    for (i = 0; i < (moves || []).length; i++) {
      var m = fromUsi(pos, moves[i]);
      if (!m) throw new Error('bad move ' + moves[i]);
      make(pos, m);
    }
    pos.sp = 0; // 手の記録は戻さない(探索用の積み上げを空に)
    return pos;
  }

  // 悪手の判定用。指す前の局面のいちばんよい手と点(best)と、指したあとの局面の点を返す。
  // 点はどちらも「指した側から見た点」。best は前に調べた結果を渡せば読み直さない。
  function judge(sfen, moves, played, best, ms) {
    var pos = play(sfen, moves), out = {};
    // 渡された best がこの局面で指せない手なら(別の手順で読んだもの)、使わずに読み直す
    if (best && !fromUsi(pos, best.move)) best = null;
    if (!best) {
      var r = think(pos, { level: 'coach', ms: ms, analyze: true });
      best = { move: toUsi(r.move), score: r.score, pv: (r.pv || []).slice(0, 4).map(toUsi) };
    }
    out.best = best;
    var m = fromUsi(pos, played);
    if (!m) return null;
    if (played === best.move) { out.after = best.score; return out; }
    make(pos, m); pos.sp = 0;
    var L = legalMoves(pos);
    if (!L.length) { out.after = MATE; return out; }
    var r2 = think(pos, { level: 'coach', ms: ms, analyze: true });
    out.after = -r2.score;
    out.reply = toUsi(r2.move);
    var rpv = (r2.pv && r2.pv.length ? r2.pv : r2.move ? [r2.move] : []).slice(0, 6).map(toUsi);
    var p0 = play(sfen, moves);
    try { out.why = explain(p0, fromUsi(p0, played), best, rpv, out.after); } catch (e) { out.why = null; }
    return out;
  }

  /*
   * 悪手の理由を探す。pos は指す前の局面(手番 s)、m は指した手、best は指す前のいちばんよい手、
   * rpv は指したあとの相手の読み筋(USI)、after は指したあとの点(指した側から見た点)。
   * 返す code:
   *  mated 玉が詰む / missmate 詰みを逃した / hang 動かした駒をただで取られる / trade 取られて取り返しても駒損
   *  ignored 前からあった相手の狙い(駒取り)を受けていない / exposed この手で守りが外れて取られる
   *  fork 両取り(王手○取り) / threat 相手の次の手で駒取りが受からない / check 王手で玉が危なくなる
   *  attack 相手の攻めが受けにくい / misscap 駒を取れる手を逃した / missatk 攻めるチャンスを逃した / idle 働きの少ない手
   */
  function usiList(pos, list) {
    var done = [], i, mv;
    for (i = 0; i < list.length; i++) { mv = fromUsi(pos, list[i]); if (!mv) break; make(pos, mv); done.push(mv); }
    return done;
  }
  function undoN(pos, n) { while (n--) unmake(pos); }
  function capturesOf(pos, from) {
    // 手番の側の from の駒(または打った駒)が取れる相手の駒の種類
    var mv = new Int32Array(700), n = gen(pos, mv, 1), i, seen = {}, out = [], s = pos.turn, q;
    for (i = 0; i < n; i++) {
      if ((mv[i] >> 17) & 15) continue;
      if ((mv[i] & 255) !== from) continue;
      q = pos.b[(mv[i] >> 8) & 255];
      if (!q || q * s > 0) continue;
      var sq = (mv[i] >> 8) & 255;
      if (seen[sq]) continue; seen[sq] = 1;
      out.push({ t: q < 0 ? -q : q, sq: TO81[sq] });
    }
    return out;
  }
  function kingNear(pos, sq, s) {
    var k = pos.ksq[s > 0 ? 0 : 1];
    return Math.max(Math.abs(ROW[k] - ROW[sq]), Math.abs(COL[k] - COL[sq])) <= 2;
  }
  function explain(pos, m, best, rpv, after) {
    var s = pos.turn, M = MATE - 1000, bs = best ? best.score : 0, out = { code: 'idle' };
    var mto = (m >> 8) & 255, mt;
    if (after < -M) return { code: 'mated', n: MATE + after, line: rpv.slice(0, 3) };
    if (best && bs > M && after <= M) return { code: 'missmate', n: MATE - bs };
    var mat0 = pos.mat * s;
    make(pos, m);
    mt = pos.b[mto] * s;
    var matAfter = pos.mat * s;
    // 相手の読み筋を4手まで進めて、駒の損得を見る
    var done = usiList(pos, rpv.slice(0, 4)), k, firstCap = -1, capT = 0, capSq = -1, mats = [];
    undoN(pos, done.length);
    // もう一度、1手ずつ進めながら記録
    var line = [];
    for (k = 0; k < done.length; k++) {
      var mv = done[k], to = (mv >> 8) & 255, dt = (mv >> 17) & 15, q = dt ? 0 : pos.b[to];
      line.push({ mv: mv, cap: q, to: to, check: false, side: pos.turn });
      make(pos, mv);
      line[k].check = inCheck(pos);
      mats.push(pos.mat * s);
      if (firstCap < 0 && q && line[k].side === -s) { firstCap = k; capT = q < 0 ? -q : q; capSq = to; }
    }
    // 最後が相手の駒取りで終わっていれば、こちらが取り返せる分を少しだけ見る(読み筋が途中で切れたとき用)
    var matEnd = mats.length ? mats[mats.length - 1] : matAfter;
    if (done.length % 2 === 1 && line[done.length - 1].cap) {
      var L = legalMoves(pos), best2 = 0, j;
      for (j = 0; j < L.length; j++) {
        if ((L[j] >> 17) & 15) continue;
        if (((L[j] >> 8) & 255) !== line[done.length - 1].to) continue;
        best2 = Math.max(best2, VAL[Math.abs(pos.b[line[done.length - 1].to])] + HVAL[BASE[Math.abs(pos.b[line[done.length - 1].to])]]);
      }
      if (best2) matEnd += best2 - 150; // 取り返しても、そのあと取り返される分を少し見込む
    }
    undoN(pos, done.length);
    var loss = mat0 - matEnd;
    var r0 = done.length ? done[0] : 0, r0to = r0 ? (r0 >> 8) & 255 : -1;
    out.reply = rpv[0] || '';
    if (firstCap >= 0 && (loss >= 400 || (loss >= 200 && VAL[capT] >= 250))) {
      out.piece = capT; out.sq = TO81[capSq];
      if (firstCap === 0) {
        if (capSq === mto) {
          var recap = done.length > 1 && ((done[1] >> 8) & 255) === mto;
          out.code = recap ? 'trade' : 'hang';
        } else {
          // 指す前から相手のその手があったか(こちらが一手パスしたと考える)
          unmake(pos);
          var had = false;
          if (!inCheck(pos)) {
            makeNull(pos);
            var mv0 = fromUsi(pos, rpv[0]);
            had = !!mv0 && pos.b[capSq] * s > 0 && BASE[Math.abs(pos.b[capSq])] === BASE[capT];
            unmakeNull(pos);
          }
          make(pos, m);
          out.code = had ? 'ignored' : 'exposed';
        }
      } else {
        // 相手の1手目で狙われ、受からずに取られる。両取りかどうか
        make(pos, r0);
        var fk = [];
        if (inCheck(pos)) fk.push(8);
        makeNull(pos);
        var cs = capturesOf(pos, r0to);
        unmakeNull(pos);
        unmake(pos);
        cs.forEach(function (c) { if (c.t !== 8 && (VAL[c.t] >= 400 || (c.t === capT && VAL[c.t] >= 250))) fk.push(c.t); });
        if (fk.length >= 2) { out.code = 'fork'; out.pieces = fk.slice(0, 2); }
        else out.code = 'threat';
      }
      unmake(pos);
      return out;
    }
    if (line.length && line[0].check) { out.code = 'check'; unmake(pos); return out; }
    var anyCheck = false;
    for (k = 0; k < line.length; k++) if (line[k].side === -s && line[k].check) anyCheck = true;
    var r0big = r0 && (((r0 >> 17) & 15) || ((r0 >> 16) & 1));
    var r0sig = r0 && (r0big || line[0].cap || line[0].check || kingNear(pos, r0to, s));
    if (r0 && (anyCheck || (kingNear(pos, r0to, s) && r0big))) { out.code = 'attack'; unmake(pos); return out; }
    unmake(pos);
    // こちらのよい手を逃した
    if (best && best.move) {
      var bm = fromUsi(pos, best.move);
      if (bm) {
        var bto = (bm >> 8) & 255, bcap = (bm >> 17) & 15 ? 0 : pos.b[bto];
        make(pos, bm); var bchk = inCheck(pos); unmake(pos);
        var bd = usiList(pos, (best.pv && best.pv.length ? best.pv : [best.move]).slice(0, 3)), bmat = pos.mat * s;
        undoN(pos, bd.length);
        out.best = best.move;
        if (bcap && bmat - mat0 >= 200) { out.code = 'misscap'; out.piece = Math.abs(bcap); return out; }
        if (bchk || kingNear(pos, bto, -s)) { out.code = 'missatk'; return out; }
      }
    }
    // 相手のその手は、指す前からあった狙いか(こちらが一手パスしたと考える)
    if (rpv[0] && r0sig) {
      var pre = false;
      if (!inCheck(pos)) { makeNull(pos); pre = !!fromUsi(pos, rpv[0]); unmakeNull(pos); }
      out.code = pre ? 'tempo' : 'allow';
      return out;
    }
    out.code = 'idle';
    return out;
  }

  var API = {
    START: START, MATE: MATE, LEVELS: LEVELS, PROMO: PROMO, BASE: BASE,
    fromSfen: fromSfen, toSfen: toSfen, play: play, legalMoves: legalMoves, make: make, unmake: unmake,
    inCheck: inCheck, toUsi: toUsi, fromUsi: fromUsi, think: think, judge: judge, explain: explain, perft: perft, evaluate: evaluate, ttClear: ttClear,
    TO81: TO81, FROM81: FROM81,
    mvFrom: function (m) { return (m >> 17) & 15 ? -1 : TO81[m & 255]; },
    mvTo: function (m) { return TO81[(m >> 8) & 255]; },
    mvDrop: function (m) { return (m >> 17) & 15; },
    mvPromo: function (m) { return !!((m >> 16) & 1); },
    at: function (pos, sq81) { return pos.b[FROM81[sq81]]; },
    hand: function (pos, side) { return pos.hand[side > 0 ? 0 : 1]; },
    key: function (pos) { return pos.h1 + ':' + pos.h2; }
  };
  root.ShogiAI = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;

  /* ---------- Web Worker として動くとき ---------- */
  var isWorker = typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope;
  if (isWorker) {
    self.onmessage = function (ev) {
      var q = ev.data;
      try {
        if (q.type === 'go' || q.type === 'hint') {
          var pos = play(q.sfen, q.moves);
          var r = think(pos, { level: q.type === 'hint' ? 'hint' : q.level, ms: q.ms, analyze: q.level === 'pz' });
          self.postMessage({ type: q.type, id: q.id, move: toUsi(r.move), score: r.score, depth: r.depth, nodes: r.nodes,
            pv: r.pv.map(toUsi), turn: pos.turn });
        } else if (q.type === 'best') {
          var pb = play(q.sfen, q.moves), rb = think(pb, { level: 'coach', ms: q.ms, analyze: true });
          self.postMessage({ type: 'best', id: q.id, move: toUsi(rb.move), score: rb.score, pv: (rb.pv || []).slice(0, 4).map(toUsi) });
        } else if (q.type === 'judge') {
          self.postMessage({ type: 'judge', id: q.id, r: judge(q.sfen, q.moves, q.played, q.best, q.ms) });
        } else if (q.type === 'analyze') {
          var p0 = fromSfen(q.sfen), k;
          ttClear();
          for (k = 0; k <= q.moves.length; k++) {
            var res = { move: 0, score: 0 }, L = legalMoves(p0);
            if (L.length) res = think(p0, { level: { depth: 64, useQ: true, noise: 0, minDepth: 3 }, ms: q.ms || 300, analyze: true });
            else res.score = -MATE;
            var sente = p0.turn > 0 ? res.score : -res.score;
            self.postMessage({ type: 'an', id: q.id, i: k, score: sente, move: toUsi(res.move), pv: (res.pv || []).slice(0, 6).map(toUsi) });
            if (k < q.moves.length) { var mm = fromUsi(p0, q.moves[k]); make(p0, mm); p0.sp = 0; }
          }
          self.postMessage({ type: 'anDone', id: q.id });
        }
      } catch (e) {
        self.postMessage({ type: 'error', id: q.id, message: String(e && e.message || e) });
      }
    };
  }
})(typeof self !== 'undefined' ? self : this);
