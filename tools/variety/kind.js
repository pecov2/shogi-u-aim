// 解いたときの感触で問題を分類する(2026年12月)。feat.js の玉の位置・手筋に加えて、
//   詰め上がりの形(頭金・腹金・尻金・一間龍・吊るし桂・両王手詰め など)、
//   手筋(捨て駒・焦点の捨て駒・玉で取らせる・中合・移動合・遠打・駒を取る・成る・不成・空き王手・両王手・打ち歩詰め回避・玉を追う)、
//   初手の種類(打つ/取る/成る/動かす と駒)、主役の駒(詰め上げた駒)を出す。
// feel() は「解いた感触」のまとめ。同じ手数で feel が同じ問題は、玉の位置や細かい配置がちがっても解いた感じが似ている。
const path = require('path');
const E = require(path.join(__dirname, '..', '..', 'shogi.js'));
const F = require('./feat.js');
const PROMO = E.PROMO;
const GOLDLIKE = new Set([5, 9, 10, 11, 12]);
const RANGED = new Set([2, 6, 7]);
const cheb = (a, b) => Math.max(Math.abs(((a / 9) | 0) - ((b / 9) | 0)), Math.abs(a % 9 - b % 9));
function checkers(board) { const k = E.kingSq(board); const c = []; for (let s = 0; s < 81; s++) { const v = board[s]; if (v > 0 && E.targetsOf(board, s, v).indexOf(k) >= 0) c.push(s); } return c; }
function defenders(board, sq) { let n = 0; for (let s = 0; s < 81; s++) { const v = board[s]; if (v < 0 && E.targetsOf(board, s, v).indexOf(sq) >= 0) n++; } return n; }
function pieceAfter(pos, mv) { const t = mv.drop ? mv.drop : Math.abs(pos.board[mv.from]); return mv.promote ? PROMO[t] : t; }

// 詰め上がりの形
function finishShape(end, last) {
  const b = end.board, k = E.kingSq(b), ch = checkers(b);
  if (ch.length >= 2) return '両王手詰め';
  const s = ch[0]; if (s !== last.mv.to) return '空き王手詰め';
  const t = b[s], dr = ((s / 9) | 0) - ((k / 9) | 0), dc = Math.abs(s % 9 - k % 9), adj = cheb(s, k) === 1;
  if (GOLDLIKE.has(t)) return dr === 1 && dc === 0 ? '頭金' : dr === 0 ? '腹金' : dr === -1 ? '尻金' : '肩金';
  if (t === 4) return dr === 1 && dc === 0 ? '頭銀' : dr === 1 ? '肩銀' : '引き銀';
  if (t === 3) return '吊るし桂';
  if (t === 2) return adj ? '香(近)' : '香(遠)';
  if (t === 1) return '突き歩';
  if (t === 7) return adj ? '飛(近)' : '飛(遠)';
  if (t === 6) return adj ? '角(近)' : '角(遠)';
  if (t === 15) { if (adj) return dc && dr ? '龍(斜め)' : '龍(隣)'; if ((dr === 0 && dc === 2) || (dc === 0 && Math.abs(dr) === 2)) return '一間龍'; return '龍(遠)'; }
  if (t === 14) { if (adj) return dc && dr ? '馬(隣)' : '馬(縦横)'; return '馬(遠)'; }
  return '?';
}

function kinds(p) {
  const r = F.replay(p); if (!r) return null; const st = r.steps;
  const f0 = F.features(p); const tes = new Set(f0.tesuji);
  const k0 = E.kingSq(r.pos0.board);
  for (let i = 0; i < st.length; i++) {
    const { pos, mv, side } = st[i]; const after = i + 1 < st.length ? st[i + 1].pos : r.end;
    if (side === 1) {
      const t = mv.drop || Math.abs(pos.board[mv.from]);
      if (mv.drop && RANGED.has(t) && cheb(mv.to, E.kingSq(pos.board)) >= 2) tes.add('遠打');
      if (!mv.drop && pos.board[mv.to] < 0) tes.add('駒を取る');
      if (mv.promote) tes.add('成る');
      if (i + 1 < st.length && st[i + 1].mv.to === mv.to) {
        if (Math.abs(after.board[st[i + 1].mv.from]) === 8 && !st[i + 1].mv.drop) tes.add('玉で取らせる');
        if (defenders(after.board, mv.to) >= 2) tes.add('焦点の捨て駒');
      }
    } else {
      const kb = E.kingSq(pos.board);
      if (mv.drop && cheb(mv.to, kb) >= 2) tes.add('中合');
      if (!mv.drop && Math.abs(pos.board[mv.from]) !== 8 && pos.board[mv.to] === 0) tes.add('移動合');
    }
  }
  const kEnd = E.kingSq(r.end.board); if (cheb(k0, kEnd) >= 2) tes.add('玉を追う');
  if (kEnd === 40) tes.add('都詰め');
  const last = st[st.length - 1];
  const finish = finishShape(r.end, last);
  const hero = E.PN[pieceAfter(last.pos, last.mv)];
  const fm = st[0].mv, fp = fm.drop || Math.abs(st[0].pos.board[fm.from]);
  const first = (fm.drop ? '打' : st[0].pos.board[fm.to] < 0 ? '取' : fm.promote ? '成' : '動') + E.PN[fp];
  const hand = []; const h = r.pos0.hand[0]; for (let t = 7; t >= 1; t--) for (let j = 0; j < h[t]; j++) hand.push(E.PN[t]);
  const att = []; for (let s = 0; s < 81; s++) if (r.pos0.board[s] > 0) att.push(E.PN[r.pos0.board[s]]); att.sort();
  return { zone: f0.zone, finish, hero, first, tesuji: [...tes].sort(), hand: hand.join(''), att: att.join(''), kEnd };
}
// 解いた感触: 詰め上がり・初手・手筋・持ち駒・盤上の攻め駒の種類(位置は見ない)
function feel(p, k) { k = k || kinds(p); if (!k) return null; return [p.plies, k.finish, k.first, k.tesuji.join('+'), k.hand, k.att].join('|'); }
// もっとゆるい感触: 詰め上がり・初手・手筋だけ
function feelLoose(p, k) { k = k || kinds(p); if (!k) return null; return [p.plies, k.finish, k.first, k.tesuji.filter(t => t !== '成る' && t !== '駒を取る').join('+')].join('|'); }
// 少ない種類を先に選ぶための数え上げ。手数ごとに 詰め上がり・玉の位置・初手(打取動成+駒)・目立つ手筋 の数を持つ。
// score が小さいほど少ない種類(いちばん少ない属性の数 + 2番目の数の 1/4)。
const COMMON_T = new Set(['捨て駒', '駒を取る', '成る', '玉で取らせる', '玉を追う']);
function attrs(k) { return ['f:' + k.finish, 'z:' + k.zone, 's:' + k.first].concat(k.tesuji.filter(t => !COMMON_T.has(t)).map(t => 't:' + t)); }
function rarity(list) {
  const c = {}, feels = new Set(), loose = {}, infos = {};
  const R = {
    add(p, k, info) { k = k || kinds(p); if (!k) return; const m = (c[p.plies] = c[p.plies] || {}); attrs(k).forEach(a => m[a] = (m[a] || 0) + 1);
      feels.add(feel(p, k)); const l = feelLoose(p, k); loose[l] = (loose[l] || 0) + 1; (infos[p.plies] = infos[p.plies] || []).push(info || F.info(p)); },
    score(p, k) { const m = c[p.plies] || {}; const v = attrs(k).map(a => m[a] || 0).sort((a, b) => a - b); return v[0] + 0.25 * (v[1] || 0); },
    fits(p, k, capl) { return !feels.has(feel(p, k)) && (loose[feelLoose(p, k)] || 0) < capl; },
    similar(i) { return (infos[i.plies] || []).some(y => F.similar(i, y)); },
    counts: c,
  };
  list.forEach(p => R.add(p)); return R;
}
module.exports = { kinds, feel, feelLoose, finishShape, rarity, attrs };
