(function () {
  'use strict';
  var E = window.Shogi;
  var ALL = window.PUZZLES || [];
  var STORE_KEY = 'uaim.tsume.solved.v1';

  var $ = function (id) { return document.getElementById(id); };
  var elBoard = $('board'), elHand = $('hand'), elStatus = $('status'), elAnswer = $('answer');

  var levels = [];
  ALL.forEach(function (p) { if (levels.indexOf(p.plies) < 0) levels.push(p.plies); });
  levels.sort(function (a, b) { return a - b; });

  var state = {
    plies: levels[0], idx: 0, puzzle: null, start: null, pos: null,
    left: 0, sel: null, locked: false, done: false, mistakes: 0,
    last: null, hint: null, hintLevel: 0, gaveUp: false, timer: null
  };

  /* ---------- 保存 ---------- */
  function loadSolved() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveSolved(id) {
    var s = loadSolved(); s[id] = true;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* 保存できなくても遊べる */ }
  }

  /* ---------- 盤面の組み立て ---------- */
  var cells = [];
  (function buildBoard() {
    var i, f = $('files'), r = $('ranks');
    for (i = 0; i < 9; i++) {
      var s = document.createElement('span'); s.textContent = E.FW[9 - i]; f.appendChild(s);
      var q = document.createElement('span'); q.textContent = E.KJ[i + 1]; r.appendChild(q);
    }
    for (i = 0; i < 81; i++) {
      var c = document.createElement('div');
      c.className = 'cell'; c.dataset.sq = i; c.setAttribute('role', 'gridcell');
      c.tabIndex = -1;
      elBoard.appendChild(c); cells.push(c);
    }
  })();

  elBoard.addEventListener('click', function (ev) {
    var t = ev.target.closest('.cell');
    if (t) onCell(+t.dataset.sq);
  });
  elBoard.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      var t = ev.target.closest('.cell');
      if (t) { ev.preventDefault(); onCell(+t.dataset.sq); }
    }
  });
  elHand.addEventListener('click', function (ev) {
    var b = ev.target.closest('.hpiece');
    if (b) onHand(+b.dataset.t);
  });

  /* ---------- 駒の描画 ---------- */
  function pieceHTML(pc, extraCls) {
    var t = pc < 0 ? -pc : pc, side = pc > 0 ? 1 : -1;
    var name = E.PN[t];
    if (t === 8) name = side === 1 ? '王' : '玉';
    var pro = t > 8;
    var two = name.length === 2;
    var inner = two ? '<span>' + name[0] + '</span><span>' + name[1] + '</span>' : name;
    return '<div class="pw ' + (side === -1 ? 'def' : '') + '"><div class="piece' +
      (pro ? ' pro' : '') + (two ? ' two' : '') + '">' + inner + '</div></div>';
  }

  /* ---------- 画面更新 ---------- */
  function render() {
    var pos = state.pos, i;
    var tgt = (state.sel && state.sel.targets) || {};
    for (i = 0; i < 81; i++) {
      var pc = pos.board[i], c = cells[i];
      c.innerHTML = pc ? pieceHTML(pc) : '';
      var cls = 'cell';
      if (state.last === i) cls += ' last';
      if (state.sel && state.sel.from === i) cls += ' sel';
      if (tgt[i]) cls += ' tgt' + (pc ? ' occ' : '');
      if (state.hint && state.hint.cells.indexOf(i) >= 0) cls += ' hint';
      c.className = cls;
      c.setAttribute('aria-label', cellLabel(i, pc));
    }
    renderHand();
    renderStatus();
  }

  function cellLabel(i, pc) {
    var base = E.sqText(i);
    if (!pc) return base + ' 空き';
    var t = pc < 0 ? -pc : pc;
    var n = t === 8 ? (pc > 0 ? '王' : '玉') : E.PN[t];
    return base + ' ' + (pc > 0 ? '攻方の' : '玉方の') + n;
  }

  function renderHand() {
    var h = state.pos.hand[0], html = '', t, any = false;
    for (t = 7; t >= 1; t--) {
      if (!h[t]) continue;
      any = true;
      var on = state.sel && state.sel.drop === t;
      var hint = state.hint && state.hint.drop === t;
      html += '<button class="hpiece' + (on ? ' sel' : '') + (hint ? ' hint' : '') + '" data-t="' + t +
        '" aria-label="持ち駒 ' + E.PN[t] + ' ' + h[t] + '枚">' + pieceHTML(t) +
        (h[t] > 1 ? '<span class="n">' + h[t] + '</span>' : '') + '</button>';
    }
    elHand.innerHTML = any ? html : '<span class="none">なし</span>';
  }

  function setStatus(title, sub, kind) {
    elStatus.className = 'status' + (kind ? ' ' + kind : '');
    elStatus.innerHTML = '<div class="title">' + title + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '');
  }

  function renderStatus() {
    if (state.done || state.msgLock) return;
    setStatus('第' + (state.idx + 1) + '問 ・ ' + state.puzzle.plies + '手詰',
      '攻方の番です。あと ' + state.left + ' 手で詰ませてください。');
  }

  /* ---------- 選択 ---------- */
  function clearSel() { state.sel = null; }

  function select(sel) {
    var mvs = E.pseudoMoves(state.pos).filter(function (m) {
      return sel.drop ? m.drop === sel.drop : m.from === sel.from;
    });
    sel.targets = {};
    mvs.forEach(function (m) { (sel.targets[m.to] = sel.targets[m.to] || []).push(m); });
    state.sel = sel;
    state.hint = null;
  }

  function onCell(sq) {
    if (state.locked || state.done) return;
    var pc = state.pos.board[sq];
    if (state.sel && state.sel.targets[sq]) { tryMove(state.sel.targets[sq]); return; }
    if (pc > 0) {
      if (state.sel && state.sel.from === sq) clearSel(); else select({ from: sq });
    } else clearSel();
    state.msgLock = false;
    render();
  }

  function onHand(t) {
    if (state.locked || state.done) return;
    if (state.sel && state.sel.drop === t) clearSel(); else select({ drop: t });
    state.msgLock = false;
    render();
  }

  function tryMove(moves) {
    if (moves.length === 1) { playAttacker(moves[0]); return; }
    var pc = state.pos.board[moves[0].from];
    var t = pc < 0 ? -pc : pc;
    $('promoYes').innerHTML = pieceHTML(E.PROMO[t]) + '成る';
    $('promoNo').innerHTML = pieceHTML(t) + '成らない';
    $('promo').hidden = false;
    $('promoYes').onclick = function () { $('promo').hidden = true; playAttacker(moves.filter(function (m) { return m.promote; })[0]); };
    $('promoNo').onclick = function () { $('promo').hidden = true; playAttacker(moves.filter(function (m) { return !m.promote; })[0]); };
    $('promoYes').focus();
  }

  /* ---------- 指し手の処理 ---------- */
  function flash(msg, sub, kind) {
    state.msgLock = true;
    setStatus(msg, sub, kind || 'bad');
  }

  /* 手数が長い問題(11手詰以上)は、ブラウザで全部を探索すると重いので、
     残りが多いうちは事前に検証した手順(puzzle.line)で判定し、終盤(残り DEEP 手以下)は探索で判定する */
  var DEEP = 4;
  function lineMove(i) {
    var L = state.puzzle.line, x = L && L[i];
    return x ? { from: x[2] ? -1 : x[0], to: x[1], drop: x[2], promote: !!x[3] } : null;
  }
  function sameMove(a, b) { return !!b && a.to === b.to && (a.drop || 0) === (b.drop || 0) && (a.drop || a.from === b.from) && !!a.promote === !!b.promote; }
  function useLine(left) { return !!state.puzzle.line && left > DEEP; }

  function playAttacker(mv) {
    var pos = state.pos, np = E.applyMove(pos, mv);
    clearSel();
    if (!E.givesCheck(np)) {
      flash('王手になっていません', '詰将棋では、毎手かならず王手をかけます。');
      render(); return;
    }
    if (mv.drop === 1 && E.legalDefender(np).length === 0) {
      flash('打ち歩詰めは反則です', '歩を打って詰ませることはできません。');
      render(); return;
    }
    var okMove = useLine(state.left - 1) ? sameMove(mv, lineMove(2 * (state.puzzle.k - state.left))) : E.mateAfter(np, state.left - 1);
    if (!okMove) {
      state.mistakes++;
      flash('その手では詰みません', 'あと ' + state.left + ' 手以内に詰ませる手を探してください。(ミス ' + state.mistakes + ' 回)');
      render(); return;
    }
    state.msgLock = false;
    state.hint = null; state.hintLevel = 0;
    state.pos = np; state.last = mv.to; state.left--;
    var dm = E.legalDefender(np);
    if (dm.length === 0) { solved(); render(); return; }
    state.locked = true;
    setStatus('玉方の応手…', '', '');
    render();
    state.timer = setTimeout(function () {
      var dmv = useLine(state.left) ? lineMove(2 * (state.puzzle.k - state.left) - 1) : E.bestDefense(np, state.left).mv;
      state.pos = E.applyMove(np, dmv);
      state.last = dmv.to;
      state.locked = false;
      render();
    }, 520);
  }

  function solved() {
    state.done = true;
    if (!state.gaveUp) saveSolved(state.puzzle.id);
    var msg = state.mistakes === 0 ? 'ノーミスで正解です!' : '正解です! (ミス ' + state.mistakes + ' 回)';
    setStatus('詰み! ' + msg, state.puzzle.plies + '手詰を解きました。', 'ok');
    $('btnNext').focus();
    renderList(); renderProgress();
  }

  /* ---------- ヒント・答え ---------- */
  function onHint() {
    if (state.done || state.locked) return;
    var mv = useLine(state.left - 1) ? lineMove(2 * (state.puzzle.k - state.left)) : (E.winningMoves(state.pos, state.left)[0]);
    if (!mv) return;
    clearSel();
    if (state.hintLevel === 0) {
      state.hint = mv.drop ? { cells: [], drop: mv.drop } : { cells: [mv.from] };
      state.hintLevel = 1;
      flash(mv.drop ? 'ヒント: 持ち駒の ' + E.PN[mv.drop] + ' を使います' : 'ヒント: 青いマスの駒を動かします', 'もう一度押すと打つ場所(動かす先)も表示します。', '');
    } else {
      state.hint = mv.drop ? { cells: [mv.to], drop: mv.drop } : { cells: [mv.from, mv.to] };
      flash('ヒント: ' + E.moveText(state.pos, mv).replace('▲', ''), '青いマスです。', '');
    }
    render();
  }

  function onAnswer() {
    var text = state.puzzle.line ? state.puzzle.solution.split(' ').join('　')
      : E.principalVariation(state.start, state.puzzle.k).map(function (x) { return x.text; }).join('　');
    elAnswer.hidden = false;
    elAnswer.innerHTML = '<div class="cap">正解手順(玉方は最も長く抵抗する手)</div><div class="line">' + text + '</div>';
    state.gaveUp = true;
  }

  /* ---------- 問題の読み込み ---------- */
  function list() { return ALL.filter(function (p) { return p.plies === state.plies; }); }

  function load(idx) {
    var l = list();
    if (!l.length) return;
    state.idx = (idx + l.length) % l.length;
    var p = state.puzzle = l[state.idx];
    clearTimeout(state.timer);
    state.start = E.fromSfen(p.sfen);
    state.pos = state.start;
    state.left = p.k; state.sel = null; state.locked = false; state.done = false;
    state.mistakes = 0; state.last = null; state.hint = null; state.hintLevel = 0; state.gaveUp = false;
    state.msgLock = false;
    elAnswer.hidden = true; elAnswer.innerHTML = '';
    render(); renderList();
    try { history.replaceState(null, '', '#' + p.id); } catch (e) { /* file:// など */ }
  }

  function renderLevels() {
    var nav = $('levels'); nav.innerHTML = '';
    levels.forEach(function (pl) {
      var b = document.createElement('button');
      b.textContent = pl + '手詰';
      if (pl === state.plies) b.className = 'on';
      b.onclick = function () { state.plies = pl; renderLevels(); load(0); };
      nav.appendChild(b);
    });
  }

  function renderList() {
    var solvedMap = loadSolved(), box = $('plist'); box.innerHTML = '';
    list().forEach(function (p, i) {
      var b = document.createElement('button');
      b.textContent = i + 1;
      b.className = (i === state.idx ? 'cur ' : '') + (solvedMap[p.id] ? 'solved' : '');
      b.setAttribute('aria-label', '第' + (i + 1) + '問' + (solvedMap[p.id] ? ' 解答済み' : ''));
      b.onclick = function () { load(i); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      box.appendChild(b);
    });
  }

  function renderProgress() {
    var s = loadSolved(), n = ALL.filter(function (p) { return s[p.id]; }).length;
    $('progress').textContent = n + ' / ' + ALL.length + ' 問';
  }

  /* ---------- 起動 ---------- */
  $('btnHint').onclick = onHint;
  $('btnAnswer').onclick = onAnswer;
  $('btnReset').onclick = function () { load(state.idx); };
  $('btnPrev').onclick = function () { load(state.idx - 1); };
  $('btnNext').onclick = function () { load(state.idx + 1); };
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { $('promo').hidden = true; clearSel(); render(); } });

  if (!ALL.length) { setStatus('問題が読み込めませんでした', 'js/puzzles.js を確認してください。', 'bad'); return; }

  var h = (location.hash || '').replace('#', ''), startIdx = 0;
  ALL.forEach(function (p) { if (p.id === h) { state.plies = p.plies; startIdx = list().indexOf(p); } });
  renderLevels(); renderProgress(); load(startIdx);
})();
