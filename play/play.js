/*
 * AI対局の画面。ルールと指し手の判定は engine.js(window.ShogiAI)。AIの読みは同じ engine.js を Web Worker で動かす。
 * 盤の向き: あなたが後手のときは 180度回して表示する(表示のマス i = エンジンのマス 80 - i)。
 */
(function () {
  'use strict';
  var E = window.ShogiAI;
  var REDUCE = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var GAME_KEY = 'uaim.play.game.v1', STATS_KEY = 'uaim.play.stats.v1', PREF_KEY = 'uaim.play.pref.v1', SOUND_KEY = 'uaim.tsume.sound';
  var MAX_MOVES = 400;

  var LV = [
    null,
    { name: '入門', sub: '駒の動かし方を覚えたら', desc: '1手先だけを見て、わざと形の悪い手やタダで駒を取られる手も指します。まず一局勝ってみたい人に。' },
    { name: '初級', sub: '駒の取り合いに慣れたら', desc: '取られる駒はある程度守りますが、ときどき大きなうっかりをします。' },
    { name: '中級', sub: '王手や両取りを狙えたら', desc: '2手先まで読みます。ミスは減りますが、まだ緩い手も指します。' },
    { name: '上級', sub: '囲いと寄せを覚えたら', desc: '4手先ほどまで読み、駒損をする手はほとんど指しません。1手に1秒ほど。' },
    { name: '強豪', sub: 'じっくり読む相手と', desc: '1手に1〜2秒、先の展開まで読みます。詰みがあれば逃しません。' },
    { name: '最強', sub: 'このAIのいちばん強い設定', desc: '1手に最大8秒ほど読みます。端末が速いほど深く読みます。' }
  ];
  var HANDI = [
    { k: 'hirate', name: '平手', sfen: E.START },
    { k: 'kyo', name: '香落ち', sfen: 'lnsgkgsn1/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
    { k: 'kaku', name: '角落ち', sfen: 'lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
    { k: 'hisha', name: '飛車落ち', sfen: 'lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
    { k: 'nimai', name: '二枚落ち', sfen: 'lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
    { k: 'yonmai', name: '四枚落ち', sfen: '1nsgkgsn1/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
    { k: 'rokumai', name: '六枚落ち', sfen: '2sgkgs2/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' }
  ];
  function handiOf(k) { for (var i = 0; i < HANDI.length; i++) if (HANDI[i].k === k) return HANDI[i]; return HANDI[0]; }

  var $ = function (id) { return document.getElementById(id); };
  var elBoard = $('board'), elHand = $('hand'), elAHand = $('ahand'), elStatus = $('status'), elWrap = $('boardwrap'), elKifu = $('kifu');

  /* ---------- 保存 ---------- */
  function load(k, def) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 保存できなくても遊べる */ } }
  var pref = load(PREF_KEY, { level: 2, handi: 'hirate', side: 'sente' });
  var stats = load(STATS_KEY, {});

  /* ---------- 対局の状態 ---------- */
  // g: 保存する部分。pos などは moves から作り直す
  var g = null;
  var view = { pos: null, legal: [], sel: null, last: -1, hint: null, thinking: false, anim: null, focus: 40, review: null, msg: null, ev: null };

  function newGame(level, handiKey, sideKey) {
    var h = handiOf(handiKey), me = 1;
    if (h.k === 'hirate') me = sideKey === 'gote' ? -1 : sideKey === 'random' ? (Math.random() < 0.5 ? 1 : -1) : 1;
    g = { v: 1, sfen: h.sfen, handi: h.k, level: level, me: me, moves: [], result: null, hints: 0, undos: 0, started: Date.now(), recorded: false, rematch: false };
    view.review = null; view.hint = null; view.sel = null; view.ev = null; view.msg = null; view.coach = null; view.note = null;
    $('review').hidden = true; clearTimeout(autoRvT);
    coach.best = {}; coach.job = null;
    ttFresh();
    rebuild();
    saveGame();
    $('stamp').classList.remove('on'); elWrap.classList.remove('mated');
    render(true);
    enterAnim();
    afterMove();
  }
  function saveGame() { if (g) save(GAME_KEY, g); }

  // moves から局面・棋譜・千日手の記録を作り直す
  function rebuild(upto) {
    var n = upto == null ? g.moves.length : upto, pos = E.fromSfen(g.sfen), i, m;
    var kifu = [], keys = [E.key(pos)], checks = [false], prevTo = -1;
    for (i = 0; i < n; i++) {
      m = E.fromUsi(pos, g.moves[i]);
      if (!m) { g.moves.length = i; n = i; break; }
      kifu.push(moveText(pos, m, prevTo));
      prevTo = E.mvTo(m);
      E.make(pos, m); pos.sp = 0;
      keys.push(E.key(pos)); checks.push(E.inCheck(pos));
    }
    view.pos = pos; view.kifu = kifu; view.keys = keys; view.checks = checks;
    view.last = n ? prevTo : -1;
    view.legal = E.legalMoves(pos);
    return pos;
  }

  /* ---------- 文字 ---------- */
  var PN = { 1: '歩', 2: '香', 3: '桂', 4: '銀', 5: '金', 6: '角', 7: '飛', 8: '玉', 9: 'と', 10: '成香', 11: '成桂', 12: '成銀', 14: '馬', 15: '龍' };
  var FW = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
  var KJ = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function sqText(sq) { return FW[9 - sq % 9] + KJ[((sq / 9) | 0) + 1]; }
  function sqNum(sq) { return '' + (9 - sq % 9) + (((sq / 9) | 0) + 1); }
  // pos は指す前の局面
  function moveText(pos, m, prevTo, withFrom) {
    var to = E.mvTo(m), dt = E.mvDrop(m), s = pos.turn, txt = s > 0 ? '▲' : '△';
    txt += to === prevTo ? '同　' : sqText(to);
    if (dt) return txt + PN[dt] + '打';
    var from = E.mvFrom(m), pc = E.at(pos, from), t = pc < 0 ? -pc : pc;
    txt += PN[t];
    if (E.mvPromo(m)) txt += '成';
    else if (E.PROMO[t]) {
      var L = E.legalMoves(pos), i;
      for (i = 0; i < L.length; i++) if (E.mvFrom(L[i]) === from && E.mvTo(L[i]) === to && E.mvPromo(L[i])) { txt += '不成'; break; }
    }
    if (withFrom) txt += '(' + sqNum(from) + ')';
    return txt;
  }
  // その局面で指せない手は記号のまま出さず、空の文字にする
  function usiText(pos, u, prevTo) { var m = u && E.fromUsi(pos, u); return m ? moveText(pos, m, prevTo) : ''; }

  /* ---------- 成績 ---------- */
  function rec(level) { return stats[level] || { w: 0, l: 0, d: 0 }; }
  function recordResult() {
    if (!g || !g.result || g.recorded || g.rematch) return;
    var r = rec(g.level);
    if (g.result.winner === g.me) r.w++; else if (g.result.winner === -g.me) r.l++; else r.d++;
    stats[g.level] = r; g.recorded = true;
    save(STATS_KEY, stats); saveGame();
  }
  function renderStats() {
    var w = 0, l = 0, k;
    for (k in stats) { w += stats[k].w || 0; l += stats[k].l || 0; }
    $('recAll').innerHTML = '対戦成績 <b>' + w + '</b>勝 <b>' + l + '</b>敗';
    var r = rec(g ? g.level : pref.level);
    $('pfLabel').textContent = '「' + LV[g ? g.level : pref.level].name + '」との成績';
    $('pfRec').innerHTML = '<b>' + r.w + '</b><span>勝</span><b>' + r.l + '</b><span>敗</span>' + (r.d ? '<b>' + r.d + '</b><span>分</span>' : '');
  }

  /* ---------- 駒音 ---------- */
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
      var gn = AC.createGain(); gn.gain.value = 0.55 * power;
      src.connect(bp); bp.connect(gn); gn.connect(AC.destination); src.start(t);
      var o = AC.createOscillator(), g2 = AC.createGain();
      o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.05);
      g2.gain.setValueAtTime(0.22 * power, t); g2.gain.exponentialRampToValueAtTime(0.0008, t + 0.08);
      o.connect(g2); g2.connect(AC.destination); o.start(t); o.stop(t + 0.1);
    } catch (e) { /* 音が出なくても遊べる */ }
  }
  function komaLater(power) { setTimeout(function () { koma(power); }, REDUCE ? 0 : 230); }
  function renderSound() { $('btnSound').setAttribute('aria-pressed', sound ? 'true' : 'false'); $('btnSound').setAttribute('aria-label', '駒音 ' + (sound ? 'オン' : 'オフ')); }
  $('btnSound').addEventListener('click', function () {
    sound = !sound;
    try { localStorage.setItem(SOUND_KEY, sound ? '1' : '0'); } catch (e) { /* なし */ }
    renderSound(); if (sound) koma(0.8);
  });

  /* ---------- 盤 ---------- */
  var cells = [], STARS = [20, 23, 47, 50];
  function flip() { return g && g.me < 0; }
  function D(sq) { return flip() ? 80 - sq : sq; } // エンジンのマス ⇔ 表示のマス
  (function buildBoard() {
    for (var i = 0; i < 81; i++) {
      var c = document.createElement('div');
      c.className = 'cell'; c.dataset.sq = i; c.setAttribute('role', 'gridcell');
      c.tabIndex = i === view.focus ? 0 : -1;
      elBoard.appendChild(c); cells.push(c);
    }
  })();
  function renderCoords() {
    var f = $('files'), r = $('ranks'), i, fh = '', rh = '';
    for (i = 0; i < 9; i++) { fh += '<span>' + (flip() ? i + 1 : 9 - i) + '</span>'; rh += '<span>' + KJ[flip() ? 9 - i : i + 1] + '</span>'; }
    f.innerHTML = fh; r.innerHTML = rh;
  }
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
      ev.preventDefault(); ev.stopPropagation();
      r = Math.max(0, Math.min(8, r + mv[0])); c = Math.max(0, Math.min(8, c + mv[1]));
      setFocus(r * 9 + c, true);
    } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onCell(D(sq)); }
  });
  function setFocus(sq, move) { cells[view.focus].tabIndex = -1; view.focus = sq; cells[sq].tabIndex = 0; if (move) cells[sq].focus(); }
  elHand.addEventListener('click', function (ev) { var b = ev.target.closest('.hpiece'); if (b) onHand(+b.dataset.t); });

  function pieceHTML(t, mine) {
    var name = PN[t], pro = t > 8, base = pro ? E.BASE[t] : t, two = name.length === 2;
    var inner = two ? '<span>' + name[0] + '</span><span>' + name[1] + '</span>' : name;
    return '<div class="pw t' + base + (mine ? ' att' : ' def') + '"><div class="piece' + (pro ? ' pro' : '') + (two ? ' two' : '') + '">' + inner + '</div></div>';
  }
  function pcHTML(pc) {
    if (!pc) return '';
    var t = pc < 0 ? -pc : pc, side = pc > 0 ? 1 : -1;
    if (t === 8 && side !== g.me) return pieceHTML(8, false).replace('>玉<', '>王<');
    return pieceHTML(t, side === g.me);
  }

  /* ---------- 画面更新 ---------- */
  function myTurn() { return g && !g.result && !g.pzFail && !view.review && view.pos.turn === g.me && !view.thinking; }
  function render(full) {
    var pos = view.pos, i, tgt = (view.sel && view.sel.targets) || {}, hint = view.hint;
    if (full) { cells.forEach(function (c) { c._pc = undefined; }); renderCoords(); }
    for (i = 0; i < 81; i++) {
      var e = D(i), pc = E.at(pos, e), c = cells[i];
      if (c._pc !== pc) { c.innerHTML = pcHTML(pc); c._pc = pc; }
      var cls = 'cell';
      if (STARS.indexOf(i) >= 0) cls += ' star';
      if (view.last === e) cls += ' last';
      if (view.sel && view.sel.from === e) cls += ' sel';
      if (tgt[e]) cls += ' tgt' + (pc ? ' occ' : '');
      if (hint && (hint.from === e || hint.to === e)) cls += ' hint' + (hint.to === e ? ' hint-to' : '');
      c.className = cls;
      c.setAttribute('aria-label', cellLabel(e, pc) + (tgt[e] ? '(ここに指せます)' : ''));
    }
    var isDrop = !!(view.sel && view.sel.drop);
    elBoard.classList.toggle('drop', isDrop);
    renderHands();
    renderStatus();
    renderKifu();
    renderButtons();
    renderInfo();
    renderStats();
    playAnim();
  }
  function cellLabel(e, pc) {
    var base = sqText(e);
    if (!pc) return base + ' 空き';
    var t = pc < 0 ? -pc : pc;
    return base + ' ' + ((pc > 0 ? 1 : -1) === g.me ? 'あなたの' : 'AIの') + PN[t];
  }
  function renderHands() {
    var pos = view.pos, mine = E.hand(pos, g.me), ai = E.hand(pos, -g.me), html = '', t, any = false;
    for (t = 7; t >= 1; t--) {
      if (!mine[t]) continue;
      any = true;
      var on = view.sel && view.sel.drop === t, hint = view.hint && view.hint.drop === t;
      html += '<button type="button" class="hpiece' + (on ? ' sel' : '') + (hint ? ' hint' : '') + '" data-t="' + t + '" aria-pressed="' + (on ? 'true' : 'false') +
        '" aria-label="持ち駒 ' + PN[t] + ' ' + mine[t] + '枚">' + pieceHTML(t, true) + (mine[t] > 1 ? '<span class="n">' + mine[t] + '</span>' : '') + '</button>';
    }
    elHand.innerHTML = any ? html : '<span class="none">なし</span>';
    var ah = '', any2 = false;
    for (t = 7; t >= 1; t--) {
      if (!ai[t]) continue;
      any2 = true;
      ah += '<span class="hpiece" role="img" aria-label="' + PN[t] + ' ' + ai[t] + '枚">' + pieceHTML(t, false) + (ai[t] > 1 ? '<span class="n">' + ai[t] + '</span>' : '') + '</span>';
    }
    elAHand.innerHTML = any2 ? ah : '<span class="none">なし</span>';
    $('aiTray').classList.toggle('busy', view.thinking);
  }
  function setStatus(title, sub, kind, extra) {
    elStatus.className = 'status' + (kind ? ' ' + kind : '');
    elStatus.innerHTML = '<div class="title">' + title + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + (extra || '');
  }
  var RESULT_TEXT = { mate: '詰み', resign: '投了', sennichite: '千日手', perpetual: '連続王手の千日手', maxmoves: '400手に達したため' };
  function renderStatus() {
    $('thinking').classList.toggle('on', view.thinking);
    if (view.review && !(g.result && view.review.idx === g.moves.length)) {
      var rv = view.review;
      setStatus('振り返り　<span class="tcy">' + rv.idx + '</span>手目', rv.idx ? view.kifuAll[rv.idx - 1] : '開始局面', 'hint');
      return;
    }
    if (g.pz) { renderPzStatus(); return; }
    if (g.result) {
      var r = g.result, win = r.winner === g.me, lose = r.winner === -g.me;
      var t = win ? 'あなたの勝ちです' : lose ? 'AIの勝ちです' : '引き分けです';
      var sub = (r.reason === 'resign' ? (r.winner === g.me ? 'AIが投了しました。' : 'あなたが投了しました。') : RESULT_TEXT[r.reason] + 'で終局しました。') +
        '(' + g.moves.length + '手)' + (g.hints || g.undos ? ' ヒント' + g.hints + '回・待った' + g.undos + '回。' : '') + (view.review ? '下の評価値グラフや棋譜を押すと、その局面に戻れます。' : '「振り返る」で一局を見直せます。');
      setStatus(t, sub, win ? 'ok' : lose ? 'bad' : '');
      return;
    }
    if (view.coach) { renderCoach(); return; }
    if (view.msg) { setStatus(view.msg.t, view.msg.s, view.msg.k); return; }
    var chk = E.inCheck(view.pos);
    if (view.thinking) setStatus('AIが考えています<span class="dots"><i>.</i><i>.</i><i>.</i></span>', chk ? '' : LV[g.level].name + 'のAIの番です。', '');
    else if (view.pos.turn === g.me) setStatus(chk ? '王手です' : 'あなたの番です', chk ? '玉を逃がすか、王手をしている駒を取るか、間に駒を入れてください。' :
      (g.moves.length < 2 ? '駒をタップすると、動かせるマスに点が出ます。' : ''), chk ? 'bad' : '', noteHTML());
    else setStatus('AIの番です', '');
  }
  function renderKifu() {
    var list = view.review ? view.kifuAll : view.kifu, rv = view.review;
    $('kifuCount').textContent = list.length ? list.length + ' 手' : '';
    if (!list.length) { elKifu.innerHTML = '<li class="empty">まだ指していません</li>'; return; }
    elKifu.innerHTML = list.map(function (k, i) {
      var cls = (i % 2 ? 'd' : 'a'), mark = '';
      var q = rv ? rv.marks && rv.marks[i + 1] : g.marks && g.marks[i + 1];
      if (rv && i + 1 === rv.idx) cls += ' cur';
      if (q) { cls += ' ' + q; mark = '<em>' + MARK_TEXT[q] + '</em>'; }
      return '<li class="' + cls + '" data-i="' + (i + 1) + '"><small>' + (i + 1) + '</small>' + k.replace(/[▲△]/, '') + mark + '</li>';
    }).join('');
    elKifu.classList.toggle('clk', !!rv);
    var cur = elKifu.querySelector('.cur');
    if (rv && cur) { var top = cur.offsetTop - elKifu.clientHeight / 2; elKifu.scrollTop = Math.max(0, top); }
    else if (!rv) elKifu.scrollTop = elKifu.scrollHeight;
    elKifu.classList.toggle('over', elKifu.scrollTop > 4);
  }
  elKifu.addEventListener('click', function (ev) {
    var li = ev.target.closest('li[data-i]');
    if (li && view.review) reviewGo(+li.dataset.i);
  });
  function renderButtons() {
    var playing = g && !g.result && !g.pzFail && !view.review;
    $('btnHint').disabled = !playing || !myTurn();
    $('btnUndo').disabled = !playing || !canUndo();
    $('btnResign').disabled = !playing;
    $('gameControls').hidden = !!view.review;
    document.body.classList.toggle('playing', !!(g && !g.result && !view.review));
    $('btnReview').hidden = !g || !g.moves.length || !!view.review || !g.result || !!g.pz;
    $('btnCopy').hidden = !g || !g.moves.length;
    $('btnNew').classList.toggle('ready', !!(g && g.result));
  }
  function renderInfo() {
    if (g.pz) {
      $('gameInfo').innerHTML = '<span class="gi-lv">復習</span><span>' + g.pz.len + '手詰め</span><span>' + (g.me > 0 ? 'あなたが先手' : 'あなたが後手') + '</span>';
      $('vLevel').textContent = '復習'; $('vNo').textContent = g.moves.length + '手目'; $('aiTrayK').textContent = 'AIの持駒';
      return;
    }
    var h = handiOf(g.handi), side = h.k !== 'hirate' ? '下手(あなた)' : g.me > 0 ? 'あなたが先手' : 'あなたが後手';
    $('gameInfo').innerHTML = '<span class="gi-lv">' + LV[g.level].name + '</span><span>' + h.name + '</span><span>' + side + '</span>';
    var vl = $('vLevel'), vn = $('vNo');
    if (vl.textContent !== LV[g.level].name) { vl.textContent = LV[g.level].name; vl.classList.remove('swap'); void vl.offsetWidth; vl.classList.add('swap'); }
    vn.textContent = (view.review ? view.review.idx : g.moves.length) + '手目';
    $('aiTrayK').textContent = h.k !== 'hirate' ? 'AI(上手)の持駒' : 'AIの持駒';
  }

  /* ---------- 動き ---------- */
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function playAnim() {
    var a = view.anim; view.anim = null;
    if (!a || REDUCE) return;
    var pw = cells[D(a.to)].querySelector('.pw');
    if (!pw || !pw.animate) return;
    var to = rectOf(cells[D(a.to)]), dx = a.from.x - to.x, dy = a.from.y - to.y;
    try {
      pw.animate([{ translate: dx + 'px ' + dy + 'px', scale: a.drop ? '1.12' : '1.06', zIndex: 4 }, { translate: '0px 0px', scale: '1', zIndex: 4 }],
        { duration: a.drop ? 320 : 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } catch (e) { /* 動きなしで表示 */ }
  }
  function enterAnim() {
    if (REDUCE) return;
    var n = 0;
    cells.forEach(function (c) {
      var pw = c.querySelector('.pw');
      if (!pw || !pw.animate) return;
      try { pw.animate([{ opacity: 0, translate: '0px -8px' }, { opacity: 1, translate: '0px 0px' }], { duration: 320, delay: 20 + (n++) * 12, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); } catch (e) { /* なし */ }
    });
  }
  function fromPoint(pos, m) {
    if (E.mvDrop(m)) {
      if (pos.turn === g.me) { var hb = elHand.querySelector('[data-t="' + E.mvDrop(m) + '"]'); if (hb) return rectOf(hb); }
      var ab = elAHand.querySelector('.hpiece'); if (ab) return rectOf(ab);
      return { x: rectOf(cells[D(E.mvTo(m))]).x, y: elBoard.getBoundingClientRect().top - 30 };
    }
    return rectOf(cells[D(E.mvFrom(m))]);
  }

  /* ---------- 選んで指す ---------- */
  function select(sel) {
    var ms = view.legal.filter(function (m) { return sel.drop ? E.mvDrop(m) === sel.drop : (!E.mvDrop(m) && E.mvFrom(m) === sel.from); });
    sel.targets = {};
    ms.forEach(function (m) { var t = E.mvTo(m); (sel.targets[t] = sel.targets[t] || []).push(m); });
    view.sel = sel;
  }
  function onCell(sq) {
    if (!myTurn()) { if (view.review) return; return; }
    var pc = E.at(view.pos, sq);
    if (view.sel && view.sel.targets[sq]) { tryMove(view.sel.targets[sq]); return; }
    if (pc && (pc > 0 ? 1 : -1) === g.me) {
      if (view.sel && view.sel.from === sq) view.sel = null; else select({ from: sq });
    } else view.sel = null;
    render();
  }
  function onHand(t) {
    if (!myTurn()) return;
    if (view.sel && view.sel.drop === t) view.sel = null; else select({ drop: t });
    render();
  }
  var lastFocus = null;
  function tryMove(ms) {
    if (ms.length === 1) { playMove(ms[0]); return; }
    var pc = E.at(view.pos, E.mvFrom(ms[0])), t = pc < 0 ? -pc : pc;
    $('promoYes').innerHTML = pieceHTML(E.PROMO[t], true) + '成る';
    $('promoNo').innerHTML = pieceHTML(t, true) + '成らない';
    lastFocus = document.activeElement;
    $('promo').hidden = false;
    $('promoYes').onclick = function () { closePromo(); playMove(ms.filter(E.mvPromo)[0]); };
    $('promoNo').onclick = function () { closePromo(); playMove(ms.filter(function (m) { return !E.mvPromo(m); })[0]); };
    $('promoYes').focus();
  }
  function closePromo() { $('promo').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  // 成りの選択をやめる: 駒は動かさず、選択も解いて元の局面に戻す(手番はそのまま)
  function cancelPromo() { closePromo(); view.sel = null; render(); }
  $('promoCancel').addEventListener('click', cancelPromo);
  $('promo').addEventListener('click', function (ev) { if (ev.target === $('promo')) cancelPromo(); });

  function playMove(m) {
    var pos = view.pos, mine = pos.turn === g.me, n0 = g.moves.length;
    if (mine) { view.note = null; if (g.marks) delete g.marks[n0 + 1]; }
    view.anim = { from: fromPoint(pos, m), to: E.mvTo(m), drop: !!E.mvDrop(m) };
    var cap = !E.mvDrop(m) && E.at(pos, E.mvTo(m));
    g.moves.push(E.toUsi(m));
    view.kifu.push(moveText(pos, m, view.last));
    E.make(pos, m); pos.sp = 0;
    view.keys.push(E.key(pos)); view.checks.push(E.inCheck(pos));
    view.last = E.mvTo(m); view.sel = null; view.hint = null; view.msg = null;
    view.legal = E.legalMoves(pos);
    if (mine && coachOn && !g.pz && !view.review && view.legal.length) coachJudge(n0, g.moves[n0]);
    komaLater(cap ? 1 : 0.8);
    saveGame();
    render();
    afterMove();
  }

  // 終局の判定。終わっていなければ AI の番なら考えさせる
  function afterMove() {
    var pos = view.pos, n = g.moves.length;
    if (!g.result) {
      if (!view.legal.length) g.result = { winner: -pos.turn, reason: 'mate' };
      else {
        var k = view.keys[n], cnt = 0, first = -1, i;
        for (i = 0; i <= n; i++) if (view.keys[i] === k) { cnt++; if (first < 0) first = i; }
        if (cnt >= 4) {
          // first から n までの間、片方がずっと王手をかけていたら、その側の負け
          var allS = true, allG = true;
          for (i = first + 1; i <= n; i++) {
            var mover = (sideAt(i - 1));
            if (mover > 0 && !view.checks[i]) allS = false;
            if (mover < 0 && !view.checks[i]) allG = false;
          }
          if (allS) g.result = { winner: -1, reason: 'perpetual' };
          else if (allG) g.result = { winner: 1, reason: 'perpetual' };
          else g.result = { winner: 0, reason: 'sennichite' };
        } else if (n >= MAX_MOVES) g.result = { winner: 0, reason: 'maxmoves' };
      }
      if (g.result) { finish(); return; }
    }
    if (g.result) { render(); return; }
    if (pos.turn !== g.me) aiMove(); else coachPrep();
  }
  // i 手目を指す前の手番(開始局面の手番から交互)
  function sideAt(i) { var t0 = E.fromSfen(g.sfen).turn; return i % 2 ? -t0 : t0; }

  function finish() {
    recordResult();
    saveGame();
    if (g.result.reason === 'mate' && !REDUCE) {
      elWrap.classList.add('mated');
      var st = $('stamp'); st.classList.remove('on'); void st.offsetWidth; st.classList.add('on');
    }
    render();
    if (g.pz) { mateDone(); return; }
    // 終局したら、評価値グラフ(振り返り)を自動で出す
    if (g.moves.length) {
      var gid = g.started;
      clearTimeout(autoRvT);
      autoRvT = setTimeout(function () { if (g && g.started === gid && g.result && !view.review) startReview('auto'); }, REDUCE ? 0 : 1100);
    }
  }
  var autoRvT = 0;

  /* ---------- AI ---------- */
  var worker = null, reqId = 0, pending = null, workerOK = typeof Worker !== 'undefined';
  function getWorker() {
    if (!workerOK) return null;
    if (worker) return worker;
    try {
      worker = new Worker('engine.js?v=4');
      worker.onmessage = onWorker;
      worker.onerror = function () { workerOK = false; worker = null; if (pending) { var p = pending; pending = null; runLocal(p); } };
    } catch (e) { workerOK = false; worker = null; }
    return worker;
  }
  function killWorker() { if (worker) { worker.terminate(); worker = null; } pending = null; }
  function ttFresh() { killWorker(); }
  function ask(q, cb) {
    q.id = ++reqId; pending = { q: q, cb: cb, t0: Date.now() };
    var w = getWorker();
    if (w) w.postMessage(q); else runLocal(pending);
  }
  // Worker が使えないときはこの画面で考える(少し固まる)
  function runLocal(p) {
    setTimeout(function () {
      if (pending !== p) return;
      var q = p.q;
      if (q.type === 'analyze') { localAnalyze(p); return; }
      var pos = E.play(q.sfen, q.moves), r = E.think(pos, { level: q.type === 'hint' ? 'hint' : q.level, analyze: q.level === 'pz' });
      onWorker({ data: { type: q.type, id: q.id, move: E.toUsi(r.move), score: r.score, depth: r.depth, pv: r.pv.map(E.toUsi), turn: pos.turn } });
    }, 30);
  }
  // Worker が使えないときの解析: 1手ずつ間をあけて読む
  function localAnalyze(p) {
    var q = p.q, k = 0;
    (function step() {
      if (pending !== p) return;
      if (k > q.moves.length) { onWorker({ data: { type: 'anDone', id: q.id } }); return; }
      var pos = E.play(q.sfen, q.moves.slice(0, k)), res = { move: 0, score: -E.MATE, pv: [] };
      if (E.legalMoves(pos).length) res = E.think(pos, { level: { depth: 64, useQ: true, noise: 0, minDepth: 3 }, ms: Math.min(q.ms, 120), analyze: true });
      onWorker({ data: { type: 'an', id: q.id, i: k, score: pos.turn > 0 ? res.score : -res.score, move: res.move ? E.toUsi(res.move) : '', pv: (res.pv || []).slice(0, 6).map(E.toUsi) } });
      k++;
      setTimeout(step, 15);
    })();
  }
  function onWorker(ev) {
    var d = ev.data;
    if (!pending || d.id !== pending.q.id) return;
    if (d.type === 'an') { pending.cb(d, false); return; }
    var p = pending; pending = null;
    p.cb(d, true, p);
  }

  function aiMove() {
    if (g.result || view.thinking) return;
    view.thinking = true; render();
    var gid = g.started, n = g.moves.length;
    ask({ type: 'go', sfen: g.sfen, moves: g.moves.slice(), level: g.pz ? 'pz' : g.level }, function (d, done, p) {
      var wait = Math.max(0, (REDUCE ? 150 : 450) - (Date.now() - p.t0));
      setTimeout(function () { coachThen(n, gid, go); }, wait);
      function go() {
        if (!g || g.started !== gid || g.moves.length !== n) return;
        var res = coach.job && coach.job.n === n - 1 && coach.job.gid === gid && coachOn && !g.pz ? coach.job.res : null;
        view.thinking = false;
        // 復習問題: 相手の玉に詰みが残っていなければ、そこで失敗
        if (g.pz && !(d.score < -(E.MATE - 1000))) { g.pzFail = true; saveGame(); render(); return; }
        if (res && d.move && (res.kind === 'bad' || res.kind === 'worst')) {
          // 悪手: AIはまだ指さずに、指し直すか続けるかを聞く
          view.coach = { res: res, ai: d.move, aiScore: -d.score, n: n };
          view.ev = { score: res.af, ply: n };
          renderEval();
          render();
          if (window.innerWidth < 980) elStatus.scrollIntoView({ block: 'center', behavior: REDUCE ? 'auto' : 'smooth' });
          return;
        }
        if (res && res.kind === 'dub') view.note = res;
        if (d.type === 'error' || !d.move) { view.msg = { t: 'AIが指せませんでした', s: 'ページを読み込み直してください。', k: 'bad' }; render(); return; }
        var m = E.fromUsi(view.pos, d.move);
        if (!m) { view.msg = { t: 'AIが指せませんでした', s: 'ページを読み込み直してください。', k: 'bad' }; render(); return; }
        // AI の点(AI から見た点)を、あなたから見た形勢にして出す
        view.ev = { score: -d.score, ply: n + 1 };
        renderEval();
        playMove(m);
      }
    });
  }

  /* ---------- 悪手の指摘 ---------- */
  // あなたの番になったら、その局面のいちばんよい手を別の Worker で先に読んでおく(prep)。
  // 指したら、指したあとの局面を読んで形勢の下がり方を見る(judge)。AIはその結果を待ってから指す。
  var COACH_KEY = 'uaim.play.coach', COACH_MS = 700;
  var MARK_TEXT = { worst: '大悪手', bad: '悪手', dub: '疑問' };
  var KIND_TEXT = { worst: '大悪手', bad: '悪手', dub: '疑問手' };
  var coachOn = load(COACH_KEY, true);
  var coach = { best: {}, job: null };
  var cw = null, cwOK = typeof Worker !== 'undefined', cReq = 0, cCbs = {};
  function coachWorker() {
    if (!cwOK) return null;
    if (cw) return cw;
    try {
      cw = new Worker('engine.js?v=4');
      cw.onmessage = function (ev) { var d = ev.data, cb = cCbs[d.id]; delete cCbs[d.id]; if (cb) cb(d); };
      cw.onerror = function () { cwOK = false; cw = null; var cbs = cCbs; cCbs = {}; for (var k in cbs) cbs[k]({ type: 'error' }); };
    } catch (e) { cwOK = false; cw = null; }
    return cw;
  }
  function coachAsk(q, cb) {
    q.id = ++cReq; q.ms = COACH_MS;
    var w = coachWorker();
    if (w) { cCbs[q.id] = cb; w.postMessage(q); return; }
    // Worker が使えないときはこの画面で読む
    setTimeout(function () {
      var d;
      try {
        if (q.type === 'best') {
          var p = E.play(q.sfen, q.moves), r = E.think(p, { level: 'coach', ms: q.ms, analyze: true });
          d = { type: 'best', move: E.toUsi(r.move), score: r.score, pv: (r.pv || []).slice(0, 4).map(E.toUsi) };
        } else d = { type: 'judge', r: E.judge(q.sfen, q.moves, q.played, q.best, q.ms) };
      } catch (e) { d = { type: 'error' }; }
      cb(d);
    }, 20);
  }
  // 手数だけでなく、そこまでの手順そのもので覚える(待った・指し直しで別の手順になったら、前に読んだ手を使わない)
  function coachKey(n) { return g.started + ':' + g.moves.slice(0, n).join(' '); }
  function coachPrep() {
    if (!coachOn || !g || g.idle || g.pz || g.result || view.review || view.pos.turn !== g.me || !view.legal.length) return;
    var k = coachKey(g.moves.length);
    if (coach.best[k]) return;
    coach.best[k] = 'busy';
    coachAsk({ type: 'best', sfen: g.sfen, moves: g.moves.slice() }, function (d) {
      if (d.type === 'best' && d.move) coach.best[k] = { move: d.move, score: d.score, pv: d.pv };
      else delete coach.best[k];
    });
  }
  // n: 指す前の手数、played: 指した手
  function coachJudge(n, played) {
    var b = coach.best[coachKey(n)], job = { n: n, gid: g.started, done: false, res: null, cbs: [] };
    coach.job = job;
    coachAsk({ type: 'judge', sfen: g.sfen, moves: g.moves.slice(0, n), played: played, best: b && b !== 'busy' ? b : null }, function (d) {
      job.done = true;
      job.res = d.type === 'judge' && d.r ? classify(d.r, played, n) : null;
      if (job.res && job.res.kind && g && g.started === job.gid && g.moves[n] === played) {
        g.marks = g.marks || {};
        g.marks[n + 1] = job.res.kind;
        saveGame(); renderKifu();
      }
      var cbs = job.cbs; job.cbs = [];
      cbs.forEach(function (f) { f(); });
    });
  }
  function clampS(sc) { return Math.max(-4000, Math.min(4000, sc)); }
  function classify(r, played, n) {
    if (!r.best || r.best.move === played) return null;
    var M = E.MATE - 1000, bs = r.best.score, af = r.after, kind = null, why = '';
    var loss = winRate(clampS(bs)) - winRate(clampS(af)), diff = bs - af;
    if (af < -M && bs > -M) { kind = 'worst'; why = 'mated'; }
    else if (bs > M && af <= M) { kind = loss >= 0.2 ? 'bad' : 'dub'; why = 'missed'; }
    else if (loss >= 0.35 && diff >= 300) kind = 'worst';
    else if (loss >= 0.2 && diff >= 200) kind = 'bad';
    else if (loss >= 0.1 && diff >= 120) kind = 'dub';
    if (!kind) return null;
    var res = { kind: kind, why: why, n: n, played: played, best: r.best, bs: bs, af: af, w: r.why || null };
    if (why === 'missed') res.saved = rememberMate(n, E.MATE - bs);
    if (res.w) { g.whys = g.whys || {}; g.whys[n + 1] = { p: played, w: res.w, b: r.best.move }; }
    return res;
  }
  /* ---------- 悪手の理由 ---------- */
  // w: engine の explain の結果。n: 指す前の手数、played: 指した手、bestMove: 指す前のいちばんよい手
  function reasonText(w, n, played, bestMove) {
    if (!w) return null;
    var p0 = E.play(g.sfen, g.moves.slice(0, n)), prev = n ? lastToAt(n) : -1;
    var mm = sideAt(n) > 0 ? '▲' : '△', om = mm === '▲' ? '△' : '▲';
    var pm = E.fromUsi(p0, played), pto = pm ? E.mvTo(pm) : -1, R = '', B = '';
    if (w.reply && pm) { var p1 = E.play(g.sfen, g.moves.slice(0, n).concat([played])); R = usiText(p1, w.reply, pto).replace(/[▲△]/, ''); if (R) R = om + R; }
    B = usiText(p0, w.best, prev) || usiText(p0, bestMove, prev);
    if (B) B = mm + B.replace(/[▲△]/, '');
    var P = PN[w.piece] || '駒', t = '', usesBest = false;
    switch (w.code) {
      case 'mated': t = !R ? '玉が詰む形になります。' : w.n <= 1 ? '相手の' + R + 'で玉が詰んでしまいます。' : '相手の' + R + 'から' + w.n + '手で玉が詰んでしまいます。'; break;
      case 'missmate': t = w.n <= 1 ? B + 'で詰みがありました(1手詰め)。' : B + 'から' + w.n + '手詰めがありました。'; usesBest = true; break;
      case 'hang': t = '指した' + P + 'を' + R + 'でただで取られます。'; break;
      case 'trade': t = R + 'と' + P + 'を取られ、取り返しても駒損になります。'; break;
      case 'ignored': t = '相手の' + R + 'で' + P + 'を取られる狙いを受けていません。'; break;
      case 'exposed': t = 'この手で' + P + 'が取られる形になり、' + R + 'で取られます。'; break;
      case 'fork':
        var ps = (w.pieces || []).map(function (x) { return PN[x]; });
        if (w.pieces && w.pieces.indexOf(8) >= 0) t = '相手の' + R + 'で王手' + (PN[w.pieces[1] === 8 ? w.pieces[0] : w.pieces[1]] || '') + '取りをかけられます。';
        else t = '相手の' + R + 'で' + (ps[0] === ps[1] ? ps[0] + '2枚' : ps.join('と')) + 'の両取りをかけられます。';
        break;
      case 'threat': t = '相手の' + R + 'で' + P + '取りをかけられ、受かりません。'; break;
      case 'check': t = '相手に' + R + 'と王手をかけられ、玉が危なくなります。'; break;
      case 'attack': t = '相手の' + R + 'からの攻めが受けにくくなります。'; break;
      case 'misscap': t = B + 'で' + P + 'を取れるところでした。'; usesBest = true; break;
      case 'missatk': t = B + 'と攻めるチャンスでした。'; usesBest = true; break;
      case 'tempo': t = '意味の薄い手で、相手の' + R + 'の狙いを防げていません。'; break;
      case 'allow': t = 'この手で相手に' + R + 'を許します。'; break;
      default: t = '働きの少ない手で、手番を生かせていません。';
    }
    if ((w.code === 'hang' || w.code === 'trade' || w.code === 'ignored' || w.code === 'exposed' || w.code === 'fork' ||
      w.code === 'threat' || w.code === 'check' || w.code === 'attack' || w.code === 'tempo' || w.code === 'allow') && !R) return null;
    if (usesBest && !B) return null;
    return { text: t, usesBest: usesBest };
  }
  // judge が終わってから f を呼ぶ(長くても5秒で先へ進む)
  function coachThen(n, gid, f) {
    var job = coach.job;
    if (!coachOn || !job || job.n !== n - 1 || job.gid !== gid || job.done) { f(); return; }
    var called = false, once = function () { if (!called) { called = true; f(); } };
    job.cbs.push(once);
    setTimeout(once, 5000);
  }
  function clearMarksAfter(n) {
    var k;
    if (g.marks) for (k in g.marks) if (+k > n) delete g.marks[k];
    if (g.whys) for (k in g.whys) if (+k > n) delete g.whys[k];
  }
  // res の手を文字にする
  function coachTexts(res) {
    var p0 = E.play(g.sfen, g.moves.slice(0, res.n)), prev = res.n ? lastToAt(res.n) : -1;
    var played = usiText(p0, res.played, prev).replace(/[▲△]/, ''), best = usiText(p0, res.best.move, prev).replace(/[▲△]/, '');
    var from = evWords(winRate(clampS(res.bs))), to = evWords(winRate(clampS(res.af)));
    var what = res.why === 'mated' ? '玉が詰む形になりました。' :
      res.why === 'missed' ? '詰みを逃しました。' :
      from === to ? '形勢を損ねました。' : '形勢が「' + from + '」から「' + to + '」になりました。';
    return { played: played, best: best, what: what, mark: (g.me > 0 ? '▲' : '△') };
  }
  function bestSay(t) { return t.best ? 'AIのおすすめは ' + t.mark + t.best + ' です。' : ''; }
  function renderCoach() {
    var c = view.coach, t = coachTexts(c.res), rs = reasonText(c.res.w, c.res.n, c.res.played, c.res.best.move);
    setStatus(KIND_TEXT[c.res.kind] + 'です',
      rs ? '<span class="cwhy"><b>' + t.mark + t.played + '</b>' + rs.text + '</span>' + (rs.usesBest ? '' : bestSay(t)) + savedNote(c.res) :
      t.mark + t.played + 'で' + t.what + bestSay(t) + savedNote(c.res),
      'bad coach',
      '<div class="cbtns"><button type="button" class="primary" data-c="redo">指し直す</button><button type="button" data-c="go">このまま続ける</button></div>');
  }
  function noteHTML() {
    var r = view.note;
    if (!r || !g.moves.length) return '';
    var t = coachTexts(r), rs = reasonText(r.w, r.n, r.played, r.best.move);
    if (rs) return '<div class="cnote"><b>' + KIND_TEXT[r.kind] + '</b>' + t.mark + t.played + ':' + rs.text + (rs.usesBest || !t.best ? '' : t.mark + t.best + ' がよかったです。') + savedNote(r) + '</div>';
    return '<div class="cnote"><b>' + KIND_TEXT[r.kind] + '</b>' + t.mark + t.played + 'は' + (r.why === 'missed' ? '詰みを逃しました' : '少し損でした') + '。' + (t.best ? t.mark + t.best + ' がよかったです。' : '') + savedNote(r) + '</div>';
  }
  elStatus.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-c]'), c = view.coach;
    if (!b || !c || !g || g.result) return;
    if (b.dataset.c === 'redo') {
      // 自分の悪手を戻して、おすすめの手を盤に光らせる
      if (g.moves.length !== c.n) return;
      g.moves.pop(); g.undos++;
      clearMarksAfter(g.moves.length);
      view.coach = null; view.note = null; view.sel = null;
      rebuild();
      var m = E.fromUsi(view.pos, c.res.best.move);
      view.hint = m ? { from: E.mvDrop(m) ? -1 : E.mvFrom(m), to: E.mvTo(m), drop: E.mvDrop(m) } : null;
      view.ev = { score: c.res.bs, ply: g.moves.length }; renderEval();
      var t = coachTexts(c.res);
      view.msg = { t: '指し直しましょう', s: (t.best && view.hint ? 'AIのおすすめは ' + t.mark + t.best + ' です(光っているマス)。ほかの手でもかまいません。' : 'もう一度考えてみましょう。'), k: 'hint' };
      saveGame(); render(true);
      setFocus(view.hint ? (flip() ? 80 - view.hint.to : view.hint.to) : view.focus, false);
    } else if (b.dataset.c === 'go') {
      view.coach = null;
      var am = E.fromUsi(view.pos, c.ai);
      if (!am) { render(); afterMove(); return; }
      view.ev = { score: c.aiScore, ply: c.n + 1 }; renderEval();
      playMove(am);
    }
  });
  function renderCoachBtn() {
    var b = $('btnCoach');
    b.setAttribute('aria-pressed', coachOn ? 'true' : 'false');
    b.textContent = coachOn ? '悪手の指摘: オン' : '悪手の指摘: オフ';
  }
  $('btnCoach').addEventListener('click', function () {
    coachOn = !coachOn; save(COACH_KEY, coachOn); renderCoachBtn();
    if (!coachOn) { view.note = null; if (view.coach) { var c = view.coach; view.coach = null; var am = E.fromUsi(view.pos, c.ai); if (am) { playMove(am); return; } } renderStatus(); }
    else coachPrep();
  });

  /* ---------- 形勢 ---------- */
  var showEval = load('uaim.play.ev', false);
  function renderEvalBtn() { $('btnEval').setAttribute('aria-pressed', showEval ? 'true' : 'false'); $('btnEval').textContent = showEval ? '評価値を隠す' : '評価値を表示'; }
  $('btnEval').addEventListener('click', function () {
    showEval = !showEval; save('uaim.play.ev', showEval); renderEvalBtn();
    if (showEval && !view.ev && myTurn()) { view.ev = null; }
    renderEval();
  });
  function winRate(score) { return 1 / (1 + Math.exp(-score / 600)); }
  function evWords(p) {
    var d = p - 0.5, a = Math.abs(d), w = d > 0;
    if (a < 0.08) return '互角';
    if (a < 0.22) return w ? 'やや有利' : 'やや不利';
    if (a < 0.4) return w ? '有利' : '不利';
    return w ? '勝勢' : '敗勢';
  }
  function scoreText(sc) {
    if (sc > E.MATE - 1000) return '詰みあり';
    if (sc < -E.MATE + 1000) return '詰まされる';
    return (sc > 0 ? '+' : '') + sc;
  }
  function renderEval(score) {
    var box = $('evbar'), sc = score != null ? score : view.ev ? view.ev.score : null;
    box.hidden = !(showEval || view.review) || sc == null;
    if (sc == null) return;
    var p = winRate(Math.max(-4000, Math.min(4000, sc)));
    $('evText').textContent = evWords(p);
    $('evNum').textContent = '評価値 ' + scoreText(sc);
    $('evFill').style.width = (p * 100).toFixed(1) + '%';
  }

  /* ---------- ヒント・待った・投了 ---------- */
  $('btnHint').addEventListener('click', hint);
  function hint() {
    if (!myTurn()) return;
    g.hints++; saveGame();
    view.msg = { t: 'ヒントを考えています<span class="dots"><i>.</i><i>.</i><i>.</i></span>', s: '', k: 'hint' };
    $('btnHint').disabled = true; renderStatus();
    var gid = g.started, n = g.moves.length;
    ask({ type: 'hint', sfen: g.sfen, moves: g.moves.slice() }, function (d) {
      if (!g || g.started !== gid || g.moves.length !== n) return;
      var m = d.move && E.fromUsi(view.pos, d.move);
      if (!m) { view.msg = null; render(); return; }
      view.hint = { from: E.mvDrop(m) ? -1 : E.mvFrom(m), to: E.mvTo(m), drop: E.mvDrop(m) };
      view.ev = { score: d.score, ply: n };
      renderEval();
      var pv = textLine(view.pos, d.pv.slice(1, 4), E.mvTo(m));
      view.msg = { t: 'ヒント　' + moveText(view.pos, m, view.last).replace(/[▲△]/, ''), s: 'AIならこう指します。' + (pv ? '読み筋: ' + pv : ''), k: 'hint' };
      render();
    });
  }
  // 局面 pos から usi の手を続けて、棋譜の文字にする(pos は変えない)
  function textLine(pos0, list, prevTo) {
    var pos = E.fromSfen(E.toSfen(pos0)), out = [], i, m;
    for (i = 0; i < list.length; i++) {
      m = E.fromUsi(pos, list[i]); if (!m) break;
      out.push(moveText(pos, m, prevTo)); prevTo = E.mvTo(m); E.make(pos, m); pos.sp = 0;
    }
    return out.join(' ');
  }

  function canUndo() {
    if (!g || g.result) return false;
    var t0 = E.fromSfen(g.sfen).turn, n = g.moves.length;
    // あなたの手が1つでもあれば戻せる
    return n >= (t0 === g.me ? 1 : 2);
  }
  $('btnUndo').addEventListener('click', undo);
  function undo() {
    if (!canUndo()) return;
    if (view.thinking) { killWorker(); view.thinking = false; }
    else if (pending) killWorker();
    // あなたの番になるまで戻し、少なくとも自分の手を1つ戻す
    var t0 = E.fromSfen(g.sfen).turn, removedMine = false;
    while (g.moves.length) {
      var mover = g.moves.length % 2 ? t0 : -t0; // 最後の手を指した側
      g.moves.pop();
      if (mover === g.me) removedMine = true;
      if (removedMine && sideAt(g.moves.length) === g.me) break;
    }
    g.undos++;
    clearMarksAfter(g.moves.length);
    view.coach = null; view.note = null;
    view.hint = null; view.sel = null; view.msg = { t: '待った', s: '1手戻しました。あなたの番です。', k: '' };
    rebuild(); saveGame(); render(true);
    if (view.pos.turn !== g.me) afterMove(); else coachPrep();
  }

  $('btnResign').addEventListener('click', function () {
    if (!g || g.result) return;
    confirmBox('投了しますか?', '投了する', '続ける', function () {
      killWorker(); view.thinking = false; view.coach = null; view.note = null;
      g.result = { winner: -g.me, reason: 'resign' };
      finish();
    });
  });
  function confirmBox(q, yes, no, cb) {
    $('confirmQ').textContent = q; $('confirmYes').textContent = yes; $('confirmNo').textContent = no;
    lastFocus = document.activeElement;
    $('confirm').hidden = false;
    $('confirmYes').onclick = function () { $('confirm').hidden = true; cb(); };
    $('confirmNo').onclick = function () { $('confirm').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); };
    $('confirmNo').focus();
  }

  /* ---------- 詰み逃しの復習問題 ---------- */
  // 対局中に詰みがあったのに逃した局面をこの端末に保存し、詰将棋のように解き直せるようにする
  var MATES_KEY = 'uaim.play.mates.v1', MATE_MAX = 15;
  var mates = load(MATES_KEY, []);
  if (!Array.isArray(mates)) mates = [];
  function saveMates() { save(MATES_KEY, mates); renderMates(); }
  // n: 指す前の手数(その局面はあなたの番)、len: 詰みまでの手数
  function rememberMate(n, len) {
    if (!g || g.pz || g.idle || !(len >= 1) || len > MATE_MAX) return false;
    var sfen = E.toSfen(E.play(g.sfen, g.moves.slice(0, n))), key = sfen.split(' ').slice(0, 3).join(' '), i;
    for (i = 0; i < mates.length; i++) if (mates[i].k === key) return true;
    mates.unshift({ k: key, sfen: sfen, len: len, t: Date.now(), lv: g.level, ok: 0 });
    if (mates.length > 100) mates.length = 100;
    saveMates();
    return true;
  }
  // 解析の結果から、あなたの番で詰みがあったのに次の局面で詰みが消えた手を探す
  function scanMates(sc) {
    var M = E.MATE - 1000, i;
    if (!sc || g.pz) return;
    for (i = 1; i < sc.length; i++) {
      if (sc[i] == null || sc[i - 1] == null || sideAt(i - 1) !== g.me) continue;
      if (sc[i - 1] * g.me > M && sc[i] * g.me <= M) rememberMate(i - 1, E.MATE - sc[i - 1] * g.me);
    }
  }
  function savedNote(res) { return res && res.saved ? '<span class="csave">この局面は下の「詰み逃しの復習」に保存しました。</span>' : ''; }
  function mateIndex(k) { for (var i = 0; i < mates.length; i++) if (mates[i].k === k) return i; return -1; }
  function startMate(i) {
    var it = mates[i];
    if (!it) return;
    killWorker(); clearTimeout(autoRvT);
    var turn = E.fromSfen(it.sfen).turn;
    g = { v: 1, sfen: it.sfen, handi: 'hirate', level: LV[it.lv] ? it.lv : 2, me: turn, moves: [], result: null, hints: 0, undos: 0,
      started: Date.now(), recorded: true, rematch: true, pz: { k: it.k, len: it.len } };
    view.review = null; view.hint = null; view.sel = null; view.ev = null; view.msg = null; view.coach = null; view.note = null;
    $('review').hidden = true; coach.best = {}; coach.job = null;
    rebuild(); saveGame();
    $('stamp').classList.remove('on'); elWrap.classList.remove('mated');
    render(true); enterAnim(); renderMates();
    var top = $('board').getBoundingClientRect().top + window.scrollY - 70;
    window.scrollTo({ top: Math.max(0, top), behavior: REDUCE ? 'auto' : 'smooth' });
    afterMove();
  }
  function mateDone() {
    var i = mateIndex(g.pz.k);
    if (g.result.winner === g.me && i >= 0 && !g.pz.done) { mates[i].ok = (mates[i].ok || 0) + 1; g.pz.done = true; saveGame(); saveMates(); }
  }
  function nextMate() {
    var cur = g && g.pz ? mateIndex(g.pz.k) : -1, i;
    for (i = 1; i <= mates.length; i++) { var j = (cur + i) % mates.length; if (j !== cur && !mates[j].ok) return j; }
    for (i = 1; i <= mates.length; i++) { var j2 = (cur + i) % mates.length; if (j2 !== cur) return j2; }
    return -1;
  }
  function showAnswer() {
    var gid = g.started;
    g.pzAns = '読んでいます…'; render();
    ask({ type: 'hint', sfen: g.sfen, moves: [] }, function (d) {
      if (!g || g.started !== gid) return;
      var p0 = E.fromSfen(g.sfen), line = d.pv && d.pv.length ? d.pv : d.move ? [d.move] : [];
      g.pzAns = line.length ? textLine(p0, line.slice(0, g.pz.len), -1) : '答えを読めませんでした。';
      saveGame(); render();
    });
  }
  function renderPzStatus() {
    var len = g.pz.len, btn = function (k, t, pri) { return '<button type="button"' + (pri ? ' class="primary"' : '') + ' data-p="' + k + '">' + t + '</button>'; };
    var hasNext = nextMate() >= 0, ans = g.pzAns ? '<div class="pz-ans"><span>答え</span>' + g.pzAns + '</div>' : '';
    if (g.result && g.result.winner === g.me) {
      setStatus('正解です', '詰みました(' + g.moves.length + '手)。' + (g.hints ? 'ヒント' + g.hints + '回。' : ''), 'ok',
        '<div class="cbtns">' + (hasNext ? btn('next', '次の問題', true) : '') + btn('retry', 'もう一度') + '</div>');
      return;
    }
    if (g.result) {
      setStatus('答えを確かめましょう', 'この局面は' + len + '手詰めでした。', '', ans + '<div class="cbtns">' + (g.pzAns ? '' : btn('ans', '答えを見る', true)) + btn('retry', 'もう一度') + (hasNext ? btn('next', '次の問題') : '') + '</div>');
      return;
    }
    if (g.pzFail) {
      setStatus('詰みがなくなりました', '相手の玉が逃げられる形になりました。最初からやり直せます。', 'bad',
        ans + '<div class="cbtns">' + btn('retry', 'やり直す', true) + (g.pzAns ? '' : btn('ans', '答えを見る')) + '</div>');
      return;
    }
    if (view.thinking) { setStatus('AIが受けを考えています<span class="dots"><i>.</i><i>.</i><i>.</i></span>', '', ''); return; }
    if (view.msg) { setStatus(view.msg.t, view.msg.s, view.msg.k); return; }
    setStatus(g.moves.length ? '続けて詰ませてください' : '詰みがあります(' + len + '手詰め)',
      g.moves.length ? 'AIはいちばん長く逃げる手で受けます。' : '対局で逃した局面です。相手の玉を詰ませてください。AIはいちばん長く逃げる手で受けます。', 'hint');
  }
  elStatus.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-p]');
    if (!b || !g || !g.pz) return;
    var k = b.dataset.p;
    if (k === 'retry') startMate(mateIndex(g.pz.k));
    else if (k === 'next') { var j = nextMate(); if (j >= 0) startMate(j); }
    else if (k === 'ans') showAnswer();
  });
  function renderMates() {
    var list = $('matesList'), html = '';
    $('matesCount').textContent = mates.length ? mates.length + '問' + (mates.filter(function (m) { return m.ok; }).length ? '・解いた ' + mates.filter(function (m) { return m.ok; }).length : '') : '';
    $('mates').classList.toggle('has', mates.length > 0);
    if (!mates.length) { list.innerHTML = '<li class="empty">まだありません。対局で詰みを逃すと、ここにたまります。</li>'; return; }
    mates.forEach(function (m, i) {
      var d = new Date(m.t), cur = g && g.pz && g.pz.k === m.k;
      html += '<li' + (cur ? ' class="cur"' : '') + '><button type="button" class="mt-go" data-m="' + i + '"><b>' + m.len + '手詰め</b><span>' + (d.getMonth() + 1) + '/' + d.getDate() + '・' + (LV[m.lv] ? LV[m.lv].name : '') + '戦</span>' +
        (m.ok ? '<em>解いた</em>' : '') + '</button><button type="button" class="mt-del" data-d="' + i + '" aria-label="' + m.len + '手詰めの問題を消す">×</button></li>';
    });
    list.innerHTML = html;
  }
  $('matesList').addEventListener('click', function (ev) {
    var go = ev.target.closest('[data-m]'), del = ev.target.closest('[data-d]');
    if (go) startMate(+go.dataset.m);
    else if (del) {
      var i = +del.dataset.d;
      confirmBox('この問題を消しますか?', '消す', 'やめる', function () { mates.splice(i, 1); saveMates(); });
    }
  });

  /* ---------- 振り返り ---------- */
  $('btnReview').addEventListener('click', function () { startReview(); });
  function startReview(mode) {
    if (!g || !g.moves.length) return;
    clearTimeout(autoRvT);
    killWorker(); view.thinking = false; view.hint = null; view.sel = null;
    rebuild();
    view.kifuAll = view.kifu.slice();
    view.review = { idx: g.moves.length, scores: g.analysis ? g.analysis.scores : null, best: g.analysis ? g.analysis.best : null, marks: null };
    if (view.review.scores) makeMarks();
    $('rvAnalyze').textContent = view.review.scores ? 'もう一度解析する' : 'AIで解析する';
    $('rvProg').textContent = view.review.scores ? '解析済み' : '';
    $('review').hidden = false;
    reviewGo(g.moves.length);
    // 解析がまだなら、すぐに始める(グラフは読めたところから伸びていく)
    if (!view.review.scores) analyze();
    if (mode !== 'load' && (mode !== 'auto' || window.innerWidth < 980)) { showGraph(); view.review.shownAt = Date.now(); }
  }
  // グラフ全体が見えるところまで送る。スマホは下の固定ボタンと広告の帯に隠れないよう、その分だけ上に
  function showGraph() {
    var rv = $('review').getBoundingClientRect(), gr = $('graph').getBoundingClientRect();
    var dock = document.querySelector('.m-play .dock'), dh = 0;
    if (dock && getComputedStyle(dock).position === 'fixed') dh = dock.getBoundingClientRect().height + 72;
    var room = window.innerHeight - dh - 12;
    var dy = gr.bottom + 34 - room;           // グラフの下(悪手・疑問手の見本まで)が見えるだけ下へ
    if (dy <= 0) return;
    var how = REDUCE ? 'auto' : 'smooth', el = $('graph');
    if (dy > rv.top - 10) { $('review').style.scrollMarginTop = '10px'; $('review').scrollIntoView({ block: 'start', behavior: how }); return; } // 見出しは画面の上に残す
    el.style.scrollMarginBottom = (window.innerHeight - room + 34) + 'px';
    el.scrollIntoView({ block: 'end', behavior: how });
  }
  function endReview() {
    if (!view.review) return;
    killWorker();
    view.review = null; $('review').hidden = true;
    rebuild(); render(true); renderEval();
  }
  function reviewGo(i) {
    var rv = view.review; if (!rv) return;
    i = Math.max(0, Math.min(g.moves.length, i));
    var prev = rv.idx;
    rv.idx = i;
    var pos = rebuild(i);
    if (i === prev + 1 && i > 0) {
      var p0 = E.play(g.sfen, g.moves.slice(0, i - 1)), m = E.fromUsi(p0, g.moves[i - 1]);
      if (m) { view.anim = { from: fromPoint(p0, m), to: E.mvTo(m), drop: !!E.mvDrop(m) }; koma(0.7); }
    }
    render(Math.abs(i - prev) > 1 || i === prev);
    $('rvPos').textContent = i + ' / ' + g.moves.length;
    $('rvFirst').disabled = $('rvPrev').disabled = i === 0;
    $('rvNext').disabled = $('rvLast').disabled = i === g.moves.length;
    $('rvResume').disabled = !view.legal.length;
    renderReviewNote();
    drawGraph();
  }
  function renderReviewNote() {
    var rv = view.review, i = rv.idx, html = '';
    if (rv.scores && rv.scores[i] != null) {
      var sc = rv.scores[i] * g.me;
      renderEval(sc);
      if (rv.best && rv.best[i] && rv.best[i].length) {
        var line = textLine(view.pos, rv.best[i], view.last);
        html += '<div><span class="k">AIの読み</span>' + line + '</div>';
      }
      var mk = rv.marks && rv.marks[i];
      if (mk) {
        var prevBest = rv.best[i - 1] && rv.best[i - 1][0];
        var pb = prevBest ? textLine(E.play(g.sfen, g.moves.slice(0, i - 1)), [prevBest], i > 1 ? lastToAt(i - 1) : -1) : '';
        var wy = reviewWhy(i), rs = wy && wy.w ? reasonText(wy.w, i - 1, g.moves[i - 1], wy.b || prevBest) : null;
        var body = rs ? view.kifuAll[i - 1] + ':' + rs.text + (!rs.usesBest && pb ? 'AIのおすすめは ' + pb + '。' : '') :
          view.kifuAll[i - 1] + ' で形勢を損ねました。' + (pb ? 'AIのおすすめは ' + pb + '。' : '') + (wy === 'busy' ? '<span class="why-wait">理由を調べています…</span>' : '');
        html = '<div class="rv-' + mk + '"><span class="k">' + (mk === 'bad' ? '悪手' : '疑問手') + '</span>' + body + '</div>' + html;
      }
    } else {
      $('evbar').hidden = true;
      html = rv.running ? '<div class="muted">AIが一手ずつ読んで、評価値グラフを描いています。</div>' : '<div class="muted">「AIで解析する」と、評価値グラフと悪手の印が出ます。</div>';
    }
    $('rvNote').innerHTML = html;
  }
  // 振り返りの印の手の理由。対局中に調べたものがあれば使い、なければ読む(終わったら書き直す)
  function reviewWhy(i) {
    var rv = view.review, played = g.moves[i - 1];
    rv.whys = rv.whys || {};
    if (rv.whys[i]) return rv.whys[i];
    var c = g.whys && g.whys[i];
    if (c && c.p === played) return (rv.whys[i] = c);
    rv.whys[i] = 'busy';
    var gid = g.started;
    coachAsk({ type: 'judge', sfen: g.sfen, moves: g.moves.slice(0, i - 1), played: played, best: null }, function (d) {
      if (!g || g.started !== gid || !view.review || view.review !== rv) return;
      rv.whys[i] = d.type === 'judge' && d.r && d.r.why ? { p: played, w: d.r.why, b: d.r.best && d.r.best.move } : { p: played, w: null };
      if (rv.idx === i) renderReviewNote();
    });
    return 'busy';
  }
  function lastToAt(i) { if (!i) return -1; var p = E.play(g.sfen, g.moves.slice(0, i - 1)), m = E.fromUsi(p, g.moves[i - 1]); return m ? E.mvTo(m) : -1; }
  ['rvFirst', 'rvPrev', 'rvNext', 'rvLast'].forEach(function (id) {
    $(id).addEventListener('click', function () {
      var rv = view.review; if (!rv) return;
      reviewGo({ rvFirst: 0, rvPrev: rv.idx - 1, rvNext: rv.idx + 1, rvLast: g.moves.length }[id]);
    });
  });
  $('rvResume').addEventListener('click', function () {
    var rv = view.review; if (!rv) return;
    var i = rv.idx;
    confirmBox(i + '手目の局面から指し直しますか?', '指し直す', 'やめる', function () {
      g.moves = g.moves.slice(0, i); g.result = null; g.rematch = true; g.analysis = null; clearMarksAfter(i);
      $('stamp').classList.remove('on'); elWrap.classList.remove('mated');
      view.review = null; $('review').hidden = true; view.msg = { t: '指し直し', s: i + '手目から続けます。この対局は成績に入りません。', k: '' };
      rebuild(); saveGame(); render(true);
      afterMove();
    });
  });
  $('rvAnalyze').addEventListener('click', analyze);
  $('rvClose').addEventListener('click', endReview);
  function analyze() {
    var rv = view.review; if (!rv || rv.running) return;
    rv.running = true; rv.scores = []; rv.best = []; rv.marks = {};
    $('rvAnalyze').disabled = true;
    var total = g.moves.length + 1, gid = g.started;
    $('rvProg').textContent = '解析中 0%';
    renderReviewNote();
    ask({ type: 'analyze', sfen: g.sfen, moves: g.moves.slice(), ms: g.moves.length > 150 ? 150 : g.moves.length > 80 ? 220 : 300 }, function (d, done) {
      if (!view.review || g.started !== gid) return;
      if (d.type === 'an') {
        rv.scores[d.i] = d.score; rv.best[d.i] = d.pv && d.pv.length ? d.pv : d.move ? [d.move] : [];
        $('rvProg').textContent = '解析中 ' + Math.round((d.i + 1) / total * 100) + '%';
        makeMarks(); drawGraph(); if (d.i === rv.idx || d.i === rv.idx - 1) renderReviewNote();
        renderKifu();
        return;
      }
      rv.running = false; $('rvAnalyze').disabled = false; $('rvAnalyze').textContent = 'もう一度解析する';
      $('rvProg').textContent = '解析済み';
      g.analysis = { scores: rv.scores, best: rv.best }; saveGame();
      scanMates(rv.scores);
      makeMarks(); drawGraph(); renderReviewNote(); renderKifu();
      // 解析が終わると形勢の帯が出て下へずれるので、開いた直後ならもう一度グラフ全体が見える位置へ
      if (rv.shownAt && Date.now() - rv.shownAt < 8000) { rv.shownAt = 0; setTimeout(showGraph, 60); }
    });
  }
  // あなたの手のうち、勝率を大きく下げた手に印
  function makeMarks() {
    var rv = view.review, s = rv.scores, i, marks = {};
    if (!s) return;
    for (i = 1; i < s.length; i++) {
      if (s[i] == null || s[i - 1] == null) continue;
      if (sideAt(i - 1) !== g.me) continue;
      var before = winRate(clampS(s[i - 1] * g.me)), after = winRate(clampS(s[i] * g.me)), drop = before - after;
      if (drop >= 0.2) marks[i] = 'bad'; else if (drop >= 0.1) marks[i] = 'dub';
    }
    rv.marks = marks;
    $('rvLegend').hidden = !Object.keys(marks).length;
  }
  function clampS(v) { return Math.max(-4000, Math.min(4000, v)); }
  // 評価値グラフ: 縦は評価値(あなたから見た点、+3000〜-3000で切る)、横は手数
  function niceStep(n) { return n <= 40 ? 10 : n <= 120 ? 20 : n <= 260 ? 50 : 100; }
  function drawGraph() {
    var rv = view.review, el = $('graph');
    if (!rv) return;
    var W = Math.round(el.clientWidth) || 320, H = Math.round(el.clientHeight) || 170;
    var n = g.moves.length, s = rv.scores || [], i, pts = [], v;
    // 縦の幅は、この対局の評価値の大きさに合わせて ±1000 / ±2000 / ±3000 から選ぶ
    var mx = 0;
    for (i = 0; i <= n; i++) if (s[i] != null) mx = Math.max(mx, Math.min(3000, Math.abs(s[i])));
    var G_R = mx <= 900 ? 1000 : mx <= 1800 ? 2000 : 3000, G_S = G_R === 1000 ? 500 : 1000;
    var pl = 46, pr = 12, pt = 12, pb = 22, pw = Math.max(40, W - pl - pr), ph = Math.max(40, H - pt - pb);
    el._geo = { pl: pl, pw: pw };
    var X = function (i) { return pl + (n ? i / n : 0) * pw; };
    var Y = function (v) { v = Math.max(-G_R, Math.min(G_R, v)); return pt + (1 - (v + G_R) / (2 * G_R)) * ph; };
    var f = function (x) { return x.toFixed(1); };
    var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="評価値グラフ(上があなたの有利、横は手数)">';
    svg += '<defs><clipPath id="gcU"><rect x="' + pl + '" y="0" width="' + pw + '" height="' + f(Y(0)) + '"/></clipPath>' +
      '<clipPath id="gcD"><rect x="' + pl + '" y="' + f(Y(0)) + '" width="' + pw + '" height="' + f(H - Y(0)) + '"/></clipPath></defs>';
    svg += '<rect class="g-bg" x="' + pl + '" y="' + pt + '" width="' + pw + '" height="' + ph + '" rx="4"/>';
    for (v = -G_R; v <= G_R; v += G_S) {
      var gy = f(Y(v));
      svg += '<line class="' + (v ? 'g-grid' : 'g-mid') + '" x1="' + pl + '" y1="' + gy + '" x2="' + (pl + pw) + '" y2="' + gy + '"/>';
      svg += '<text class="g-ylab' + (v ? '' : ' z') + '" x="' + (pl - 6) + '" y="' + gy + '" dy=".34em" text-anchor="end">' + (v > 0 ? '+' + v : v) + '</text>';
    }
    var st = niceStep(n);
    svg += '<text class="g-xlab" x="' + pl + '" y="' + (H - 6) + '" text-anchor="middle">0</text>';
    for (i = st; i <= n; i += st) {
      if (n - i < st * 0.35 && i !== n) continue;
      svg += '<line class="g-tick" x1="' + f(X(i)) + '" y1="' + (pt + ph) + '" x2="' + f(X(i)) + '" y2="' + (pt + ph + 4) + '"/>' +
        '<text class="g-xlab" x="' + f(X(i)) + '" y="' + (H - 6) + '" text-anchor="middle">' + i + '</text>';
    }
    if (n % st) svg += '<text class="g-xlab g-xend" x="' + f(X(n)) + '" y="' + (H - 6) + '" text-anchor="end">' + n + '手</text>';
    for (i = 0; i <= n; i++) { if (s[i] == null) continue; pts.push([X(i), Y(s[i] * g.me)]); }
    if (pts.length > 1) {
      var d = 'M' + pts.map(function (p) { return f(p[0]) + ' ' + f(p[1]); }).join('L');
      var area = d + 'L' + f(pts[pts.length - 1][0]) + ' ' + f(Y(0)) + 'L' + f(pts[0][0]) + ' ' + f(Y(0)) + 'Z';
      svg += '<path class="g-au" clip-path="url(#gcU)" d="' + area + '"/><path class="g-ad" clip-path="url(#gcD)" d="' + area + '"/>';
      svg += '<path class="g-line" d="' + d + '"/>';
    }
    if (rv.marks) for (var k in rv.marks) {
      if (s[k] == null) continue;
      svg += '<circle class="g-' + rv.marks[k] + '" cx="' + f(X(+k)) + '" cy="' + f(Y(s[k] * g.me)) + '" r="' + (rv.marks[k] === 'bad' ? 5 : 4) + '"/>';
    }
    var cx = X(rv.idx);
    svg += '<line class="g-cur" x1="' + f(cx) + '" y1="' + pt + '" x2="' + f(cx) + '" y2="' + (pt + ph) + '"/>';
    if (s[rv.idx] != null) {
      var cv = s[rv.idx] * g.me, cy = Y(cv), lab = rv.idx + '手目 ' + scoreText(cv);
      svg += '<circle class="g-dot" cx="' + f(cx) + '" cy="' + f(cy) + '" r="4.5"/>';
      var right = cx < pl + pw / 2, ty = cy < pt + 22 ? cy + 18 : cy - 10;
      svg += '<text class="g-curlab" x="' + f(cx + (right ? 8 : -8)) + '" y="' + f(ty) + '" text-anchor="' + (right ? 'start' : 'end') + '">' + lab + '</text>';
    }
    if (!pts.length) svg += '<text class="g-wait" x="' + f(pl + pw / 2) + '" y="' + f(pt + ph / 2) + '" dy=".34em" text-anchor="middle">' + (rv.running ? '解析中…' : '') + '</text>';
    svg += '</svg><span class="g-lab g-up" style="left:' + (pl + 8) + 'px">↑ あなた有利</span><span class="g-lab g-dn" style="left:' + (pl + 8) + 'px;bottom:' + (pb + 4) + 'px">↓ AI有利</span>';
    el.innerHTML = svg;
  }
  // グラフを押す・なぞると、その手の局面へ
  (function () {
    var el = $('graph'), down = false;
    function go(ev) {
      if (!view.review || !el._geo) return;
      var r = el.getBoundingClientRect(), gm = el._geo;
      var i = Math.round((ev.clientX - r.left - gm.pl) / gm.pw * g.moves.length);
      i = Math.max(0, Math.min(g.moves.length, i));
      if (i !== view.review.idx) reviewGo(i);
    }
    el.addEventListener('pointerdown', function (ev) { if (!view.review) return; down = true; try { el.setPointerCapture(ev.pointerId); } catch (e) {} go(ev); });
    el.addEventListener('pointermove', function (ev) { if (down) go(ev); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) { el.addEventListener(t, function () { down = false; }); });
    var rz = 0;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (view.review) drawGraph(); }, 120); });
  })();

  /* ---------- 棋譜のコピー(KIF) ---------- */
  $('btnCopy').addEventListener('click', function () {
    var text = kifText(), btn = this;
    function done(ok) { btn.textContent = ok ? 'コピーしました' : 'コピーできませんでした'; setTimeout(function () { btn.textContent = '棋譜をコピー(KIF)'; }, 1800); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
    else done(fallbackCopy(text));
  });
  function fallbackCopy(text) {
    var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta); return ok;
  }
  function pad(n, w) { n = '' + n; while (n.length < w) n = ' ' + n; return n; }
  function kifText() {
    var d = new Date(g.started), z = function (v) { return (v < 10 ? '0' : '') + v; };
    var h = handiOf(g.handi), ai = 'AI(' + LV[g.level].name + ')', you = 'あなた';
    var sen = h.k === 'hirate' ? (g.me > 0 ? you : ai) : you, go = h.k === 'hirate' ? (g.me > 0 ? ai : you) : ai;
    var out = ['# KIF形式棋譜ファイル', '# U-AIM 将棋 AI対局 https://shogi.u-aim.com/play/',
      '開始日時：' + d.getFullYear() + '/' + z(d.getMonth() + 1) + '/' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()),
      '手合割：' + h.name, (h.k === 'hirate' ? '先手：' : '下手：') + sen, (h.k === 'hirate' ? '後手：' : '上手：') + go,
      '手数----指手---------消費時間--'];
    var pos = E.fromSfen(g.sfen), prevTo = -1, i;
    for (i = 0; i < g.moves.length; i++) {
      var m = E.fromUsi(pos, g.moves[i]); if (!m) break;
      var t = moveText(pos, m, prevTo, true).replace(/[▲△]/, '').replace('同　', '同　');
      out.push(pad(i + 1, 4) + ' ' + t);
      prevTo = E.mvTo(m); E.make(pos, m); pos.sp = 0;
    }
    if (g.result) {
      var r = g.result, n = g.moves.length;
      var endWord = { mate: '詰み', resign: '投了', sennichite: '千日手', perpetual: '反則負け', maxmoves: '持将棋' }[r.reason];
      if (r.reason !== 'mate') out.push(pad(n + 1, 4) + ' ' + endWord);
      var winName = r.winner > 0 ? (h.k === 'hirate' ? '先手' : '下手') : (h.k === 'hirate' ? '後手' : '上手');
      out.push(r.winner ? 'まで' + n + '手で' + winName + 'の勝ち' : 'まで' + n + '手で引き分け');
    }
    return out.join('\n') + '\n';
  }

  /* ---------- 設定 ---------- */
  var setupSel = { level: pref.level, handi: pref.handi, side: pref.side };
  function openSetup(first) {
    setupSel = { level: g ? g.level : pref.level, handi: g ? g.handi : pref.handi, side: pref.side };
    renderSetup();
    $('setupClose').hidden = !!first;
    lastFocus = document.activeElement;
    $('setup').hidden = false;
    setTimeout(function () { var b = $('setup').querySelector('.su-lv[aria-checked="true"]'); if (b) b.focus(); }, 30);
  }
  function closeSetup() { $('setup').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  function renderSetup() {
    var i, html = '';
    for (i = 1; i <= 6; i++) {
      var r = rec(i), on = setupSel.level === i;
      html += '<button type="button" role="radio" class="su-lv" data-lv="' + i + '" aria-checked="' + on + '"><span class="su-n">' + i + '</span><b>' + LV[i].name +
        '</b><small>' + LV[i].sub + '</small><em>' + (r.w + r.l + r.d ? r.w + '勝' + r.l + '敗' : '') + '</em></button>';
    }
    $('suLevels').innerHTML = html;
    $('suHandi').innerHTML = HANDI.map(function (h) {
      return '<button type="button" role="radio" class="su-chip" data-h="' + h.k + '" aria-checked="' + (setupSel.handi === h.k) + '">' + h.name + '</button>';
    }).join('');
    var sides = [['sente', '先手'], ['gote', '後手'], ['random', '振り駒']];
    $('suSide').innerHTML = sides.map(function (s) {
      return '<button type="button" role="radio" class="su-chip" data-s="' + s[0] + '" aria-checked="' + (setupSel.side === s[0]) + '">' + s[1] + '</button>';
    }).join('');
    $('suSideSec').classList.toggle('off', setupSel.handi !== 'hirate');
    $('suSideSec').querySelector('legend').textContent = setupSel.handi !== 'hirate' ? 'あなたの手番(駒落ちはAIが先に指します)' : 'あなたの手番';
  }
  $('suLevels').addEventListener('click', function (ev) { var b = ev.target.closest('[data-lv]'); if (b) { setupSel.level = +b.dataset.lv; renderSetup(); $('suLevels').querySelector('[data-lv="' + b.dataset.lv + '"]').focus(); } });
  $('suHandi').addEventListener('click', function (ev) { var b = ev.target.closest('[data-h]'); if (b) { setupSel.handi = b.dataset.h; renderSetup(); } });
  $('suSide').addEventListener('click', function (ev) { var b = ev.target.closest('[data-s]'); if (b && setupSel.handi === 'hirate') { setupSel.side = b.dataset.s; renderSetup(); } });
  $('setupClose').addEventListener('click', closeSetup);
  $('setup').addEventListener('click', function (ev) { if (ev.target === this && !$('setupClose').hidden) closeSetup(); });
  $('setupGo').addEventListener('click', function () {
    pref = { level: setupSel.level, handi: setupSel.handi, side: setupSel.side }; save(PREF_KEY, pref);
    var start = function () { $('setup').hidden = true; newGame(pref.level, pref.handi, pref.side); };
    if (g && !g.result && g.moves.length > 1 && !g.rematch) {
      $('setup').hidden = true;
      confirmBox('今の対局をやめて、新しく始めますか?(負けとして記録します)', '新しく始める', 'やめる', function () {
        g.result = { winner: -g.me, reason: 'resign' }; recordResult(); start();
      });
    } else start();
  });
  $('btnSetup').addEventListener('click', function () { openSetup(false); });
  $('btnNew').addEventListener('click', function () { openSetup(false); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if (!$('promo').hidden) { cancelPromo(); return; }
      if (!$('confirm').hidden) { $('confirmNo').click(); return; }
      if (!$('setup').hidden && !$('setupClose').hidden) { closeSetup(); return; }
      if (view.review) { endReview(); return; }
    }
    if (ev.target.closest && ev.target.closest('input,textarea,select,.dialog')) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    var k = ev.key.toLowerCase();
    if (k === 'h') hint();
    else if (k === 'u') undo();
    else if (view.review && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && !(ev.target.closest && ev.target.closest('.board'))) {
      ev.preventDefault(); reviewGo(view.review.idx + (ev.key === 'ArrowLeft' ? -1 : 1));
    }
  });

  /* ---------- 強さの表 ---------- */
  (function () {
    var html = '', i;
    for (i = 1; i <= 6; i++) html += '<li><span class="lt-n">' + i + '</span><b>' + LV[i].name + '</b><span class="lt-sub">' + LV[i].sub + '</span><p>' + LV[i].desc + '</p></li>';
    $('lvTable').innerHTML = html;
  })();

  /* ---------- 始まり ---------- */
  renderSound();
  var saved = load(GAME_KEY, null);
  if (saved && saved.v === 1 && saved.sfen && Array.isArray(saved.moves) && LV[saved.level]) {
    g = saved;
    rebuild();
    if (!g.result && !g.pz) view.msg = { t: '前回の続きです', s: g.moves.length + '手目まで指してあります。' + (view.pos.turn === g.me ? 'あなたの番です。' : ''), k: '' };
    render(true);
    if (g.result) { if (g.result.reason === 'mate') elWrap.classList.add('mated'); if (g.moves.length && !g.pz) startReview('load'); }
    else afterMove();
  } else {
    g = { v: 1, sfen: E.START, handi: 'hirate', level: pref.level, me: 1, moves: [], result: null, hints: 0, undos: 0, started: Date.now(), recorded: true, rematch: true, idle: true };
    rebuild();
    view.msg = { t: '強さを選んで対局開始', s: '「新しい対局」から強さ・手合・手番を選べます。', k: '' };
    render(true);
    openSetup(true);
  }
  renderEvalBtn();
  renderCoachBtn();
  renderMates();
  renderEval();
  if (g && !g.result && !g.idle && view.pos.turn === g.me) coachPrep();
})();
