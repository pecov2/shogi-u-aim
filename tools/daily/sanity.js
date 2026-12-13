// 盤面の妥当性チェック: 玉は玉方に1枚だけ・攻方に玉なし・駒の数・二歩・行き所のない駒・最初に玉に王手がかかっていない・持駒の数
const E=require(require('path').join(__dirname, '..', '..', 'shogi.js'));
const TOT=[0,18,4,4,4,4,2,2];
const UN={1:1,2:2,3:3,4:4,5:5,6:6,7:7,9:1,10:2,11:3,12:4,14:6,15:7};
function check(sfen){
  const errs=[]; const parts=sfen.trim().split(/\s+/); const rows=parts[0].split('/');
  if(rows.length!==9) errs.push('rows');
  const p=E.fromSfen(sfen); const b=p.board;
  let dk=0,ak=0; const cnt=new Array(8).fill(0); const pa={},pd={};
  for(let s=0;s<81;s++){const v=b[s]; if(!v) continue; const t=Math.abs(v), r=(s/9)|0, c=s%9;
    if(v===-8){dk++;continue;} if(v===8){ak++;continue;}
    if(!UN[t]){errs.push('bad piece '+v);continue;} cnt[UN[t]]++;
    if(v>0){ if((t===1||t===2)&&r===0) errs.push('dead piece'); if(t===3&&r<=1) errs.push('dead knight'); if(t===1){ if(pa[c]) errs.push('nifu A'); pa[c]=1; } }
    else { if((t===1||t===2)&&r===8) errs.push('dead piece d'); if(t===3&&r>=7) errs.push('dead knight d'); if(t===1){ if(pd[c]) errs.push('nifu D'); pd[c]=1; } }
  }
  // 行ごとの幅
  for(const row of rows){ let w=0; for(const ch of row){ if(ch>='1'&&ch<='9') w+=+ch; else if(ch!=='+') w++; } if(w!==9) errs.push('row width '+w); }
  if(dk!==1) errs.push('defender kings='+dk); if(ak) errs.push('attacker king');
  for(let t=1;t<=7;t++) if(cnt[t]+p.hand[0][t]>TOT[t]) errs.push('too many '+t);
  if(E.toSfen(p)!==sfen.trim()) errs.push('roundtrip');
  if(dk===1){ const k=E.kingSq(b); if(E.givesCheck && E.givesCheck(p)) errs.push('king already in check'); }
  return errs;
}
module.exports=check;
if(require.main===module){
  global.window={}; require(require('path').join(__dirname, '..', '..', 'puzzles.js')); require(require('path').join(__dirname, '..', '..', 'hisshi.js'));
  let bad=0;
  for(const [name,arr] of [['tsume',window.PUZZLES],['hisshi',window.HISSHI]]) for(const q of arr){ const e=check(q.sfen); if(e.length){bad++; console.log(name,q.id,q.sfen,e.join(','));} }
  console.log('bad',bad);
}
