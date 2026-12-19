/* 出題の順番と解いた記録(詰将棋・必至・受けで共通)
   - 「次の問題」は、まだノーミスで解いていない問題からランダムに選ぶ(最近出した問題はなるべく避ける)
   - ミス・ヒント・答えを見た問題は、ノーミスで解けるまで出題に残る
   - 記録はこの端末のブラウザ(localStorage)に保存する */
(function () {
  'use strict';
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function Store(key, alias) {
    this.key = key; this.alias = alias || {};
    this.tainted_ = {}; // このページを開いている間に、ミス・ヒント・答えを見た問題
    this.recent = [];   // 最近出した問題(新しい順)
  }
  Store.prototype.load = function () {
    var s;
    try { s = JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { return {}; }
    // 整理で消した番号の記録は、残した代表の問題の記録として数える(alias.js)
    for (var k in s) if (s[k] && has(this.alias, k)) s[this.alias[k]] = true;
    return s;
  };
  Store.prototype.write = function (s) {
    try { localStorage.setItem(this.key, JSON.stringify(s)); } catch (e) { /* 保存できなくても遊べる */ }
  };
  Store.prototype.mark = function (id) {
    var s;
    try { s = JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { s = {}; }
    s[id] = true; this.write(s);
  };
  // ids の記録を消す(旧番号で残っている記録も消す)
  Store.prototype.forget = function (ids) {
    var s, set = {}, k;
    try { s = JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { s = {}; }
    ids.forEach(function (id) { set[id] = true; });
    for (k in s) if (set[k] || (has(this.alias, k) && set[this.alias[k]])) delete s[k];
    this.write(s);
  };
  Store.prototype.taint = function (id) { this.tainted_[id] = true; };
  Store.prototype.tainted = function (id) { return !!this.tainted_[id]; };
  Store.prototype.seen = function (id) {
    var i = this.recent.indexOf(id);
    if (i >= 0) this.recent.splice(i, 1);
    this.recent.unshift(id);
    if (this.recent.length > 60) this.recent.length = 60;
  };
  // pool のうち、まだ記録のない問題
  Store.prototype.open = function (pool, s) {
    s = s || this.load();
    return pool.filter(function (p) { return !s[p.id]; });
  };
  // 次に出す問題をランダムに選ぶ。cur(今の問題)と最近出した問題はなるべく避ける。
  // 残りが cur だけなら cur、ひとつもなければ null
  Store.prototype.pick = function (pool, cur) {
    var open = this.open(pool), rest = open.filter(function (p) { return p !== cur; });
    if (!rest.length) return open.length ? cur : null;
    var keep = Math.min(this.recent.length, Math.floor(rest.length / 2)), avoid = this.recent.slice(0, keep);
    var fresh = rest.filter(function (p) { return avoid.indexOf(p.id) < 0; });
    var a = fresh.length ? fresh : rest;
    return a[Math.floor(Math.random() * a.length)];
  };

  window.UaimDeck = { store: function (key, alias) { return new Store(key, alias); } };
})();
