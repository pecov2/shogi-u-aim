// 生成した候補から、既存の問題とも候補どうしとも似ていないものを、少ない種類から順に選ぶ。
// usage: node pick.js cap1,cap3,cap5,... out.txt files...   (gen 形式 → gen 形式。verify.js の前の絞り込み)
//        node pick.js --final cap1,cap3,... ok.jsonl...       (verify.js を通った jsonl → puzzles.js に足す。added は付けない)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'); const F = require('./feat.js'); const E = require(path.join(ROOT, 'shogi.js'));
const check = require(path.join(ROOT, 'tools', 'daily', 'sanity.js'));
global.window = {}; require(path.join(ROOT, 'puzzles.js')); const EX = window.PUZZLES;
if (fs.existsSync(path.join(ROOT, 'alias.js'))) require(path.join(ROOT, 'alias.js')); const ALIAS = window.PUZZLE_ALIAS || {};
const final = process.argv[2] === '--final'; const args = process.argv.slice(final ? 3 : 2);
const PL = [1, 3, 5, 7, 9, 11, 13, 15, 17]; const capA = args[0].split(',').map(Number); const CAP = {}; PL.forEach((p, i) => CAP[p] = capA[i] || 0);
const outFile = final ? null : args[1]; const files = args.slice(final ? 1 : 2);
const infos = {}, zc = {}, tc = {}; const bump = (o, pl, k) => { o[pl] = o[pl] || {}; o[pl][k] = (o[pl][k] || 0) + 1; };
const addInfo = (p, f, i) => { (infos[p.plies] = infos[p.plies] || []).push(i || F.info(p)); bump(zc, p.plies, f.zone); f.tesuji.forEach(t => bump(tc, p.plies, t)); };
EX.forEach(p => addInfo(p, F.features(p)));
const rarity = (pl, f) => Math.min(((zc[pl] || {})[f.zone] || 0), ...f.tesuji.filter(t => t !== '捨て駒').map(t => ((tc[pl] || {})[t] || 0)));
const seen = new Set(EX.map(p => p.sfen)); const cands = [];
for (const fn of files) for (const ln of fs.readFileSync(fn, 'utf8').split('\n')) {
  if (!ln.trim()) continue; let o;
  if (final) { o = JSON.parse(ln); if (o.tA > 1500 || o.tD > 1500 || o.tH > 8000) continue; }
  else { const [K, sfen, ls] = ln.split('|'); const line = ls.split(';').filter(Boolean).map(s => s.split(',').map(Number)); o = { k: +K, plies: 2 * K - 1, sfen, line, solution: line.map(() => 'x').join(' '), raw: ln }; }
  if (seen.has(o.sfen) || !CAP[o.plies]) continue; seen.add(o.sfen);
  if (check(o.sfen).length) continue;
  const f = F.features(o); if (!f) continue; o.f = f; o.q = (o.ties || 0) + 0.6 * (o.npc || 0); cands.push(o);
}
console.error('候補', cands.length);
const cnt = {}, out = []; const byPl = {}; cands.forEach(o => (byPl[o.plies] = byPl[o.plies] || []).push(o));
for (const pl of Object.keys(byPl).map(Number)) {
  const arr = byPl[pl];
  while ((cnt[pl] || 0) < CAP[pl]) {
    let best = null, br = 0;
    for (const o of arr) { if (o.used) continue; const r = rarity(pl, o.f); if (!best || r < br || (r === br && o.q < best.q)) { best = o; br = r; } }
    if (!best) break; best.used = true;
    const i = F.info(best); if ((infos[pl] || []).some(y => F.similar(i, y))) continue;
    addInfo(best, best.f, i); cnt[pl] = (cnt[pl] || 0) + 1; out.push(best);
  }
}
console.error('選んだ数', JSON.stringify(cnt));
const tally = {}; out.forEach(o => { tally[o.f.zone] = (tally[o.f.zone] || 0) + 1; o.f.tesuji.forEach(t => tally[t] = (tally[t] || 0) + 1); }); console.error('種類', JSON.stringify(tally));
if (!final) { fs.writeFileSync(outFile, out.map(o => o.raw).join('\n') + '\n'); process.exit(0); }
// puzzles.js に足す
const maxId = {}; EX.map(p => p.id).concat(Object.keys(ALIAS)).forEach(id => { const m = /^m(\d+)-(\d+)$/.exec(id); if (m) maxId[+m[1]] = Math.max(maxId[+m[1]] || 0, +m[2]); });
const add = out.sort((a, b) => a.plies - b.plies).map(o => { const id = 'm' + o.plies + '-' + (maxId[o.plies] = (maxId[o.plies] || 0) + 1);
  const p = { id, plies: o.plies, k: o.k, sfen: o.sfen, solution: o.solution }; if (o.k >= 5) p.line = o.line; return p; });
for (const p of add) if (p.solution.split(' ').length !== p.plies) { console.error('手順の長さがおかしい', p.id); process.exit(1); }
const all = EX.concat(add).sort((a, b) => a.plies - b.plies || (+a.id.split('-')[1]) - (+b.id.split('-')[1]));
const OUT = path.join(ROOT, 'puzzles.js'); const src = fs.readFileSync(OUT, 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
fs.writeFileSync(OUT, head + 'window.PUZZLES = [\n' + all.map(p => JSON.stringify(p)).join(',\n') + '\n];\n');
console.error('書き込み', EX.length, '->', all.length);
