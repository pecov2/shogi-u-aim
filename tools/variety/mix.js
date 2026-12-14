// 問題の並び順を、となりどうしで解いた感触が続かないように並べ替える(2026年12月)。番号(id)は変えない。
// 各手数で、今の並びをもとに、直前の数問と詰め上がり・玉の位置・初手・主役の駒がなるべくちがう問題を、少し先までの中から選んでいく。
// NEW_FROM に手数ごとの番号の境目を渡すと、それより大きい番号(新しく足した問題)を全体に散らす。
// usage: node tools/variety/mix.js '{"3":2700,...}' [--write]
const fs = require('fs'), path = require('path'); const K = require('./kind.js');
const ROOT = path.join(__dirname, '..', '..'); const OUT = path.join(ROOT, 'puzzles.js');
global.window = {}; require(OUT); const P = window.PUZZLES;
const NEW_FROM = JSON.parse(process.argv[2] || '{}'); const WIN = 40;
const num = p => +p.id.split('-')[1];
const out = []; const pls = [...new Set(P.map(p => p.plies))].sort((a, b) => a - b);
let before = 0, after = 0;
const pen = (a, b, w) => w * ((a.finish === b.finish ? 3 : 0) + (a.zone === b.zone ? 2 : 0) + (a.first === b.first ? 2 : 0) + (a.hero === b.hero ? 1 : 0) + (a.loose === b.loose ? 4 : 0));
for (const pl of pls) {
  const arr = P.filter(p => p.plies === pl).map(p => { const k = K.kinds(p); k.loose = K.feelLoose(p, k); return { p, k }; });
  const cut = NEW_FROM[pl] || Infinity; const old = arr.filter(x => num(x.p) <= cut), nw = arr.filter(x => num(x.p) > cut);
  // 新しい問題を古い問題のあいだに均等に入れる
  const q = []; let j = 0; for (let i = 0; i < old.length; i++) { q.push(old[i]); while (j < nw.length && (j + 1) * old.length <= (i + 1) * nw.length) q.push(nw[j++]); } while (j < nw.length) q.push(nw[j++]);
  const res = [];
  while (q.length) {
    let bi = 0, bs = Infinity;
    for (let i = 0; i < Math.min(WIN, q.length); i++) { let s = i * 0.05; for (let d = 1; d <= 4 && d <= res.length; d++) s += pen(q[i].k, res[res.length - d].k, 1 / d); if (s < bs) { bs = s; bi = i; } }
    res.push(q.splice(bi, 1)[0]);
  }
  const score = a => { let s = 0; for (let i = 1; i < a.length; i++) s += pen(a[i].k, a[i - 1].k, 1); return (s / Math.max(1, a.length - 1)).toFixed(2); };
  console.log(pl, 'となりの似ている度合い', score(arr), '->', score(res));
  out.push(...res.map(x => x.p));
}
if (out.length !== P.length) { console.error('数が合わない'); process.exit(1); }
if (process.argv.includes('--write')) {
  const src = fs.readFileSync(OUT, 'utf8'); const head = src.slice(0, src.indexOf('window.PUZZLES'));
  fs.writeFileSync(OUT, head + 'window.PUZZLES = [\n' + out.map(p => JSON.stringify(p)).join(',\n') + '\n];\n'); console.log('written');
}
