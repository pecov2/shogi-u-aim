/*
 * AdSense 設定(ここだけ編集すれば広告の出し方を変えられます)
 * - 本番(shogi.u-aim.com)でだけ広告を読み込みます。PCで index.html を開いたときは出ません。
 * - SLOT に広告ユニットの番号(data-ad-slot の数字)を入れると、盤面の下に広告枠が出ます。
 *   空のままなら枠は出ません(サイトで自動広告が有効なら、Google側が配置します)。
 */
(function () {
  'use strict';
  var CLIENT = 'ca-pub-8050823753741478';
  var SLOT = '';   // 例: '1234567890'
  var HOSTS = ['shogi.u-aim.com', 'app.u-aim.com'];

  if (HOSTS.indexOf(location.hostname) < 0) return;

  var s = document.createElement('script');
  s.async = true;
  s.crossOrigin = 'anonymous';
  s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + CLIENT;
  document.head.appendChild(s);

  var box = document.getElementById('adSlot');
  if (!box || !SLOT) return;
  box.hidden = false;
  box.innerHTML = '<div class="ad-label">広告</div>' +
    '<ins class="adsbygoogle" style="display:block" data-ad-client="' + CLIENT + '" data-ad-slot="' + SLOT +
    '" data-ad-format="auto" data-full-width-responsive="true"></ins>';
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* 広告が出なくてもゲームは動く */ }
})();
