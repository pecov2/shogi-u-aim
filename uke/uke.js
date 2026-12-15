/*
 * 受けの手筋(逃れ将棋)。あなたは玉方。盤は玉方の側から見せる(180度回して表示)。
 * 局面と指し手はエンジン(../shogi.js)の向きのまま持ち、表示だけ回す: 表示のマス i = エンジンのマス 80 - i。
 */
(function () {
  'use strict';
  var E = window.Shogi;
  var ALL = window.UKE || [];
  var WMATE = 3; // 正解以外の受けは、攻方この手数以内(五手詰)に詰む(問題はこの条件で検証済み)
  var STORE_KEY = 'uaim.uke.solved.v1';
  var REDUCE = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $ = function (id) { return document.getElementById(id); };
  var elBoard = $('board'), elHand = $('hand'), elAHand = $('ahand'), elStatus = $('status'), elAnswer = $('answer');
  var elWrap = $('boardwrap'), elStamp = $('stamp'), elKifu = $('kifu'), elMeter = $('meter');
  function D(sq) { return 80 - sq; } // エンジンのマス ⇔ 表示のマス(同じ式で両方向)

  var levels = [];
  ALL.forEach(function (p) { if (levels.indexOf(p.plies) < 0) levels.push(p.plies); });
  levels.sort(function (a, b) { return a - b; });

  var KN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function levelName(pl) { return KN[pl] + '手受け'; }

  var state = {
    plies: levels[0], idx: 0, puzzle: null, start: null, pos: null, step: 0,
    sel: null, locked: false, done: false, mistakes: 0, msgLock: false,
    last: null, hint: null, hintLevel: 0, gaveUp: false, timer: null,
    kifu: [], anim: null, focus: 40
  };

  /* ---------- 保存 ---------- */
  function loadSolved() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveSolved(id) {
    var s = loadSolved(); s[id] = true;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* 保存できなくても遊べる */ }
  }

  /* ---------- 駒音(詰将棋と同じ設定を使う) ---------- */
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

  /* ---------- 盤面の組み立て(玉方から見た向き) ---------- */
  var cells = [];
  var STARS = [20, 23, 47, 50];
  (function buildBoard() {
    var i, f = $('files'), r = $('ranks');
    for (i = 0; i < 9; i++) {
      var s = document.createElement('span'); s.textContent = i + 1; f.appendChild(s);
      var q = document.createElement('span'); q.textContent = E.KJ[9 - i]; r.appendChild(q);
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
    if (t) { setFocus(+t.dataset.sq, false); onCell(D(+t.dataset.sq)); }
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
      ev.preventDefault(); onCell(D(sq));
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
  // mine: あなた(玉方)の駒なら true。あなたの駒は正立、攻方の駒は逆さに描く
  function pieceHTML(t, mine) {
    var name = t === 8 ? '玉' : E.PN[t];
    var pro = t > 8, base = pro ? E.UNPROMO[t] : t, two = name.length === 2;
    var inner = two ? '<span>' + name[0] + '</span><span>' + name[1] + '</span>' : name;
    return '<div class="pw t' + base + (mine ? ' att' : ' def') + '"><div class="piece' +
      (pro ? ' pro' : '') + (two ? ' two' : '') + '">' + inner + '</div></div>';
  }
  function pcHTML(pc) { return pc ? pieceHTML(pc < 0 ? -pc : pc, pc < 0) : ''; }

  /* ---------- 画面更新 ---------- */
  function render() {
    var pos = state.pos, i;
    var tgt = (state.sel && state.sel.targets) || {};
    for (i = 0; i < 81; i++) {
      var e = D(i), pc = pos.board[e], c = cells[i];
      if (c._pc !== pc) { c.innerHTML = pcHTML(pc); c._pc = pc; }
      var cls = 'cell';
      if (STARS.indexOf(i) >= 0) cls += ' star';
      if (state.last === e) cls += ' last';
      if (state.sel && state.sel.from === e) cls += ' sel';
      if (tgt[e]) cls += ' tgt' + (pc ? ' occ' : '');
      if (state.hint && state.hint.cells.indexOf(e) >= 0) cls += ' hint';
      c.className = cls;
      c.setAttribute('aria-label', cellLabel(e, pc) + (tgt[e] ? '(ここに指せます)' : ''));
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

  function cellLabel(e, pc) {
    var base = E.sqText(e);
    if (!pc) return base + ' 空き';
    var t = pc < 0 ? -pc : pc;
    return base + ' ' + (pc < 0 ? 'あなたの' : '攻方の') + (t === 8 ? '玉' : E.PN[t]);
  }

  function renderHand() {
    var h = state.pos.hand[1], html = '', t, any = false;
    for (t = 7; t >= 1; t--) {
      if (!h[t]) continue;
      any = true;
      var on = state.sel && state.sel.drop === t;
      var hint = state.hint && state.hint.drop === t;
      html += '<button type="button" class="hpiece' + (on ? ' sel' : '') + (hint ? ' hint' : '') + '" data-t="' + t +
        '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="持ち駒 ' + E.PN[t] + ' ' + h[t] + '枚">' + pieceHTML(t, true) +
        (h[t] > 1 ? '<span class="n">' + h[t] + '</span>' : '') + '</button>';
    }
    elHand.innerHTML = any ? html : '<span class="none">なし</span>';
    var a = state.pos.hand[0], ah = '', any2 = false;
    for (t = 7; t >= 1; t--) {
      if (!a[t]) continue;
      any2 = true;
      ah += '<span class="hpiece" role="img" aria-label="' + E.PN[t] + ' ' + a[t] + '枚">' + pieceHTML(t, false) +
        (a[t] > 1 ? '<span class="n">' + a[t] + '</span>' : '') + '</span>';
    }
    elAHand.innerHTML = any2 ? ah : '<span class="none">なし</span>';
  }

  function setStatus(title, sub, kind) {
    elStatus.className = 'status' + (kind ? ' ' + kind : '');
    elStatus.innerHTML = '<div class="title">' + title + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '');
  }

  function inCheck(pos) { var k = E.kingSq(pos.board); return k >= 0 && E.attackedByAtt(pos.board, k); }
  function renderStatus() {
    if (state.done || state.msgLock) return;
    var p = state.puzzle, chk = inCheck(state.pos);
    var what = chk ? '王手をかけられています。' : '攻方は次に詰ませる手を狙っています(詰めろ)。';
    if (state.step === 0) {
      setStatus('<span class="nm">' + levelName(p.plies) + '　第' + (state.idx + 1) + '問</span><span class="yt">あなたの番です</span>',
        what + (p.plies === 1 ? '詰まない受けを一手で見つけてください。' : '受け → 攻方の王手 → 受け の3手。2回とも詰まない手を指してください。'));
    } else {
      setStatus('あなたの番です', what + 'もう一度、詰まない受けを見つけてください。');
    }
  }

  function renderMeter() {
    var total = state.puzzle.plies, played = state.kifu.length, html = '', i;
    html += '<span class="lab">残り<b>' + Math.max(0, total - played) + '</b>手</span><span class="bars">';
    for (i = 0; i < total; i++) {
      var cls = i < played ? (i % 2 ? 'd' : 'a') : (i === played && !state.done ? 'now' : '');
      html += '<i class="' + cls + '"></i>';
    }
    elMeter.innerHTML = html + '</span>';
    elMeter.classList.toggle('done', !!state.done);
  }

  function kifuText(k) { return k.replace(/\(/g, '（').replace(/\)/g, '）'); }
  function renderKifu() {
    $('kifuCount').textContent = state.kifu.length ? state.kifu.length + ' 手' : '';
    if (!state.kifu.length) { elKifu.classList.remove('over'); elKifu.innerHTML = '<li class="empty">まだ指していません</li>'; return; }
    elKifu.innerHTML = state.kifu.map(function (k, i) {
      return '<li class="' + (i % 2 ? 'd' : 'a') + '"><small>' + (i + 1) + '</small>' + kifuText(k) + '</li>';
    }).join('');
    elKifu.scrollTop = elKifu.scrollHeight;
    elKifu.classList.toggle('over', elKifu.scrollTop > 4);
  }

  /* ---------- 駒の動き ---------- */
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function playAnim() {
    var a = state.anim; state.anim = null;
    if (!a || REDUCE) return;
    var pw = cells[D(a.to)].querySelector('.pw');
    if (!pw || !pw.animate) return;
    var to = rectOf(cells[D(a.to)]);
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
    cells.forEach(function (c) {
      var pw = c.querySelector('.pw');
      if (!pw || !pw.animate) return;
      try {
        pw.animate([{ opacity: 0, translate: '0px -10px' }, { opacity: 1, translate: '0px 0px' }],
          { duration: 360, delay: 40 + (n++) * 35, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      } catch (e) { /* なし */ }
    });
  }
  // 自分の手は駒台か元のマスから、攻方の手は盤の上側(攻方の駒台)か元のマスから動かす
  function fromPoint(pos, mv) {
    if (mv.drop) {
      if (pos.turn === -1) { var hb = elHand.querySelector('[data-t="' + mv.drop + '"]'); if (hb) return rectOf(hb); }
      return { x: rectOf(cells[D(mv.to)]).x, y: elBoard.getBoundingClientRect().top - 30 };
    }
    return rectOf(cells[D(mv.from)]);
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
    if (pc < 0) {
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
    if (moves.length === 1) { playDefense(moves[0]); return; }
    var pc = state.pos.board[moves[0].from];
    var t = pc < 0 ? -pc : pc;
    $('promoYes').innerHTML = pieceHTML(E.PROMO[t], true) + '成る';
    $('promoNo').innerHTML = pieceHTML(t, true) + '成らない';
    lastFocus = document.activeElement;
    $('promo').hidden = false;
    $('promoYes').onclick = function () { closePromo(); playDefense(moves.filter(function (m) { return m.promote; })[0]); };
    $('promoNo').onclick = function () { closePromo(); playDefense(moves.filter(function (m) { return !m.promote; })[0]); };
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
    if (sq >= 0) { var c = cells[D(sq)]; c.classList.remove('miss'); void c.offsetWidth; c.classList.add('miss'); }
  }
  function seqMove(i) {
    var x = state.puzzle.seq[i];
    return x ? { from: x[2] ? -1 : x[0], to: x[1], drop: x[2], promote: !!x[3] } : null;
  }
  function sameMove(a, b) { return !!b && a.to === b.to && (a.drop || 0) === (b.drop || 0) && (a.drop || a.from === b.from) && !!a.promote === !!b.promote; }
  function isLegal(mv) { return E.legalDefender(state.pos).some(function (m) { return sameMove(mv, m); }); }

  // 間違えた受けのあと(攻方番)、攻方の詰み手順を探す。玉方はいちばん長く粘る
  function mateLine(np) {
    E.setSearch({ tt: true, budget: 400000 });
    try { return E.principalVariation(np, WMATE); } catch (e) { return null; } finally { E.setSearch(null); }
  }

  function addMove(pos, mv) {
    state.anim = { from: fromPoint(pos, mv), to: mv.to, drop: !!mv.drop };
    state.kifu.push(E.moveText(pos, mv));
    state.pos = E.applyMove(pos, mv);
    state.last = mv.to;
  }

  function playDefense(mv) {
    var pos = state.pos;
    clearSel();
    if (!isLegal(mv)) {
      flash(inCheck(pos) ? '王手が防げていません' : 'その手では玉が取られます', '玉が攻方の駒に取られる形には指せません。');
      render(); shake(mv.to); return;
    }
    var exp = seqMove(state.step);
    state.hint = null; state.hintLevel = 0; state.msgLock = false;
    if (!sameMove(mv, exp)) { refuteShow(pos, mv); return; }
    addMove(pos, mv); state.step++;
    renderKifu(); komaLater(1);
    if (state.step >= state.puzzle.seq.length) { render(); solved(); return; }
    // 攻方の王手
    state.locked = true; state.msgLock = true;
    setStatus('正解です。攻方が考えています…', '詰みは逃れました。攻方は次の王手で迫ってきます。', 'ok');
    render();
    state.timer = setTimeout(function () {
      var am = seqMove(state.step);
      addMove(state.pos, am); state.step++;
      state.locked = false; state.msgLock = false;
      renderKifu(); render(); komaLater(0.7);
    }, 900);
  }

  // 間違えた受け: 指した手を盤に置き、攻方が詰ませる手順を見せてから、指す前に戻す
  function refuteShow(pos, mv) {
    state.mistakes++;
    var back = { pos: pos, kifu: state.kifu.slice(), last: state.last };
    addMove(pos, mv);
    renderKifu(); komaLater(1);
    state.locked = true; state.msgLock = true;
    setStatus('攻方が考えています…', '', '');
    render();
    var np = state.pos;
    var line = mateLine(np) || [];
    var i = 0, shown = [];
    function step() {
      if (i >= line.length) { finish(); return; }
      var x = line[i++];
      shown.push(x.text);
      addMove(state.pos, x.mv);
      renderKifu(); render(); komaLater(x.side === 1 ? 0.8 : 0.6);
      state.timer = setTimeout(step, 600);
    }
    function finish() {
      var mated = line.length && E.legalDefender(state.pos).length === 0;
      if (mated) { elWrap.classList.remove('hisshi'); void elWrap.offsetWidth; elWrap.classList.add('hisshi'); }
      setStatus('その受けでは詰みます', (shown.length ? kifuText(shown.join(' ')) + ' まで。' : '') + 'このあと元の局面に戻ります(ミス ' + state.mistakes + ' 回)。', 'bad');
      shake(-1);
      state.timer = setTimeout(function () {
        elWrap.classList.remove('hisshi');
        state.pos = back.pos; state.kifu = back.kifu; state.last = back.last;
        state.locked = false;
        cells.forEach(function (c) { c._pc = undefined; });
        renderKifu(); render();
        flash('その受けでは詰みます', (shown.length ? kifuText(shown.join(' ')) + ' まで。' : '') + '別の受けを探してください(ミス ' + state.mistakes + ' 回)。');
      }, REDUCE ? 1400 : 1900);
    }
    state.timer = setTimeout(step, 650);
  }

  function solved() {
    state.done = true;
    if (!state.gaveUp) saveSolved(state.puzzle.id);
    var msg = state.gaveUp ? '答えを見て受けました' : (state.mistakes === 0 ? 'ノーミスで正解です' : '正解です(ミス ' + state.mistakes + ' 回)');
    setStatus('詰みを逃れました。' + msg, levelName(state.puzzle.plies) + ' 第' + (state.idx + 1) + '問を解きました。ほかの受けは、どれも五手以内に詰みます。', 'ok');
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
  var KIND = { drop: '持駒を打って受けます', king: '玉を逃げます', kcap: '玉で攻方の駒を取ります', capture: '攻方の駒を取ります', move: '守りの駒を動かします' };
  function onHint() {
    if (state.done || state.locked) return;
    var mv = seqMove(state.step);
    if (!mv) return;
    clearSel();
    if (state.hintLevel === 0) {
      state.hint = mv.drop ? { cells: [], drop: mv.drop } : { cells: [mv.from] };
      state.hintLevel = 1;
      var k = state.puzzle.kinds && state.puzzle.kinds[state.step >> 1];
      flash(mv.drop ? 'ヒント: 持駒の' + E.PN[mv.drop] + 'を打ちます' : 'ヒント: 朱色の枠の駒を動かします', (KIND[k] ? KIND[k] + '。' : '') + 'もう一度押すと、指す場所も示します。', 'hint');
    } else {
      state.hint = mv.drop ? { cells: [mv.to], drop: mv.drop } : { cells: [mv.from, mv.to] };
      flash('ヒント: ' + E.moveText(state.pos, mv).replace('△', ''), '朱色の枠のマスです。', 'hint');
    }
    render();
  }
  function onAnswer() {
    elAnswer.hidden = false;
    elAnswer.innerHTML = '<div class="cap">正解手順 ・ △があなたの受け' + (state.puzzle.plies > 1 ? '、▲は攻方の王手' : '') + '</div><div class="line">' +
      state.puzzle.solution.split(' ').map(function (m) { return '<span>' + kifuText(m) + '</span>'; }).join('') + '</div>';
    state.gaveUp = true;
  }

  /* ---------- 問題の読み込み ---------- */
  function list() { return ALL.filter(function (p) { return p.plies === state.plies; }); }
  function parse(sfen) {
    var p = sfen.split(' '), pos = E.fromSfen(p[0] + ' ' + p[1]);
    var h = new Int8Array(8), m, re = /(\d*)([PLNSGBR])/g, LET = { P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7 };
    if (p[2] && p[2] !== '-') while ((m = re.exec(p[2]))) h[LET[m[2]]] += m[1] ? +m[1] : 1;
    pos.hand[1] = h; pos.turn = -1;
    return pos;
  }

  function load(idx) {
    var l = list();
    if (!l.length) return;
    state.idx = (idx + l.length) % l.length;
    var p = state.puzzle = l[state.idx];
    clearTimeout(state.timer);
    state.start = parse(p.sfen);
    state.pos = state.start; state.step = 0;
    state.sel = null; state.locked = false; state.done = false;
    state.mistakes = 0; state.last = null; state.hint = null; state.hintLevel = 0; state.gaveUp = false;
    state.msgLock = false; state.kifu = []; state.anim = null;
    elAnswer.hidden = true; elAnswer.innerHTML = '';
    elWrap.classList.remove('mated', 'hisshi'); elStamp.classList.remove('on');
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
    document.title = levelName(state.plies) + ' 第' + (state.idx + 1) + '問 | 受けの手筋 ' + ALL.length + '問 | U-AIM';
  }

  function renderLevels() {
    var nav = $('levels'), s = loadSolved(); nav.innerHTML = '';
    levels.forEach(function (pl) {
      var ps = ALL.filter(function (p) { return p.plies === pl; });
      var n = ps.filter(function (p) { return s[p.id]; }).length;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lv' + (pl === state.plies ? ' on' : '') + (n === ps.length ? ' done' : '');
      b.setAttribute('aria-pressed', pl === state.plies ? 'true' : 'false');
      b.innerHTML = '<b>' + levelName(pl) + '</b><small>' + n + ' / ' + ps.length + '</small><i style="--p:' + (100 * n / ps.length) + '%"></i>';
      b.onclick = function () { if (state.plies === pl) return; state.plies = pl; renderLevels(); load(0); };
      nav.appendChild(b);
    });
  }

  function renderList() {
    var solvedMap = loadSolved(), box = $('plist'); box.innerHTML = '';
    var l = list(), n = 0;
    l.forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = i + 1;
      if (solvedMap[p.id]) n++;
      b.className = (i === state.idx ? 'cur ' : '') + (solvedMap[p.id] ? 'solved' : '');
      b.setAttribute('aria-label', '第' + (i + 1) + '問' + (solvedMap[p.id] ? ' 解答済み' : ''));
      if (i === state.idx) b.setAttribute('aria-current', 'true');
      b.onclick = function () { load(i); window.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); };
      box.appendChild(b);
    });
    $('plistSub').textContent = levelName(state.plies) + 'は全' + l.length + '問。そのうち ' + n + ' 問を解きました。朱の印が解いた問題です。';
    $('pfLabel').textContent = levelName(state.plies) + 'の進み具合';
    $('pfDone').textContent = n; $('pfAll').textContent = l.length;
    $('pfBar').style.width = (100 * n / l.length) + '%';
  }

  function nextUnsolved() {
    var s = loadSolved(), cur = state.puzzle, start = ALL.indexOf(cur), i;
    for (i = 1; i <= ALL.length; i++) {
      var p = ALL[(start + i) % ALL.length];
      if (!s[p.id] && p !== cur) return p;
    }
    return null;
  }
  function renderJump() {
    var p = nextUnsolved(), b = $('btnJump');
    if (!p) { b.hidden = true; return; }
    var idx = ALL.filter(function (x) { return x.plies === p.plies; }).indexOf(p);
    b.hidden = false;
    b.innerHTML = '<span>次の未解答</span>' + levelName(p.plies) + ' 第' + (idx + 1) + '問 <span aria-hidden="true">→</span>';
    b.onclick = function () {
      if (state.plies !== p.plies) { state.plies = p.plies; renderLevels(); }
      load(idx);
    };
  }
  function renderProgress() {
    var s = loadSolved(), n = ALL.filter(function (p) { return s[p.id]; }).length;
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
  $('btnPrev').onclick = function () { load(state.idx - 1); };
  $('btnNext').onclick = function () { load(state.idx + 1); };
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target.tagName || '').toLowerCase();
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && tag !== 'input' && tag !== 'textarea' && $('promo').hidden) {
      var k = ev.key.toLowerCase();
      if (k === 'n') { load(state.idx + 1); return; }
      if (k === 'p') { load(state.idx - 1); return; }
      if (k === 'h') { onHint(); return; }
    }
    if (ev.key === 'Escape') {
      if (!$('promo').hidden) closePromo();
      clearSel(); if (state.pos) render();
    }
  });

  if (!ALL.length) { setStatus('問題が読み込めませんでした', 'uke-data.js を確認してください。', 'bad'); return; }
  [].forEach.call(document.querySelectorAll('.n-uk'), function (el) { el.textContent = ALL.length; });

  function openHash() {
    var id = (location.hash || '').replace('#', ''), found = null;
    ALL.forEach(function (p) { if (p.id === id) found = p; });
    if (!found) return false;
    if (state.puzzle === found) return true;
    state.plies = found.plies;
    renderLevels(); renderProgress(); load(list().indexOf(found));
    return true;
  }
  if (!openHash()) { renderLevels(); renderProgress(); load(0); }
  window.addEventListener('hashchange', openHash);
})();
