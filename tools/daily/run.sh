#!/bin/bash
# 毎日の自動追加。GitHub Actions(.github/workflows/daily.yml)から呼ぶ。手元でも bash tools/daily/run.sh で動く。
# 1. 生成器(gen.c・ext.c)で候補を作る  2. verify.js でサイトの shogi.js を使って詰み・余詰・最善の受けを確かめる
# 3. add.js で盤面チェックと重複除去をして、手数ごとに決まった数だけ puzzles.js に足す
set -u
cd "$(dirname "$0")"
W=${WORK:-$(mktemp -d)}; S=${GEN_SECS:-300}; X=${EXT_SECS:-25}
gcc -O2 -o "$W/gen" gen.c && gcc -O2 -o "$W/ext" ext.c || exit 1
R=$(date +%s)
for K in 1 2 3 4; do timeout $((S + 60)) "$W/gen" $K $((R + K)) $S seeds.txt > "$W/g$K.txt" 2> "$W/g$K.err" & done
node seeds.js 7 24 > "$W/b7.txt"; node seeds.js 9 24 > "$W/b9.txt"
timeout $((S + 120)) "$W/ext" 5 "$W/b7.txt" 3 $X > "$W/e5.txt" 2> "$W/e5.err" &
timeout $((S + 120)) "$W/ext" 6 "$W/b9.txt" 3 $X > "$W/e6.txt" 2> "$W/e6.err" &
wait
for f in g1 g2 g3 g4 e5 e6; do echo "$f $(wc -l < "$W/$f.txt")"; done
# 手数ごとに多すぎる候補は減らしてから確かめる
for f in g1 g2 g3 g4 e5 e6; do shuf -n 60 "$W/$f.txt"; done | shuf > "$W/cands.txt"
timeout 2400 node verify.js "$W/cands.txt" > "$W/ok.jsonl" 2> "$W/verify.err"
echo "verified $(wc -l < "$W/ok.jsonl")"
node add.js "$(TZ=Asia/Tokyo date +%F)" "$W/ok.jsonl"
