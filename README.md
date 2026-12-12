# shogi.u-aim.com

詰将棋パズル（1手詰〜13手詰）。GitHub Pages で公開し、`main` に push すると https://shogi.u-aim.com/ に反映されます。

元は app.u-aim.com/tsume/ で公開していたものです。

## ファイル
- `index.html` / `style.css`: 画面
- `shogi.js`: 将棋のルール
- `puzzles.js`: 問題データ（PCの tools/ で自動生成）
- `app.js`: 画面の動き。`#m13-1` のように問題IDをURLの後ろに付けるとその問題から始まります
- `kakugen/`: 将棋の格言の一覧ページ(index.html は生成物。元データと生成スクリプトはプロジェクトファイルの tools/kakugen/)
- `ads.js`: AdSense の設定（shogi.u-aim.com と app.u-aim.com でだけ読み込み）
