// finalize の速い版: 1問ずつ子プロセスで検証し、20 秒を超えたら不採用にする。usage: node finW.js cands.txt > out.jsonl
const fs = require('fs'); const { fork } = require('child_process');
if (process.argv[2] === '--worker') {
  const E = require(require('path').join(__dirname, '..', '..', 'shogi.js')); const DEEP = 4;
  process.on('message', ({ ln }) => {
    const [K, sfen, lineS, ties, npc, base] = ln.split('|'); const k = +K; let res = null;
    const pos0 = E.fromSfen(sfen); const line = lineS.split(';').filter(Boolean).map(s => s.split(',').map(Number));
    if (E.toSfen(pos0) === sfen && line.length === 2 * k - 1) {
      let pos = pos0, left = k, ok = true, texts = [], tA = 0, tD = 0, tH = 0;
      const mv = i => { const a = line[i]; return { from: a[2] ? -1 : a[0], to: a[1], drop: a[2], promote: !!a[3] }; };
      const same = (a, b) => a.to === b.to && (a.drop || 0) === (b.drop || 0) && (a.drop || a.from === b.from) && !!a.promote === !!b.promote;
      for (let i = 0; i < line.length; i += 2) {
        const am = mv(i);
        if (!E.legalAttacker(pos).some(m => same(m, am))) { ok = false; break; }
        const np = E.applyMove(pos, am); texts.push(E.moveText(pos, am));
        if (!(left - 1 > DEEP)) { let t = Date.now(); const okm = E.mateAfter(np, left - 1); tA = Math.max(tA, Date.now() - t); t = Date.now(); const w = E.winningMoves(pos, left); tH = Math.max(tH, Date.now() - t);
          if (!okm || w.length !== 1 || !same(w[0], am)) { ok = false; break; } }
        left--;
        const dm = E.legalDefender(np);
        if (i + 1 >= line.length) { if (dm.length !== 0) ok = false; for (let t = 1; t <= 7; t++) if (np.hand[0][t]) ok = false; break; }
        const dmv = mv(i + 1);
        if (!dm.some(m => same(m, dmv))) { ok = false; break; }
        if (!(left > DEEP)) { let t = Date.now(); const bd = E.bestDefense(np, left).mv; tD = Math.max(tD, Date.now() - t); if (!same(bd, dmv)) { ok = false; break; } }
        texts.push(E.moveText(np, dmv)); pos = E.applyMove(np, dmv);
      }
      if (ok) res = { plies: 2 * k - 1, k, sfen, solution: texts.join(' '), line, ties: +ties, npc: +npc, tA, tD, tH, base };
    }
    process.send({ res });
  });
  return;
}
const E = require(require('path').join(__dirname, '..', '..', 'shogi.js'));
global.window = {}; require(require('path').join(__dirname, '..', '..', 'puzzles.js'));
function boardOf(sfen) { const p = E.fromSfen(sfen); return { b: Array.from(p.board), h: Array.from(p.hand[0]) }; }
function mirror(x) { const b = new Array(81); for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) b[r * 9 + c] = x.b[r * 9 + 8 - c]; return { b, h: x.h }; }
function dist(a, b) { let d = 0; for (let i = 0; i < 81; i++) if (a.b[i] !== b.b[i]) { d++; if (d >= 3) return d; } for (let t = 1; t <= 7; t++) d += Math.abs(a.h[t] - b.h[t]); return d; }
function near(x, pool) { const xm = mirror(x); for (const y of pool) if (dist(x, y) < 3 || dist(xm, y) < 3) return true; return false; }
const pool = window.PUZZLES.map(p => boardOf(p.sfen));
const lines = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').filter(Boolean); const seen = new Set();
let w = null, idx = 0;
function spawn() { w = fork(__filename, ['--worker']); }
spawn();
function next() {
  while (idx < lines.length) { const ln = lines[idx++]; const sfen = ln.split('|')[1]; if (seen.has(sfen)) continue; seen.add(sfen);
    let x; try { x = boardOf(sfen); } catch (e) { continue; } if (near(x, pool)) continue;
    let done = false; const timer = setTimeout(() => { if (done) return; done = true; console.error('timeout', sfen); w.removeAllListeners('message'); w.kill('SIGKILL'); spawn(); next(); }, 20000);
    w.once('message', ({ res }) => { if (done) return; done = true; clearTimeout(timer); if (res) { pool.push(x); console.log(JSON.stringify(res)); } else console.error('ng', sfen); next(); });
    w.send({ ln }); return; }
  w.kill(); }
next();
