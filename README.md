# shogi.u-aim.com

詰将棋パズル（1手詰〜17手詰）。GitHub Pages で公開し、`main` に push すると https://shogi.u-aim.com/ に反映されます。

元は app.u-aim.com/tsume/ で公開していたものです。

## ファイル
- `index.html` / `style.css`: 画面
- `shogi.js`: 将棋のルール
- `puzzles.js`: 問題データ（自前の生成器で自動生成）。毎日 日本時間の朝5時ごろ、GitHub Actions(`.github/workflows/daily.yml`)が10問ほど足します。足した問題には `added` に日付が入り、サイトに「今日の新作」として出ます
- `tools/daily/`: 毎日の自動追加(生成器 gen.c・ext.c、サイトの shogi.js での検証 verify.js、盤面チェック sanity.js、追加 add.js)。似た問題や解いた感触が同じ問題は足さず、少ない種類(詰め上がりの形・玉の位置・初手・手筋)を先に選ぶ。足した問題は各手数の最後に並ぶ
- `tools/variety/`: 問題の種類と似ている問題の判定(feat.js)、種類をねらう生成器(gen2.c・seeds2.js・plan.js)、候補の選び出し(pick.js)、2026年12月の一度きりの整理(tidy.js)
  - 2026年12月の2回目: `kind.js`(解いた感触の分類: 詰め上がりの形・手筋・初手・主役の駒・玉の位置。`feel`/`feelLoose` と少ない種類の数え上げ `rarity`)、`stats.js`(分類ごとの数)、`gen3.c`(詰め上がり・手筋・初手もねらえる生成器。毎朝の自動追加もこれを使う)、`bases.js`(手数を伸ばす元を少ない種類から選ぶ)、`pick3.js`(候補を少ない種類から選んで足す)、`tidy2.js`(感触が同じ問題の一度きりの整理)、`mix.js`(似た問題が続かないように並べ替える)
- `alias.js`: 整理で消した問題の番号 → 残した似た問題の番号。古いリンク(`#m3-12` など)と解いた記録はこちらへ案内される
- `tools/og/`: og.jpg の問題数を描き直すスクリプトと元画像
- `app.js`: 画面の動き。`#m13-1` のように問題IDをURLの後ろに付けるとその問題から始まります
- `deck.js`: 出題の順番と記録(詰将棋・必至・受けで共通)。「次の問題」は、まだノーミスで解いていない問題からランダムに選ぶ。ミス・ヒント・答えを見た問題は、ノーミスで解けるまで出題に残る。記録は localStorage の `uaim.tsume.clean.v1`・`uaim.uke.clean.v1`(ノーミス)と、これまでの `uaim.tsume.solved.v1`・`uaim.uke.solved.v1`(解いた)
- `uke/`: 受けの手筋(逃れ将棋)のページ。王手や詰めろをかけられた玉方の側で、詰みを逃れる受けを探す問題。問題は `uke/uke-data.js`、作り方は `tools/uke/`。`#u1-1` のように問題IDを付けるとその問題から始まります
- `kakugen/`: 将棋の格言の一覧ページ(index.html は生成物。元データと生成スクリプトはプロジェクトファイルの tools/kakugen/)
- `play/`: AI対局のページ。将棋AIは自作の `play/engine.js`(合法手生成・探索・評価。Web Worker でも動く)、画面は `play/play.js`。強さは engine.js の `LEVELS`(1〜6)。対局と成績はブラウザの localStorage(`uaim.play.*`)に保存
- `ads.js`: AdSense の設定（shogi.u-aim.com と app.u-aim.com でだけ読み込み）
