// 問題の種類(玉の位置・攻め駒・手筋)と、似ている問題の判定。
// 一括整理(tidy.js)と毎朝の自動追加(tools/daily/add.js)の両方で使う。
const path = require('path');
const E = require(path.join(__dirname, '..', '..', 'shogi.js'));
const PROMO = E.PROMO;

// 正解手順を盤上で再生する。line があればそれを、なければ手の表記から合う手を探す
function replay(p) {
  const pos0 = E.fromSfen(p.sfen); const out = []; let pos = pos0;
  const texts = p.solution.split(' ');
  for (let i = 0; i < texts.length; i++) {
    const side = i % 2 === 0 ? 1 : -1; let mv = null;
    if (p.line && p.line[i]) { const a = p.line[i]; mv = { from: a[2] ? -1 : a[0], to: a[1], drop: a[2], promote: !!a[3] }; }
    else {
      const ms = side === 1 ? E.legalAttacker(pos) : E.legalDefender(pos);
      const want = texts[i].replace(/^([▲△])同/, '$1');
      for (const m of ms) { let t = E.moveText(pos, m); if (t === texts[i]) { mv = m; break; } }
      if (!mv && texts[i].includes('同')) { // 「同」は直前の行き先
        const prev = out[out.length - 1].mv.to;
        for (const m of ms) { if (m.to !== prev) continue; const t = E.moveText(pos, m).replace(/[１-９][一-九]/, ''); if (t === want) { mv = m; break; } }
      }
    }
    if (!mv) return null;
    out.push({ pos, mv, side }); pos = E.applyMove(pos, mv);
  }
  return { pos0, steps: out, end: pos };
}

const BIG = new Set([6, 7, 14, 15]), GS = new Set([4, 5]), NL = new Set([2, 3]), PRO = new Set([9, 10, 11, 12]);
function checkers(board) { const k = E.kingSq(board); const c = []; for (let s = 0; s < 81; s++) { const v = board[s]; if (v > 0 && E.targetsOf(board, s, v).indexOf(k) >= 0) c.push(s); } return c; }

function features(p) {
  const r = replay(p); if (!r) return null;
  const b = r.pos0.board, k = E.kingSq(b), kr = (k / 9) | 0, kc = k % 9, ce = Math.min(kc, 8 - kc);
  // 玉の位置
  let zone;
  if (kr >= 6) zone = '入玉形';
  else if (kr <= 1 && ce <= 1) zone = '隅';
  else if (ce === 0) zone = '端';
  else if (kr === 0) zone = '一段目';
  else if (kr <= 2) zone = '上部';
  else zone = '中段';
  // 攻め駒(盤上と持ち駒)
  const pieces = new Set();
  for (let s = 0; s < 81; s++) { const v = b[s]; if (v <= 0) continue; if (BIG.has(v)) pieces.add('大駒'); if (GS.has(v)) pieces.add('金銀'); if (NL.has(v)) pieces.add('桂香'); if (PRO.has(v)) pieces.add('成駒'); if (v === 1) pieces.add('歩'); }
  const h = r.pos0.hand[0]; if (h[6] || h[7]) pieces.add('大駒'); if (h[4] || h[5]) pieces.add('金銀'); if (h[2] || h[3]) pieces.add('桂香'); if (h[1]) pieces.add('歩');
  // 手筋
  const tes = new Set(); const st = r.steps;
  for (let i = 0; i < st.length; i++) {
    const { pos, mv, side } = st[i]; const after = i + 1 < st.length ? st[i + 1].pos : r.end;
    if (side === 1) {
      const ch = checkers(after.board);
      if (ch.length >= 2) tes.add('両王手');
      if (!mv.drop && ch.length >= 1 && ch.indexOf(mv.to) < 0) tes.add('空き王手');
      if (i + 1 < st.length && st[i + 1].mv.to === mv.to) tes.add('捨て駒');
      if (!mv.drop) { const t = Math.abs(pos.board[mv.from]); const fr = (mv.from / 9) | 0, tr = (mv.to / 9) | 0;
        if (PROMO[t] && !mv.promote && (fr <= 2 || tr <= 2) && t !== 1 && t !== 2 && t !== 3) tes.add('不成');
        if (PROMO[t] && !mv.promote && (fr <= 2 || tr <= 2) && (t === 2 || t === 3)) tes.add('不成'); }
      // 打ち歩詰めの局面を避ける: 歩を持っていて、打てば詰む歩打ちがある
      if (pos.hand[0][1]) { for (let s = 0; s < 81; s++) { if (pos.board[s]) continue; const m = { from: -1, to: s, drop: 1, promote: false };
        if (s < 9 || (pos.board.some((v, q) => v === 1 && q % 9 === s % 9))) continue;
        const np = E.applyMove(pos, m); if (!E.givesCheck(np)) continue; if (E.legalDefender(np).length === 0) { tes.add('打ち歩詰め回避'); break; } } }
    } else {
      if (mv.drop) tes.add('合駒');
      if (Math.abs(pos.board[mv.from]) === 8 && i >= 1) { /* 玉の早逃げなどは数えない */ }
    }
  }
  // 中合など: 合駒をしたら必ず数える。最後の詰め上がりの形
  const fin = st[st.length - 1]; const fmv = fin.mv; const fp = fmv.drop ? fmv.drop : Math.abs(fin.pos.board[fmv.from]);
  const finish = (fmv.drop ? '打' : '') + E.PN[fmv.promote ? PROMO[fp] : fp];
  return { zone, pieces: [...pieces], tesuji: [...tes], finish, kr, kc };
}

// 似ているかどうか: 玉からの相対位置で盤面を比べる(左右反転・平行移動も同じとみなす)。持ち駒の違いも数える
function rel(p) {
  const pos = E.fromSfen(p.sfen); const b = pos.board; const k = E.kingSq(b); const kr = (k / 9) | 0, kc = k % 9;
  const mk = mir => { const M = new Map(); for (let i = 0; i < 81; i++) if (b[i] && b[i] !== -8) { const r = ((i / 9) | 0) - kr, c = (i % 9 - kc) * (mir ? -1 : 1); M.set(r * 100 + c, b[i]); } return M; };
  return { A: mk(0), B: mk(1), h: Array.from(pos.hand[0]), kr, n: [...mk(0).keys()].length + Array.from(pos.hand[0]).reduce((a, c) => a + c, 0) };
}
function dist1(M, N, a, b) { let d = 0; for (const [k, v] of M) if (N.get(k) !== v) d++; for (const k of N.keys()) if (!M.has(k)) d++; for (let t = 1; t <= 7; t++) d += Math.abs(a.h[t] - b.h[t]); if (Math.abs(a.kr - b.kr) > 1) d += 2; return d; }
function boardDist(a, b) { return Math.min(dist1(a.A, b.A, a, b), dist1(a.B, b.A, a, b)); }

// 正解手順の形: 玉の最初の位置からの相対で、動かす駒・行き先・どの向きから来たか(左右反転は同じ)
function lineSig(p) {
  const r = replay(p); if (!r) return p.solution;
  const k = E.kingSq(r.pos0.board), kr = (k / 9) | 0, kc = k % 9;
  const mk = mir => r.steps.map(({ pos, mv }) => {
    const pc = mv.drop ? 'd' + mv.drop : Math.abs(pos.board[mv.from]) + (mv.promote ? '+' : '');
    const tr = ((mv.to / 9) | 0) - kr, tc = (mv.to % 9 - kc) * (mir ? -1 : 1);
    let f = ''; if (!mv.drop) { const fr = ((mv.from / 9) | 0) - ((mv.to / 9) | 0), fc = (mv.from % 9 - mv.to % 9) * (mir ? -1 : 1); f = Math.sign(fr) + ':' + Math.sign(fc); }
    return pc + '@' + tr + ',' + tc + '<' + f; }).join(' ');
  const ctx = Math.min(kr, 2) + '' + Math.min(kc, 8 - kc, 2); // 玉が盤の端からどれだけ離れているか(端の近くは見た目も変わる)
  const a = mk(0), b = mk(1); return p.plies + '#' + ctx + '#' + (a < b ? a : b);
}

// 最初の2手を除いた残りの手順の形(5手詰以上)。手前に2手足して作った問題どうしは後半がまったく同じになるので、それも似ているとみなす
function sufSig(p) {
  if (p.plies < 5) return null; const r = replay(p); if (!r) return null;
  const q = { id: p.id, plies: p.plies - 2, sfen: E.toSfen(r.steps[2].pos), solution: p.solution.split(' ').slice(2).join(' '), line: p.line && p.line.slice(2) };
  return p.plies + '~' + lineSig(q);
}

// 似ている: 同じ手数で、手順の形が同じ、または盤面の違いが小さい(駒の数に応じて 2〜3 か所以内)
function limit(a, b) { return Math.min(a.n, b.n) >= 7 ? 3 : 2; }
function similar(a, b) { // a, b = info()
  if (a.plies !== b.plies) return false;
  if (a.sig === b.sig || (a.suf && a.suf === b.suf)) return true;
  return boardDist(a.rel, b.rel) <= limit(a.rel, b.rel);
}
function info(p) { return { id: p.id, plies: p.plies, sig: lineSig(p), suf: sufSig(p), rel: rel(p) }; }

module.exports = { replay, features, rel, boardDist, lineSig, sufSig, similar, info, limit };
