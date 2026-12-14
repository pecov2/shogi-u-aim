#!/bin/bash
# 毎日の自動追加。GitHub Actions(.github/workflows/daily.yml)から呼ぶ。手元でも bash tools/daily/run.sh で動く。
# 1. 生成器(gen.c・ext.c)で候補を作る  2. verify.js でサイトの shogi.js を使って詰み・余詰・最善の受けを確かめる
# 3. add.js で盤面チェックと似た問題の除去をして、少ない種類を優先しながら手数ごとに決まった数だけ puzzles.js に足す
set -u
cd "$(dirname "$0")"
W=${WORK:-$(mktemp -d)}; S=${GEN_SECS:-300}; X=${EXT_SECS:-25}
gcc -O2 -o "$W/gen" gen.c && gcc -O2 -o "$W/ext" ext.c && gcc -O2 -o "$W/gen3" ../variety/gen3.c || exit 1
R=$(date +%s)
for K in 1 2 3 4; do timeout $((S + 60)) "$W/gen" $K $((R + K)) $S seeds.txt > "$W/g$K.txt" 2> "$W/g$K.err" & done
node seeds.js 7 24 > "$W/b7.txt"; node seeds.js 9 24 > "$W/b9.txt"; node seeds.js 11 16 > "$W/b11.txt"; node seeds.js 13 8 > "$W/b13.txt"
timeout $((S + 120)) "$W/ext" 5 "$W/b7.txt" 3 $X > "$W/e5.txt" 2> "$W/e5.err" &
timeout $((S + 120)) "$W/ext" 6 "$W/b9.txt" 3 $X > "$W/e6.txt" 2> "$W/e6.err" &
# 高手数(十三手詰・十五手詰)も毎日少し足す
timeout $((S + 120)) "$W/ext" 7 "$W/b11.txt" 3 $((X * 2)) > "$W/e7.txt" 2> "$W/e7.err" &
timeout $((S + 120)) "$W/ext" 8 "$W/b13.txt" 3 $((X * 2)) > "$W/e8.txt" 2> "$W/e8.err" &
# 少ない種類(玉の位置・手筋)をねらって作る(tools/variety/gen3.c)。どれを選ぶかは plan.js が今の問題から決める
read Z T <<< "$(node ../variety/plan.js)"; echo "rare zone=$Z want=$T"
node ../variety/seeds2.js "$Z" 400 > "$W/sz.txt"; node ../variety/seeds2.js 0 400 > "$W/s0.txt"
for K in 2 3; do
  timeout $((S + 60)) "$W/gen3" $K $((R + 10 + K)) $S "$W/sz.txt" "$Z" 4096 0 0 > "$W/z$K.txt" 2> "$W/z$K.err" &
  timeout $((S + 60)) "$W/gen3" $K $((R + 20 + K)) $S "$W/s0.txt" 0 "$T" 0 0 > "$W/t$K.txt" 2> "$W/t$K.err" &
done
wait
for f in g1 g2 g3 g4 e5 e6 e7 e8 z2 z3 t2 t3; do echo "$f $(wc -l < "$W/$f.txt")"; done
# 手数ごとに多すぎる候補は減らしてから確かめる
for f in g1 g2 g3 g4 e5 e6 e7 e8 z2 z3 t2 t3; do shuf -n 60 "$W/$f.txt"; done | shuf > "$W/cands.txt"
timeout 2400 node verify.js "$W/cands.txt" > "$W/ok.jsonl" 2> "$W/verify.err"
echo "verified $(wc -l < "$W/ok.jsonl")"
node add.js "$(TZ=Asia/Tokyo date +%F)" "$W/ok.jsonl"
