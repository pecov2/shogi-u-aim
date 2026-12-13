// ext(手数を伸ばす生成器)の元にする問題を puzzles.js から無作為に選ぶ。usage: node seeds.js plies count > file
const path = require('path'); global.window = {}; require(path.join(__dirname, '..', '..', 'puzzles.js'));
const [pl, n] = process.argv.slice(2).map(Number);
const ps = window.PUZZLES.filter(p => p.plies === pl).map(p => p.sfen);
for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
console.log(ps.slice(0, n).join('\n'));
