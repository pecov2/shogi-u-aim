// 生成した候補を検証し直して uke-data.js を書く。
// 検証: node build.js verify <i> <n> <候補.jsonl...>  (n分割のi番目。通った候補を標準出力に)
// 書き出し: node build.js write <出力先> <検証済み.jsonl...>
'use strict';
const fs = require('fs');
const L = require('./lib.js'), E = L.E;
const MODE = process.argv[2];
const SH = MODE === 'verify' ? +process.argv[3] : 0, NSH = MODE === 'verify' ? +process.argv[4] : 1;
const out = process.argv[3], files = process.argv.slice(MODE === 'verify' ? 5 : 4);
const W = 3, D = 7, B = +(process.env.UKE_B || 600000);
const dec = x => ({ from: x[2] ? -1 : x[0], to: x[1], drop: x[2], promote: !!x[3] });
function kind(pos, m) {
  if (m.drop) return 'drop';
  const k = E.kingSq(pos.board);
  if (m.from === k) return pos.board[m.to] > 0 ? 'kcap' : 'king';
  return pos.board[m.to] > 0 ? 'capture' : 'move';
}
// ブラウザと同じやり方(サイトの shogi.js の置換表つき)で、間違えた受けに詰み手順が見つかるか
let slow = 0;
function browserRefutes(pos) {
  for (const d of E.legalDefender(pos)) {
    const np = E.applyMove(pos, d);
    const t0 = Date.now();
    E.setSearch({ tt: true, budget: 400000 });
    let line;
    try { line = E.principalVariation(np, W); } catch (e) { line = null; } finally { E.setSearch(null); }
    slow = Math.max(slow, Date.now() - t0);
    if (!line) return { ok: false, d };
    if (line === undefined) continue;
  }
  return { ok: true };
}
function check(c) {
  const pos = L.fromSfen(c.sfen);
  const bad = L.validate(pos); if (bad) return 'board ' + bad;
  if (L.checkers(pos) > 1) return 'double check';
  if (!L.inCheck(pos)) { L.reset(B); if (!L.canMate({ board: pos.board, hand: pos.hand, turn: 1 }, W)) return 'no threat'; }
  const steps = [[pos, dec(c.mv)]];
  if (c.amv) {
    const p1 = E.applyMove(pos, dec(c.mv)), a = dec(c.amv);
    if (!E.legalAttacker(p1).some(m => L.sameMove(m, a))) return 'att move not a legal check';
    steps.push([E.applyMove(p1, a), dec(c.mv2)]);
  }
  for (const [p, m] of steps) {
    const u = L.uniqueSave(p, W, D, B);
    if (!u || !L.sameMove(u.save, m)) return 'not unique';
    const r = browserRefutes(p);
    if (!r.ok) return 'browser refute failed';
  }
  return null;
}
const seen = new Set(), ok1 = [], ok3 = [], rej = {};
let idx = 0;
for (const f of files) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const c = JSON.parse(line);
  const key = c.sfen.split(' ')[0];
  if (seen.has(key)) continue; seen.add(key);
  if (MODE === 'verify') {
    if ((idx++) % NSH !== SH) continue;
    const why = check(c);
    if (why) { rej[why] = (rej[why] || 0) + 1; continue; }
    process.stdout.write(JSON.stringify(c) + '\n');
    continue;
  }
  (c.amv ? ok3 : ok1).push(c);
}
if (MODE === 'verify') { console.error('shard', SH, 'rejected', rej, 'slowest browser refute ms', slow); process.exit(0); }
console.error('ok1', ok1.length, 'ok3', ok3.length);
// 一手受け: 駒を取るだけの受けは全体の3割まで
const cap = x => x.kind === 'capture' || x.kind === 'kcap';
const nonCap = ok1.filter(x => !cap(x)), caps = ok1.filter(cap);
const maxCap = Math.floor(nonCap.length * 0.45);
const sel1 = nonCap.concat(caps.slice(0, maxCap)).sort((a, b) => a.n - b.n);
const sel3 = ok3.sort((a, b) => (a.n + a.n2) - (b.n + b.n2));
const res = [];
sel1.forEach((c, i) => res.push({ id: 'u1-' + (i + 1), plies: 1, sfen: c.sfen, seq: [c.mv], kinds: [c.kind], solution: c.save }));
sel3.forEach((c, i) => res.push({ id: 'u3-' + (i + 1), plies: 3, sfen: c.sfen, seq: [c.mv, c.amv, c.mv2], kinds: [c.kind, c.kind2], solution: [c.save, c.att, c.save2].join(' ') }));
const head = '/* 受けの手筋(逃れ将棋)の問題。このサイト用に自動生成し、サイトの shogi.js で検証済み:\n' +
  '   盤面は玉が1枚(玉方)、駒数・二歩・行き所のない駒を確認。王手か詰めろがかかっている(詰めろは、玉方が指さなければ五手詰以内に詰む)。\n' +
  '   正解の受けのほかは、どの合法手も五手詰以内に詰む。正解の受けのあとは十三手詰まで詰みがない。\n' +
  '   三手受けは、正解のあとの攻方の王手(seq[1])に対しても同じ条件で受けがひとつだけ。\n' +
  '   sfen は「盤 攻方の持駒 玉方の持駒」。seq は [from, to, 打つ駒, 成] (from=-1 は打つ手)。 */\n';
fs.writeFileSync(out, head + 'window.UKE = ' + JSON.stringify(res, null, 0).replace(/\},\{/g, '},\n{') + ';\n');
console.error('wrote', res.length, '(1手', sel1.length, ', 3手', sel3.length, ')', 'caps used', Math.min(caps.length, maxCap), 'of', caps.length);
