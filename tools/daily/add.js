// 毎日の自動追加: verify.js を通った候補から手数ごとに決まった数だけ選び、puzzles.js に足す。
// usage: node add.js YYYY-MM-DD ok.jsonl ...
// 選び方: 盤面チェック(sanity)、出題時の探索が速い(tA,tD<=1500ms, tH<=8000ms)、
//   既存の問題と似ているもの(tools/variety/feat.js の similar: 手順の形が同じ・後半の手順が同じ・玉から見た盤面の違いが2〜3か所以内。
//   平行移動と左右反転も同じとみなす)は除く。少ない種類(玉の位置・手筋)の問題を先に選び、同じなら玉方の同じ長さの応手が少なく駒の少ない順。
// 番号は整理で消した番号(alias.js)とも重ならないようにする。
// 足した問題には added に日付(日本時間)を入れる。サイトはこの日付で「今日の新作」を出す。
// どこかでおかしいところが見つかったら puzzles.js は書き換えずに 1 で終わる。足せる問題がなければ 3 で終わる。
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = path.join(ROOT, 'puzzles.js');
const E = require(path.join(ROOT, 'shogi.js')); const check = require('./sanity.js');
const F = require(path.join(ROOT, 'tools', 'variety', 'feat.js'));
global.window = {}; require(OUT); const EX = window.PUZZLES;
const AP = path.join(ROOT, 'alias.js'); if (fs.existsSync(AP)) require(AP); const ALIAS = window.PUZZLE_ALIAS || {};
const QUOTA = { 1: 2, 3: 2, 5: 2, 7: 2, 9: 1, 11: 1, 13: 1, 15: 1 };
const date = process.argv[2]; if (!/^\d{4}-\d\d-\d\d$/.test(date || '')) { console.error('日付がおかしい', date); process.exit(1); }
if (EX.some(p => p.added === date)) { console.error(date + ' の分はもう足してある'); process.exit(3); }
// 似ている問題の判定と種類の数
const infos = {}; const zc = {}, tc = {}; const bump = (o, pl, k) => { o[pl] = o[pl] || {}; o[pl][k] = (o[pl][k] || 0) + 1; };
const addInfo = (p, f) => { const i = F.info(p); (infos[p.plies] = infos[p.plies] || []).push(i); if (f) { bump(zc, p.plies, f.zone); f.tesuji.forEach(t => bump(tc, p.plies, t)); } };
const near = p => { const i = F.info(p); return (infos[p.plies] || []).some(y => F.similar(i, y)); };
const rarity = (pl, f) => Math.min(((zc[pl] || {})[f.zone] || 0), ...f.tesuji.filter(t => t !== '捨て駒').map(t => ((tc[pl] || {})[t] || 0)));
EX.forEach(p => addInfo(p, F.features(p)));
const exSf = new Set(EX.map(p => p.sfen)); const maxId = {};
EX.map(p => p.id).concat(Object.keys(ALIAS)).forEach(id => { const m = /^m(\d+)-(\d+)$/.exec(id); if (m) maxId[+m[1]] = Math.max(maxId[+m[1]] || 0, +m[2]); });
const cand = []; for (const f of process.argv.slice(3)) if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean)) { try { cand.push(JSON.parse(l)); } catch (e) { } }
const ok = cand.filter(o => QUOTA[o.plies] && o.tA <= 1500 && o.tD <= 1500 && o.tH <= 8000 && !exSf.has(o.sfen))
  .map(o => ({ ...o, q: (o.ties || 0) + 0.6 * o.npc, f: F.features(o) })).filter(o => o.f);
const cnt = {}, out = [];
// 1問足すたびに種類の数が変わるので、そのつど一番少ない種類の候補を選び直す
while (true) {
  let best = null;
  for (const o of ok) { if (o.used || (cnt[o.plies] || 0) >= QUOTA[o.plies]) continue; const r = rarity(o.plies, o.f);
    if (!best || o.plies < best.plies || (o.plies === best.plies && (r < best.r || (r === best.r && o.q < best.o.q)))) best = { o, r, plies: o.plies }; }
  if (!best) break; const o = best.o; o.used = true;
  if (check(o.sfen).length) continue;
  if (o.solution.split(' ').length !== o.plies || (o.k >= 5 && (!o.line || o.line.length !== o.plies))) continue;
  if (near(o)) continue;
  addInfo(o, o.f); cnt[o.plies] = (cnt[o.plies] || 0) + 1;
  const id = 'm' + o.plies + '-' + (maxId[o.plies] = (maxId[o.plies] || 0) + 1);
  const p = { id, plies: o.plies, k: o.k, sfen: o.sfen, solution: o.solution }; if (o.k >= 5) p.line = o.line;
  p.added = date; out.push(p);
}
console.error('候補', cand.length, '条件内', ok.length, '追加', JSON.stringify(cnt));
if (!out.length) process.exit(3);
const all = EX.concat(out); all.sort((a, b) => a.plies - b.plies || (+a.id.split('-')[1]) - (+b.id.split('-')[1]));
// 書く前に全体をもう一度確かめる
const ids = new Set(); let bad = 0;
for (const p of all) { if (ids.has(p.id)) { bad++; console.error('同じ番号', p.id); } ids.add(p.id); const e = check(p.sfen); if (e.length) { bad++; console.error('盤面', p.id, e.join(',')); } }
if (bad || all.length !== EX.length + out.length) { console.error('おかしいので足さない'); process.exit(1); }
const src = fs.readFileSync(OUT, 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
const text = head + 'window.PUZZLES = [\n' + all.map(p => JSON.stringify(p)).join(',\n') + '\n];\n';
global.window = {}; new Function('window', text)(global.window); if (window.PUZZLES.length !== all.length) { console.error('書き出しの確認に失敗'); process.exit(1); }
fs.writeFileSync(OUT, text);
console.log(out.map(p => p.id).join(' '));
