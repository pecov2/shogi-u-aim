// ext(手数を伸ばす生成器)の元にする問題を、少ない種類(kind.js の rarity)の順に選ぶ。usage: node bases.js plies count [files.jsonl...] > file
// files を渡すと、verify.js を通った新しい候補(jsonl)も元に使う
const fs = require('fs'), path = require('path'); const K = require('./kind.js');
global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const [pl, n] = process.argv.slice(2, 4).map(Number);
const extra = []; for (const f of process.argv.slice(4)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) { try { extra.push(JSON.parse(l)); } catch (e) { } }
// 伸ばした先の手数(pl+2)の数え方で少ない順に並べる(詰め上がり・後半の手筋は伸ばしても残る)
const R = K.rarity(window.PUZZLES);
const arr = window.PUZZLES.filter(p => p.plies === pl).concat(extra.filter(p => p.plies === pl)).map(p => { const k = K.kinds(p); return k && { p, s: R.score({ plies: pl + 2 }, k) + Math.random() * 3 }; }).filter(Boolean);
arr.sort((a, b) => a.s - b.s); console.log(arr.slice(0, n).map(x => x.p.sfen).join('\n'));
