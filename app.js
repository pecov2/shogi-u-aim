(function () {
  'use strict';
  var E = window.Shogi;
  var TS = window.PUZZLES || [], HS = window.HISSHI || [];
  var SETS = { tsume: TS, hisshi: HS };
  var ALL = TS; // いま選んでいる種類の問題(詰将棋 / 必至)
  var NMATE = 2; // 必至のあと、攻方この手数以内に詰む(問題はこの条件で検証済み)
  var REFN = 4; // 間違えた手への受けを見せるとき、この手数(七手詰)まで詰みがないことを確かめる
  var STORE_KEY = 'uaim.tsume.solved.v1';
  // 似た問題を整理して消した番号 → 残した代表の番号(alias.js)。古いリンクと解いた記録をこちらへ案内する
  var ALIAS = window.PUZZLE_ALIAS || {};
  function realId(id) { return Object.prototype.hasOwnProperty.call(ALIAS, id) ? ALIAS[id] : id; }
  var REDUCE = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $ = function (id) { return document.getElementById(id); };
  var elBoard = $('board'), elHand = $('hand'), elStatus = $('status'), elAnswer = $('answer');
  var elWrap = $('boardwrap'), elStamp = $('stamp'), elKifu = $('kifu'), elMeter = $('meter');

  var levels = [];
  function setLevels() {
    levels = [];
    ALL.forEach(function (p) { if (levels.indexOf(p.plies) < 0) levels.push(p.plies); });
    levels.sort(function (a, b) { return a - b; });
  }
  setLevels();

  var KN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function kanjiNum(n) {
    if (n < 10) return KN[n];
    if (n < 20) return '十' + (n % 10 ? KN[n % 10] : '');
    if (n < 100) return KN[(n / 10) | 0] + '十' + (n % 10 ? KN[n % 10] : '');
    return KN[(n / 100) | 0] === '一' ? '百' + (n % 100 ? kanjiNum(n % 100) : '') : KN[(n / 100) | 0] + '百' + (n % 100 ? kanjiNum(n % 100) : '');
  }
  function levelName(pl) { return kanjiNum(pl) + (state.mode === 'hisshi' ? '手必至' : '手詰'); }

  var state = {
    mode: 'tsume', hstep: 0,
    plies: levels[0], idx: 0, puzzle: null, start: null, pos: null,
    left: 0, sel: null, locked: false, done: false, mistakes: 0,
    last: null, hint: null, hintLevel: 0, gaveUp: false, timer: null,
    kifu: [], anim: null, focus: 40
  };

  /* ---------- 保存 ---------- */
  // SOLVED: 答えを見ずに解いた問題(ミスやヒントがあっても)。CLEAN: ノーミス・ヒントなしで解いた問題。CLEAN の問題はもう出題しない(deck.js)
  var SOLVED = window.UaimDeck.store(STORE_KEY, ALIAS), CLEAN = window.UaimDeck.store('uaim.tsume.clean.v1', ALIAS);
  function loadSolved() { return SOLVED.load(); }
  function saveSolved(id) { SOLVED.mark(id); }
  function loadClean() { return CLEAN.load(); }
  // 間違えた手。このページを開いている間は、最初からやり直してもノーミスにはならない
  function miss() { state.mistakes++; CLEAN.taint(state.puzzle.id); }
  var HIST = []; // 「前へ」で戻るための、これまでに開いた問題(古い順)

  /* ---------- 駒音(音声ファイルなし。その場で合成する) ---------- */
  var SOUND_KEY = 'uaim.tsume.sound';
  var sound = true, AC = null;
  try { sound = localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) { /* なし */ }
  function koma(power) {
    if (!sound) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + 0.005, sr = AC.sampleRate, len = Math.floor(sr * 0.07), i;
      var buf = AC.createBuffer(1, len, sr), d = buf.getChannelData(0);
      for (i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 7);
      var src = AC.createBufferSource(); src.buffer = buf;
      var bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300; bp.Q.value = 0.9;
      var g = AC.createGain(); g.gain.value = 0.55 * power;
      src.connect(bp); bp.connect(g); g.connect(AC.destination); src.start(t);
      var o = AC.createOscillator(), g2 = AC.createGain();
      o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.05);
      g2.gain.setValueAtTime(0.22 * power, t); g2.gain.exponentialRampToValueAtTime(0.0008, t + 0.08);
      o.connect(g2); g2.connect(AC.destination); o.start(t); o.stop(t + 0.1);
    } catch (e) { /* 音が出なくても遊べる */ }
  }
  function komaLater(power) { setTimeout(function () { koma(power); }, REDUCE ? 0 : 230); }
  function renderSound() { $('btnSound').setAttribute('aria-pressed', sound ? 'true' : 'false'); $('btnSound').setAttribute('aria-label', '駒音 ' + (sound ? 'オン' : 'オフ')); }

  /* ---------- 盤面の組み立て ---------- */
  var cells = [];
  var STARS = [20, 23, 47, 50]; // 星(3三・6三・3六・6六 の交点)は、このマスの右下の角
  (function buildBoard() {
    var i, f = $('files'), r = $('ranks');
    for (i = 0; i < 9; i++) {
      var s = document.createElement('span'); s.textContent = 9 - i; f.appendChild(s);
      var q = document.createElement('span'); q.textContent = E.KJ[i + 1]; r.appendChild(q);
    }
    for (i = 0; i < 81; i++) {
      var c = document.createElement('div');
      c.className = 'cell'; c.dataset.sq = i; c.setAttribute('role', 'gridcell');
      c.tabIndex = i === state.focus ? 0 : -1;
      elBoard.appendChild(c); cells.push(c);
    }
  })();

  elBoard.addEventListener('click', function (ev) {
    var t = ev.target.closest('.cell');
    if (t) { setFocus(+t.dataset.sq, false); onCell(+t.dataset.sq); }
  });
  elBoard.addEventListener('keydown', function (ev) {
    var t = ev.target.closest('.cell');
    if (!t) return;
    var sq = +t.dataset.sq, r = (sq / 9) | 0, c = sq % 9;
    var mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    if (mv) {
      ev.preventDefault();
      r = Math.max(0, Math.min(8, r + mv[0])); c = Math.max(0, Math.min(8, c + mv[1]));
      setFocus(r * 9 + c, true);
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault(); onCell(sq);
    }
  });
  function setFocus(sq, move) {
    cells[state.focus].tabIndex = -1;
    state.focus = sq; cells[sq].tabIndex = 0;
    if (move) cells[sq].focus();
  }
  elHand.addEventListener('click', function (ev) {
    var b = ev.target.closest('.hpiece');
    if (b) onHand(+b.dataset.t);
  });

  /* ---------- 駒の描画 ---------- */
  function pieceHTML(pc) {
    var t = pc < 0 ? -pc : pc, side = pc > 0 ? 1 : -1;
    var name = E.PN[t];
    if (t === 8) name = side === 1 ? '王' : '玉';
    var pro = t > 8;
    var base = pro ? E.UNPROMO[t] : t;
    var two = name.length === 2;
    var inner = two ? '<span>' + name[0] + '</span><span>' + name[1] + '</span>' : name;
    return '<div class="pw t' + base + (side === -1 ? ' def' : ' att') + '"><div class="piece' +
      (pro ? ' pro' : '') + (two ? ' two' : '') + '">' + inner + '</div></div>';
  }

  /* ---------- 画面更新 ---------- */
  function render() {
    var pos = state.pos, i;
    var tgt = (state.sel && state.sel.targets) || {};
    for (i = 0; i < 81; i++) {
      var pc = pos.board[i], c = cells[i];
      var html = pc ? pieceHTML(pc) : '';
      if (c._pc !== pc) { c.innerHTML = html; c._pc = pc; }
      var cls = 'cell';
      if (STARS.indexOf(i) >= 0) cls += ' star';
      if (state.last === i) cls += ' last';
      if (state.sel && state.sel.from === i) cls += ' sel';
      if (tgt[i]) cls += ' tgt' + (pc ? ' occ' : '');
      if (state.hint && state.hint.cells.indexOf(i) >= 0) cls += ' hint';
      c.className = cls;
      c.setAttribute('aria-label', cellLabel(i, pc) + (tgt[i] ? '(ここに指せます)' : ''));
    }
    var isDrop = !!(state.sel && state.sel.drop), allEmpty = false;
    if (isDrop) {
      allEmpty = true;
      for (i = 0; i < 81; i++) if (!pos.board[i] && !tgt[i]) { allEmpty = false; break; }
    }
    elBoard.classList.toggle('drop', isDrop);
    elBoard.classList.toggle('drop-all', isDrop && allEmpty);
    renderHand();
    renderStatus();
    renderMeter();
    playAnim();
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
      html += '<button type="button" class="hpiece' + (on ? ' sel' : '') + (hint ? ' hint' : '') + '" data-t="' + t +
        '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="持ち駒 ' + E.PN[t] + ' ' + h[t] + '枚">' + pieceHTML(t) +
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
    var played = state.kifu.length, p = state.puzzle;
    if (p.seq) {
      if (played === 0) {
        setStatus('<span class="nm">' + levelName(p.plies) + '　第' + (state.idx + 1) + '問</span><span class="yt">あなたの番です</span>',
          p.n === 1 ? '玉方がどう受けても次に詰む形(必至)を、一手で作ってください。'
            : p.n === 3 ? 'あなた → 玉方 → あなた の3手で、必至をかけてください。どの手も王手でも王手でなくてもかまいません。'
            : p.n + '手目で必至をかけてください(あなたの手は ' + ((p.n + 1) / 2) + ' 回)。どの手も王手でも王手でなくてもかまいません。');
      } else if (inHisshi()) {
        var toH = p.seq.length - 2 - state.hstep;
        setStatus('あなたの番です', toH ? '必至まで、あと ' + (toH + 1) + ' 手です。' : '次の一手で必至をかけます。');
      } else if (state.left === p.k) {
        setStatus('あなたの番です', '必至がかかっています。玉方の受けを見て、王手で ' + (2 * p.k - 1) + ' 手で詰ませてください。');
      } else {
        setStatus('あなたの番です', '残り ' + (2 * state.left - 1) + ' 手。王手を続けてください。');
      }
      return;
    }
    if (played === 0) {
      setStatus('<span class="nm">' + levelName(state.puzzle.plies) + '　第' + (state.idx + 1) + '問</span><span class="yt">あなたの番です</span>',
        '王手を続けて、' + state.puzzle.plies + '手で玉を詰ませてください。');
    } else {
      setStatus('あなたの番です', '残り ' + (state.puzzle.plies - played) + ' 手。王手を続けてください。');
    }
  }

  function renderMeter() {
    var p = state.puzzle, total = p.seq ? p.seq.length + 2 * p.k - 1 : p.plies, played = state.kifu.length, html = '', i;
    var left = Math.max(0, total - played);
    html += '<span class="lab">残り<b>' + left + '</b>手</span><span class="bars">';
    for (i = 0; i < total; i++) {
      var cls = i < played ? (i % 2 ? 'd' : 'a') : (i === played && !state.done ? 'now' : '');
      html += '<i class="' + cls + '"></i>';
    }
    elMeter.innerHTML = html + '</span>';
    elMeter.classList.toggle('done', !!state.done);
  }

  function renderKifu() {
    $('kifuCount').textContent = state.kifu.length ? state.kifu.length + ' 手' : '';
    if (!state.kifu.length) { elKifu.classList.remove('over'); elKifu.innerHTML = '<li class="empty">まだ指していません</li>'; return; }
    elKifu.innerHTML = state.kifu.map(function (k, i) {
      return '<li class="' + (i % 2 ? 'd' : 'a') + '"><small>' + (i + 1) + '</small>' + k.replace('(', '（').replace(')', '）') + '</li>';
    }).join('');
    elKifu.scrollTop = elKifu.scrollHeight;
    elKifu.classList.toggle('over', elKifu.scrollTop > 4);
  }

  /* ---------- 駒の動き(指した駒が元の場所から滑ってくる) ---------- */
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function playAnim() {
    var a = state.anim; state.anim = null;
    if (!a || REDUCE) return;
    var pw = cells[a.to].querySelector('.pw');
    if (!pw || !pw.animate) return;
    var to = rectOf(cells[a.to]);
    var dx = a.from.x - to.x, dy = a.from.y - to.y;
    try {
      pw.animate([
        { translate: dx + 'px ' + dy + 'px', scale: a.drop ? '1.12' : '1.06', zIndex: 4 },
        { translate: '0px 0px', scale: '1', zIndex: 4 }
      ], { duration: a.drop ? 320 : 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } catch (e) { /* 古いブラウザは動きなしで表示 */ }
  }
  function enterAnim() {
    if (REDUCE) return;
    var n = 0;
    cells.forEach(function (c, i) {
      var pw = c.querySelector('.pw');
      if (!pw || !pw.animate) return;
      try {
        pw.animate([{ opacity: 0, translate: '0px -10px' }, { opacity: 1, translate: '0px 0px' }],
          { duration: 360, delay: 40 + (n++) * 35, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      } catch (e) { /* なし */ }
    });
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

  var lastFocus = null;
  function tryMove(moves) {
    if (moves.length === 1) { playAttacker(moves[0]); return; }
    var pc = state.pos.board[moves[0].from];
    var t = pc < 0 ? -pc : pc;
    $('promoYes').innerHTML = pieceHTML(E.PROMO[t]) + '成る';
    $('promoNo').innerHTML = pieceHTML(t) + '成らない';
    lastFocus = document.activeElement;
    $('promo').hidden = false;
    $('promoYes').onclick = function () { closePromo(); playAttacker(moves.filter(function (m) { return m.promote; })[0]); };
    $('promoNo').onclick = function () { closePromo(); playAttacker(moves.filter(function (m) { return !m.promote; })[0]); };
    $('promoYes').focus();
  }
  function closePromo() {
    $('promo').hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  // 成りの選択をやめる: 駒は動かさず、選択も解いて元の局面に戻す(手番はそのまま)
  function cancelPromo() { closePromo(); clearSel(); if (state.pos) render(); }
  $('promoCancel').addEventListener('click', cancelPromo);
  $('promo').addEventListener('click', function (ev) { if (ev.target === $('promo')) cancelPromo(); });

  /* ---------- 指し手の処理 ---------- */
  function flash(msg, sub, kind) {
    state.msgLock = true;
    setStatus(msg, sub, kind === undefined ? 'bad' : kind);
  }
  function shake(sq) {
    if (REDUCE) return;
    elWrap.classList.remove('shake'); void elWrap.offsetWidth; elWrap.classList.add('shake');
    if (sq >= 0) { var c = cells[sq]; c.classList.remove('miss'); void c.offsetWidth; c.classList.add('miss'); }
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

  function fromPoint(mv) {
    if (mv.drop) {
      var hb = elHand.querySelector('[data-t="' + mv.drop + '"]');
      return hb ? rectOf(hb) : rectOf(cells[mv.to]);
    }
    return rectOf(cells[mv.from]);
  }

  /* ---------- 必至 ---------- */
  function inHisshi() { return !!state.puzzle.seq && state.hstep < state.puzzle.seq.length; }
  function seqMove(i) {
    var x = state.puzzle.seq[i];
    return x ? { from: x[2] ? -1 : x[0], to: x[1], drop: x[2], promote: !!x[3] } : null;
  }
  function defOrder(np, m) {
    var k = E.kingSq(np.board);
    if (!m.drop) return m.from === k ? 0 : np.board[m.to] > 0 ? 1 : 2;
    var d = Math.max(Math.abs(((m.to / 9) | 0) - ((k / 9) | 0)), Math.abs(m.to % 9 - k % 9));
    return d <= 1 ? 3 : d <= 2 ? 4 : 5;
  }
  /* 間違えた手のとき、玉方の受けを1つ探して見せる。浅く探して候補を見つけ、七手詰まで詰みがないことを確かめる(時間がかかればあきらめる) */
  function canMate(pos, n, budget) {
    E.setSearch({ tt: true, budget: budget });
    try { return E.attackerCanMate(pos, n); } catch (e) { return null; } finally { E.setSearch(null); }
  }
  function refute(np) {
    var dm = E.legalDefender(np).sort(function (a, b) { return defOrder(np, a) - defOrder(np, b); }), t0 = Date.now(), i, nx;
    for (i = 0; i < dm.length && Date.now() - t0 < 400; i++) {
      nx = E.applyMove(np, dm[i]);
      if (canMate(nx, NMATE, 20000) !== false) continue;
      if (canMate(nx, REFN, 40000) === false) return dm[i];
    }
    return null;
  }
  function playHisshi(mv) {
    var p = state.puzzle, pos = state.pos, np = E.applyMove(pos, mv), exp = seqMove(state.hstep);
    var first = state.hstep < p.seq.length - 2; // 必至より前の手
    clearSel();
    if (!sameMove(mv, exp)) {
      miss();
      var miss = '(ミス ' + state.mistakes + ' 回)';
      if (first) flash('その手では必至まで届きません', '玉方の応手のあと、受けのない形が作れません。別の手を探してください' + miss + '。');
      else {
        var r = refute(np);
        flash('その手では受けがあります', (r ? '例えば ' + E.moveText(np, r).replace('(', '（').replace(')', '）') + ' と受けられます。' : '玉方に受けられます。') +
          '別の手を探してください' + miss + '。');
      }
      render(); shake(mv.to); return;
    }
    var isH = state.hstep === p.seq.length - 2; // この手で必至
    state.hint = null; state.hintLevel = 0;
    state.anim = { from: fromPoint(mv), to: mv.to, drop: !!mv.drop };
    state.kifu.push(E.moveText(pos, mv));
    state.pos = np; state.last = mv.to; state.hstep++;
    renderKifu();
    komaLater(1);
    state.locked = true; state.msgLock = true;
    if (isH) {
      setStatus('必至です', '玉方は何を指しても、次に詰みます。いちばん長く粘る手を指してきます…', 'ok');
      elWrap.classList.remove('hisshi'); void elWrap.offsetWidth; elWrap.classList.add('hisshi');
    } else setStatus('玉方が考えています…', '', '');
    render();
    state.timer = setTimeout(function () {
      var dmv = seqMove(state.hstep);
      state.anim = { from: { x: rectOf(cells[dmv.to]).x, y: elBoard.getBoundingClientRect().top - 30 }, to: dmv.to, drop: !!dmv.drop };
      if (!dmv.drop) state.anim.from = rectOf(cells[dmv.from]);
      state.kifu.push(E.moveText(np, dmv));
      state.pos = E.applyMove(np, dmv);
      state.last = dmv.to; state.hstep++;
      state.locked = false; state.msgLock = false;
      renderKifu(); render(); komaLater(0.7);
    }, isH ? 1100 : 560);
  }

  function playAttacker(mv) {
    if (inHisshi()) { playHisshi(mv); return; }
    var pos = state.pos, np = E.applyMove(pos, mv);
    clearSel();
    if (!E.givesCheck(np)) {
      flash('王手になっていません', state.puzzle.seq ? '必至のあとは、王手をかけて詰ませます。' : '詰将棋では、毎手かならず王手をかけます。');
      render(); shake(mv.to); return;
    }
    if (mv.drop === 1 && E.legalDefender(np).length === 0) {
      flash('打ち歩詰めは反則です', '歩を打って詰ませることはできません。');
      render(); shake(mv.to); return;
    }
    var okMove = useLine(state.left - 1) ? sameMove(mv, lineMove(2 * (state.puzzle.k - state.left))) : E.mateAfter(np, state.left - 1);
    if (!okMove) {
      miss();
      flash('その手では詰みません', '王手にはなっていますが、玉に逃げられます。別の手を探してください(ミス ' + state.mistakes + ' 回)。');
      render(); shake(mv.to); return;
    }
    state.msgLock = false;
    state.hint = null; state.hintLevel = 0;
    state.anim = { from: fromPoint(mv), to: mv.to, drop: !!mv.drop };
    state.kifu.push(E.moveText(pos, mv));
    state.pos = np; state.last = mv.to; state.left--;
    renderKifu();
    komaLater(1);
    var dm = E.legalDefender(np);
    if (dm.length === 0) { render(); solved(); return; }
    state.locked = true;
    setStatus('玉方が考えています…', '', '');
    state.msgLock = true;
    render();
    state.timer = setTimeout(function () {
      var dmv = useLine(state.left) ? lineMove(2 * (state.puzzle.k - state.left) - 1) : E.bestDefense(np, state.left).mv;
      state.anim = { from: dmv.drop ? rectOf(elBoard) : rectOf(cells[dmv.from]), to: dmv.to, drop: !!dmv.drop };
      if (dmv.drop) state.anim.from = { x: rectOf(cells[dmv.to]).x, y: elBoard.getBoundingClientRect().top - 30 };
      state.kifu.push(E.moveText(np, dmv));
      state.pos = E.applyMove(np, dmv);
      state.last = dmv.to;
      state.locked = false;
      state.msgLock = false;
      renderKifu();
      render();
      komaLater(0.7);
    }, 560);
  }

  function solved() {
    state.done = true;
    var id = state.puzzle.id, clean = !state.gaveUp && !CLEAN.tainted(id);
    if (!state.gaveUp) saveSolved(id);
    if (clean) CLEAN.mark(id);
    elWrap.classList.remove('hisshi');
    var msg = state.gaveUp ? '答えを見て詰ませました' : state.mistakes ? '正解です(ミス ' + state.mistakes + ' 回)'
      : state.usedHint ? 'ヒントを使って正解です' : clean ? 'ノーミスで正解です' : '正解です(やり直す前にミスがありました)';
    var left = CLEAN.open(list()).length;
    setStatus('詰み。' + msg, levelName(state.puzzle.plies) + ' 第' + (state.idx + 1) + '問を解きました。' +
      (!clean ? 'ノーミスで解けるまで、また出題されます。' : left ? 'この問題はもう出題されません。' : 'これで' + levelName(state.plies) + 'は、すべてノーミスで解きました。'), 'ok');
    renderMeter();
    elWrap.classList.add('mated');
    elStamp.classList.remove('on'); void elStamp.offsetWidth; elStamp.classList.add('on');
    setTimeout(function () { koma(1.5); }, REDUCE ? 260 : 520);
    $('btnNext').classList.add('ready');
    $('btnHint').disabled = true;
    $('btnNext').focus({ preventScroll: true });
    renderList(); renderProgress(); renderLevels(); renderJump();
  }

  /* ---------- ヒント・答え ---------- */
  function onHint() {
    if (state.done || state.locked) return;
    var mv = inHisshi() ? seqMove(state.hstep) : useLine(state.left - 1) ? lineMove(2 * (state.puzzle.k - state.left)) : (E.winningMoves(state.pos, state.left)[0]);
    if (!mv) return;
    clearSel();
    state.usedHint = true; CLEAN.taint(state.puzzle.id);
    if (state.hintLevel === 0) {
      state.hint = mv.drop ? { cells: [], drop: mv.drop } : { cells: [mv.from] };
      state.hintLevel = 1;
      flash(mv.drop ? 'ヒント: 持駒の' + E.PN[mv.drop] + 'を使います' : 'ヒント: 朱色の枠の駒を動かします', 'もう一度押すと、指す場所も示します。', 'hint');
    } else {
      state.hint = mv.drop ? { cells: [mv.to], drop: mv.drop } : { cells: [mv.from, mv.to] };
      flash('ヒント: ' + E.moveText(state.pos, mv).replace('▲', ''), '朱色の枠のマスです。', 'hint');
    }
    render();
  }

  function onAnswer() {
    var moves = (state.puzzle.line || state.puzzle.seq) ? state.puzzle.solution.split(' ')
      : E.principalVariation(state.start, state.puzzle.k).map(function (x) { return x.text; });
    elAnswer.hidden = false;
    elAnswer.innerHTML = '<div class="cap">正解手順 ・ 玉方は' + (state.puzzle.seq ? '必至のあと、いちばん長く粘る手' : 'いちばん長く逃げる手') + '</div><div class="line">' +
      moves.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div>';
    state.gaveUp = true; CLEAN.taint(state.puzzle.id);
  }

  /* ---------- 問題の読み込み ---------- */
  function list() { return ALL.filter(function (p) { return p.plies === state.plies; }); }

  function load(idx, back) {
    var l = list();
    if (!l.length) return;
    var prev = state.puzzle;
    state.idx = (idx + l.length) % l.length;
    var p = state.puzzle = l[state.idx];
    if (prev && prev !== p && !back) { HIST.push(prev.id); if (HIST.length > 200) HIST.shift(); }
    CLEAN.seen(p.id);
    $('btnPrev').disabled = !HIST.length;
    $('cleared').hidden = true;
    state.usedHint = false;
    clearTimeout(state.timer);
    state.start = E.fromSfen(p.sfen);
    state.pos = state.start;
    state.left = p.k; state.sel = null; state.locked = false; state.done = false;
    state.hstep = 0; elWrap.classList.remove('hisshi');
    state.mistakes = 0; state.last = null; state.hint = null; state.hintLevel = 0; state.gaveUp = false;
    state.msgLock = false; state.kifu = []; state.anim = null;
    elAnswer.hidden = true; elAnswer.innerHTML = '';
    elWrap.classList.remove('mated'); elStamp.classList.remove('on');
    $('btnNext').classList.remove('ready');
    $('btnHint').disabled = false;
    cells.forEach(function (c) { c._pc = undefined; });
    render(); renderKifu(); renderList(); renderTitle(); renderJump(); enterAnim();
    try { history.replaceState(null, '', '#' + p.id); } catch (e) { /* file:// など */ }
  }

  function renderTitle() {
    var a = $('vLevel'), b = $('vNo');
    a.textContent = levelName(state.plies);
    b.innerHTML = '第<span class="tcy">' + (state.idx + 1) + '</span>問';
    [a, b].forEach(function (el) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); });
    document.title = levelName(state.plies) + ' 第' + (state.idx + 1) + '問 | ' + (state.mode === 'hisshi' ? '必至 ' : '詰将棋 ') + ALL.length + '問 | U-AIM';
  }

  function setMode(m) {
    if (!SETS[m] || !SETS[m].length) return;
    state.mode = m; ALL = SETS[m]; setLevels();
    if (levels.indexOf(state.plies) < 0) state.plies = levels[0];
    document.body.classList.toggle('m-hisshi', m === 'hisshi');
    $('defNote').textContent = m === 'hisshi' ? '受けや合駒に使います' : '合駒に使います';
  }
  function renderModes() {
    [].forEach.call(document.querySelectorAll('.mode'), function (b) {
      var on = b.dataset.mode === state.mode;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  [].forEach.call(document.querySelectorAll('.mode'), function (b) {
    if (!SETS[b.dataset.mode].length) { b.hidden = true; return; }
    b.onclick = function () {
      if (state.mode === b.dataset.mode) return;
      setMode(b.dataset.mode);
      renderModes(); renderProgress(); startLevel(firstOpenLevel());
    };
  });

  function renderLevels() {
    var nav = $('levels'), s = loadClean(); nav.innerHTML = '';
    levels.forEach(function (pl) {
      var ps = ALL.filter(function (p) { return p.plies === pl; });
      var n = ps.filter(function (p) { return s[p.id]; }).length;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lv' + (pl === state.plies ? ' on' : '') + (n === ps.length ? ' done' : '');
      b.setAttribute('aria-pressed', pl === state.plies ? 'true' : 'false');
      b.innerHTML = '<b>' + levelName(pl) + '</b><small>' + n + ' / ' + ps.length + '</small><i style="--p:' + (100 * n / ps.length) + '%"></i>';
      b.onclick = function () { if (state.plies === pl) return; startLevel(pl); };
      nav.appendChild(b);
    });
    var on = nav.querySelector('.on');
    if (on && nav.scrollWidth > nav.clientWidth) var off = on.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
    nav.scrollLeft = Math.max(0, innerWidth < 760 ? off - (nav.clientWidth - on.offsetWidth) / 2 : off - 24);
  }

  function renderCounts() {
    [].forEach.call(document.querySelectorAll('.n-all'), function (el) { el.textContent = TS.length; });
    [].forEach.call(document.querySelectorAll('.n-hs'), function (el) { el.textContent = HS.length; });
  }

  function renderList() {
    var solvedMap = loadSolved(), cleanMap = loadClean(), box = $('plist'); box.innerHTML = '';
    var l = list(), n = 0;
    l.forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = i + 1;
      var c = !!cleanMap[p.id], t = !c && !!solvedMap[p.id];
      if (c) n++;
      b.className = (i === state.idx ? 'cur ' : '') + (c ? 'solved ' : t ? 'tried ' : '') + (isNew(p) ? 'new' : '');
      b.setAttribute('aria-label', '第' + (i + 1) + '問' + (isNew(p) ? ' 新作' : '') + (c ? ' ノーミスで解答済み' : t ? ' 解いたことあり' : ''));
      if (i === state.idx) b.setAttribute('aria-current', 'true');
      b.onclick = function () { load(i); window.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); };
      box.appendChild(b);
    });
    /* 問題が多いので一覧は枠の中でスクロールする。今の問題が見える位置に合わせる */
    var curB = box.querySelector('.cur');
    if (curB) box.scrollTop = Math.max(0, curB.offsetTop - box.clientHeight / 2 + curB.offsetHeight / 2);
    $('plistSub').textContent = levelName(state.plies) + 'は全' + l.length + '問。ノーミスで解いた ' + n + ' 問(朱の印)はもう出題されず、残りは ' + (l.length - n) +
      ' 問です。枠だけの印は、ミスやヒントありで解いた問題です。番号を押すと、どの問題でも開けます。';
    $('btnClearLv').textContent = levelName(state.plies) + 'の記録を消す';
    $('btnClearAll').textContent = (state.mode === 'hisshi' ? '必至' : '詰将棋') + 'の記録をすべて消す';
    $('pfLabel').textContent = levelName(state.plies) + 'の進み具合';
    $('pfDone').textContent = n; $('pfAll').textContent = l.length;
    $('pfBar').style.width = (100 * n / l.length) + '%';
    renderShinsaku();
  }

  /* 毎日の自動追加(tools/daily)で足した問題には added(日本時間の日付)がある。
     一番新しい日付の問題を「今日の新作」として盤の上に並べる。その日でなければ日付を出す */
  var NEWEST = '';
  TS.forEach(function (p) { if (p.added && p.added > NEWEST) NEWEST = p.added; });
  function isNew(p) { return !!NEWEST && p.added === NEWEST; }
  function todayJST() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }
  function renderShinsaku() {
    var box = $('shinsaku'); if (!box) return;
    var ps = state.mode === 'tsume' ? TS.filter(isNew) : [];
    box.hidden = !ps.length; if (!ps.length) return;
    var d = NEWEST.split('-');
    $('ssH').textContent = NEWEST === todayJST() ? '今日の新作' : '新作 ' + (+d[1]) + '月' + (+d[2]) + '日';
    var s = loadClean(), lst = $('ssList'); lst.innerHTML = '';
    ps.forEach(function (p) {
      var no = TS.filter(function (x) { return x.plies === p.plies; }).indexOf(p) + 1;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = (state.puzzle === p ? 'on ' : '') + (s[p.id] ? 'solved' : '');
      b.innerHTML = '<b>' + kanjiNum(p.plies) + '手詰</b>第' + no + '問';
      if (state.puzzle === p) b.setAttribute('aria-current', 'true');
      b.onclick = function () { openById(p.id); };
      lst.appendChild(b);
    });
  }

  /* ---------- 出題(ランダム。ノーミスで解いた問題は出さない) ---------- */
  function levelOpen(pl, s) { return CLEAN.open(ALL.filter(function (p) { return p.plies === pl; }), s); }
  function firstOpenLevel() {
    var s = loadClean();
    for (var i = 0; i < levels.length; i++) if (levelOpen(levels[i], s).length) return levels[i];
    return levels[0];
  }
  // 今の手数のあとで、まだ問題が残っている手数(一周する)
  function nextOpenLevel() {
    var s = loadClean(), i = levels.indexOf(state.plies), j;
    for (j = 1; j < levels.length; j++) {
      var pl = levels[(i + j) % levels.length];
      if (levelOpen(pl, s).length) return pl;
    }
    return null;
  }
  function startLevel(pl) {
    state.plies = pl; renderLevels();
    var l = list(), p = CLEAN.pick(l, null);
    load(p ? l.indexOf(p) : Math.floor(Math.random() * l.length));
    if (!p) showCleared();
  }
  function goNext() {
    var l = list(), p = CLEAN.pick(l, state.puzzle);
    if (!p) { showCleared(); return; }
    var same = p === state.puzzle;
    load(l.indexOf(p));
    if (same && l.length > 1) flash('残っているのはこの問題だけです', 'ノーミスで解くと、' + levelName(state.plies) + 'はすべて解き終わりです。', 'hint');
  }
  function goPrev() {
    var id = HIST.pop();
    if (id) openById(id, true);
    $('btnPrev').disabled = !HIST.length;
  }
  function showCleared() {
    var other = nextOpenLevel(), box = $('cleared'), kind = state.mode === 'hisshi' ? '必至' : '詰将棋';
    clearTimeout(state.timer); state.locked = false; state.msgLock = true;
    setStatus(other ? levelName(state.plies) + 'は、すべてノーミスで解きました' : kind + 'は、全問ノーミスで解きました',
      other ? 'ほかの手数に進むか、記録を消してもう一度解けます。' : '記録を消すと、また最初から出題されます。', 'ok');
    box.innerHTML = '';
    if (other) {
      var a = document.createElement('button');
      a.type = 'button'; a.className = 'primary';
      a.innerHTML = '<span>' + levelName(other) + 'へ(残り ' + levelOpen(other).length + ' 問)</span><span aria-hidden="true">→</span>';
      a.onclick = function () { startLevel(other); };
      box.appendChild(a);
    }
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = other ? levelName(state.plies) + 'の記録を消す' : kind + 'の記録をすべて消す';
    b.onclick = other ? clearLevel : clearAll;
    box.appendChild(b);
    box.hidden = false;
  }
  function renderJump() {
    var b = $('btnJump'), cur = state.puzzle;
    var rest = CLEAN.open(list()).filter(function (p) { return p !== cur; }).length;
    var other = rest ? null : nextOpenLevel();
    if (!other) { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = '<span>次の手数へ</span>' + levelName(other) + '(残り ' + levelOpen(other).length + ' 問) <span aria-hidden="true">→</span>';
    b.onclick = function () { startLevel(other); };
  }
  /* 記録を消す(ノーミスの記録と解いた記録の両方) */
  function clearRecords(ps, what) {
    if (!window.confirm(what + 'の解いた記録(' + ps.length + ' 問ぶん)を消します。消すと、ノーミスで解いた問題もまた出題されます。よろしいですか?')) return;
    var ids = ps.map(function (p) { return p.id; });
    CLEAN.forget(ids); SOLVED.forget(ids);
    renderProgress();
    if (!$('cleared').hidden) { startLevel(state.plies); return; }
    renderLevels(); renderList(); renderJump();
  }
  function clearLevel() { clearRecords(list(), levelName(state.plies)); }
  function clearAll() { clearRecords(ALL, state.mode === 'hisshi' ? '必至' : '詰将棋'); }
  $('btnClearLv').onclick = clearLevel;
  $('btnClearAll').onclick = clearAll;

  function renderProgress() {
    var s = loadClean(), n = ALL.filter(function (p) { return s[p.id]; }).length;
    $('progress').textContent = n;
    $('total').textContent = ALL.length;
    $('progressBar').style.width = (100 * n / ALL.length) + '%';
  }

  /* ---------- 起動 ---------- */
  $('btnHint').onclick = onHint;
  $('btnSound').onclick = function () {
    sound = !sound;
    try { localStorage.setItem(SOUND_KEY, sound ? '1' : '0'); } catch (e) { /* なし */ }
    renderSound(); if (sound) koma(0.8);
  };
  renderSound();
  $('btnAnswer').onclick = onAnswer;
  $('btnReset').onclick = function () { load(state.idx); };
  $('btnPrev').onclick = goPrev;
  $('btnNext').onclick = goNext;
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target.tagName || '').toLowerCase();
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && tag !== 'input' && tag !== 'textarea' && $('promo').hidden) {
      var k = ev.key.toLowerCase();
      if (k === 'n') { goNext(); return; }
      if (k === 'p') { goPrev(); return; }
      if (k === 'h') { onHint(); return; }
    }
    if (ev.key === 'Escape') {
      if (!$('promo').hidden) closePromo();
      clearSel(); if (state.pos) render();
    }
  });

  if (!TS.length && !HS.length) { setStatus('問題が読み込めませんでした', 'puzzles.js を確認してください。', 'bad'); return; }

  // 問題の番号付きで開いたときはその問題、そうでなければ残っている問題からランダムに出す
  var h = realId((location.hash || '').replace('#', '')), startIdx = -1;
  setMode(HS.some(function (p) { return p.id === h; }) || !TS.length ? 'hisshi' : 'tsume');
  ALL.forEach(function (p) { if (p.id === h) { state.plies = p.plies; startIdx = list().indexOf(p); } });
  renderCounts(); renderModes(); renderProgress();
  if (startIdx >= 0) { renderLevels(); load(startIdx); } else startLevel(firstOpenLevel());

  // アドレス欄で #m3-1 や #h1-6 に書き換えたときも、その問題を開く
  function openById(id, back) {
    id = realId(id);
    var cur = state.puzzle || list()[state.idx];
    if (cur && cur.id === id) return;
    var m = HS.some(function (p) { return p.id === id; }) ? 'hisshi' : TS.some(function (p) { return p.id === id; }) ? 'tsume' : null;
    if (!m) return;
    if (m !== state.mode) setMode(m);
    ALL.forEach(function (p) { if (p.id === id) state.plies = p.plies; });
    var i = 0; list().forEach(function (p, j) { if (p.id === id) i = j; });
    renderModes(); renderLevels(); renderProgress(); load(i, back);
  }
  window.addEventListener('hashchange', function () { openById((location.hash || '').replace('#', '')); });
})();
