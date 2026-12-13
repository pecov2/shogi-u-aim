// index.html に書いてある詰将棋の問題数(タイトル・説明・og 画像の版番号など)を puzzles.js の数に合わせる。
// usage: node tools/daily/counts.js   (数を3桁区切りで出力する。og.jpg の描き直しに使う)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), F = path.join(ROOT, 'index.html');
global.window = {}; require(path.join(ROOT, 'puzzles.js')); const n = window.PUZZLES.length;
const c = n.toLocaleString('en-US');
let s = fs.readFileSync(F, 'utf8');
s = s.replace(/詰将棋( ?)[\d,]+問/g, '詰将棋$1' + c + '問')
  .replace(/(class="n-all">)\d+</g, '$1' + n + '<')
  .replace(/(id="total">)\d+</g, '$1' + n + '<')
  .replace(/og\.jpg\?v=\d+/g, 'og.jpg?v=' + n);
fs.writeFileSync(F, s);
console.log(c);
