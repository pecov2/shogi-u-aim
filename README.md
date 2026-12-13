# shogi.u-aim.com

詰将棋パズル（1手詰〜13手詰）。GitHub Pages で公開し、`main` に push すると https://shogi.u-aim.com/ に反映されます。

元は app.u-aim.com/tsume/ で公開していたものです。

## ファイル
- `index.html` / `style.css`: 画面
- `shogi.js`: 将棋のルール
- `puzzles.js`: 問題データ（自前の生成器で自動生成）。毎日 日本時間の朝5時ごろ、GitHub Actions(`.github/workflows/daily.yml`)が10問ほど足します。足した問題には `added` に日付が入り、サイトに「今日の新作」として出ます
- `tools/daily/`: 毎日の自動追加(生成器 gen.c・ext.c、サイトの shogi.js での検証 verify.js、盤面チェック sanity.js、追加 add.js)
- `tools/og/`: og.jpg の問題数を描き直すスクリプトと元画像
- `app.js`: 画面の動き。`#m13-1` のように問題IDをURLの後ろに付けるとその問題から始まります
- `uke/`: 受けの手筋(逃れ将棋)のページ。王手や詰めろをかけられた玉方の側で、詰みを逃れる受けを探す問題。問題は `uke/uke-data.js`、作り方は `tools/uke/`。`#u1-1` のように問題IDを付けるとその問題から始まります
- `kakugen/`: 将棋の格言の一覧ページ(index.html は生成物。元データと生成スクリプトはプロジェクトファイルの tools/kakugen/)
- `ads.js`: AdSense の設定（shogi.u-aim.com と app.u-aim.com でだけ読み込み）
