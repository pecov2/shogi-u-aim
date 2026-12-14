/* 解いた感触の種類をねらって詰将棋を作る生成器(2026年12月。gen2.c に、詰め上がりの形・手筋・初手の条件を足したもの)
   usage: gen3 K seed seconds seedfile zone want fin first [maxpieces]
   zone : 0 どこでも / 1 中段 / 2 入玉形 / 3 端 / 4 一段目 / 5 上部 / 6 隅   (gen2.c と同じ)
   want : 手筋のビット。指定したビットはすべて満たす(0 なら条件なし)
          1 合駒 2 空き王手 4 両王手 8 不成 16 打ち歩詰め回避 32 中合 64 移動合 128 遠打 256 焦点の捨て駒
          512 玉を追う(玉が2マス以上動く) 1024 都詰め 2048 捨て駒なし(静かな手だけ)
   fin  : 詰め上がりの形(0 なら条件なし。kind.js の finishShape と同じ分け方)
          1 一間龍 2 突き歩 3 香(遠) 4 飛(遠) 5 角(遠) 6 馬(遠) 7 龍(遠) 8 両王手詰め 9 空き王手詰め
          10 尻金 11 引き銀 12 吊るし桂 13 頭銀・肩銀 14 香(近) 15 飛(近) 16 角(近) 17 龍(隣・斜め) 18 馬(隣・縦横)
          20 頭金 21 腹金 22 肩金
          4096 玉方の合駒(駒打ち)の手順も認める(条件ではない)
   first: 0 なんでも / 1 打つ / 2 盤上の駒を動かす(取らない) / 3 取らない(打つか動かす)
   出力は gen.c と同じ形式(K|sfen|手順|ties|駒数)。 */
#define main gen_main_unused
#include "../daily/gen.c"
#undef main

static int ZONE=0, WANT=0, FIN=0, FIRST=0;
static int zoneOf(const Pos*p){ int k=kingSq(p->b); if(k<0) return -1; int r=k/9,c=k%9,ce=c<8-c?c:8-c;
  if(r>=6) return 2; if(r<=1&&ce<=1) return 6; if(ce==0) return 3; if(r==0) return 4; if(r<=2) return 5; return 1; }
static int inZone(const Pos*p){ return ZONE==0 || zoneOf(p)==ZONE; }
static int cheb(int a,int b){ int dr=a/9-b/9, dc=a%9-b%9; if(dr<0)dr=-dr; if(dc<0)dc=-dc; return dr>dc?dr:dc; }
static int checkersOf(const int8_t*b,int*out){ int k=kingSq(b),n=0; for(int s=0;s<81;s++) if(b[s]>0&&attacks(b,s,b[s],k)) out[n++]=s; return n; }
static int nDef(const int8_t*b,int sq){ int n=0; for(int s=0;s<81;s++) if(b[s]<0&&attacks(b,s,b[s],sq)) n++; return n; }
static int finishCode(const Pos*end,const Move*last){
  int ch[16]; int n=checkersOf(end->b,ch); if(n>=2) return 8; if(n<1) return 0; int s=ch[0]; if(s!=last->to) return 9;
  int k=kingSq(end->b), t=end->b[s], dr=s/9-k/9, dc=s%9-k%9; if(dc<0)dc=-dc; int adj=cheb(s,k)==1;
  if(t==5||t==9||t==10||t==11||t==12) return (dr==1&&dc==0)?20: dr==0?21: (dr==-1&&dc==0)?10:22;
  if(t==4) return dr==-1?11:13;
  if(t==3) return 12; if(t==2) return adj?14:3; if(t==1) return 2;
  if(t==7) return adj?15:4; if(t==6) return adj?16:5;
  if(t==15){ if(adj) return 17; if((dr==0&&dc==2)||(dc==0&&(dr==2||dr==-2))) return 1; return 7; }
  if(t==14) return adj?18:6;
  return 0;
}
static int lineFlags3(const Pos*root,const Line*L,int*fin,int*first){
  Pos cur=*root; int f=0, k0=kingSq(root->b), sac=0;
  { const Move*m=&L->mv[0]; *first = m->drop?1: root->b[m->to]<0?4: 2; }
  for(int i=0;i<L->n;i++){ const Move*m=&L->mv[i]; Pos nx;
    if(i%2==0){
      if(cur.h[0][1]){ int k=kingSq(cur.b); for(int s=9;s<81;s++){ if(cur.b[s]) continue; int c=s%9,dup=0; for(int r=0;r<9;r++) if(cur.b[r*9+c]==1){dup=1;break;} if(dup) continue;
          if(!attacks(cur.b,s,1,k)) continue; Move pm={-1,(int8_t)s,1,0}; Pos np; applyMove(&cur,1,&pm,&np); Move dm[600]; if(legalDefender(&np,dm)==0){ f|=16; break; } } }
      int kb=kingSq(cur.b);
      if(m->drop && (m->drop==2||m->drop==6||m->drop==7) && cheb(m->to,kb)>=2) f|=128;
      applyMove(&cur,1,m,&nx);
      int ch[16]; int nc=checkersOf(nx.b,ch); if(nc>=2) f|=4;
      if(!m->drop){ int k=kingSq(nx.b); if(!attacks(nx.b,m->to,nx.b[m->to],k)) f|=2;
        int t=cur.b[m->from]; if(t<0)t=-t; int fr=m->from/9,tr=m->to/9; if(PROMO[t]&&!m->promote&&(fr<=2||tr<=2)&&t!=1) f|=8; }
      if(i+1<L->n && L->mv[i+1].to==m->to){ sac=1; if(nDef(nx.b,m->to)>=2) f|=256; }
    } else {
      int kb=kingSq(cur.b);
      if(m->drop){ f|=1; if(cheb(m->to,kb)>=2) f|=32; }
      else if(cur.b[m->from]!=-8 && cur.b[m->to]==0) f|=64;
      applyMove(&cur,-1,m,&nx); }
    if(i==L->n-1) *fin=finishCode(&nx,m);
    cur=nx; }
  int ke=kingSq(cur.b); if(cheb(k0,ke)>=2) f|=512; if(ke==40) f|=1024; if(!sac) f|=2048;
  return f;
}
static int finOk(int fc){ if(!FIN) return 1; if(FIN==13) return fc==13; return fc==FIN; }
static int firstOk(int fm){ if(!FIRST) return 1; if(FIRST==1) return fm==1; if(FIRST==2) return fm==2; return fm!=4; }
int main(int argc,char**argv){
  if(argc<9){fprintf(stderr,"gen3 K seed seconds seedfile zone want fin first [maxpieces]\n");return 1;}
  int K=atoi(argv[1]); rng_s^=(uint64_t)atoll(argv[2])*0x2545F4914F6CDD1DULL; for(int i=0;i<10;i++)rnd64();
  double tlim=atof(argv[3]); ZONE=atoi(argv[5]); WANT=atoi(argv[6]); FIN=atoi(argv[7]); FIRST=atoi(argv[8]); int maxp=argc>9?atoi(argv[9]):10;
  if(WANT&(1|32|4096)) allowDropDef=1; WANT&=~4096;
  init_tables(); init_search(22);
  static char seeds[5000][128]; int ns=0; FILE*f=fopen(argv[4],"r"); char ln[256];
  while(f&&ns<5000&&fgets(ln,sizeof ln,f)){ln[strcspn(ln,"\n")]=0; if(*ln) strcpy(seeds[ns++],ln);} if(f)fclose(f);
  if(!ns){fprintf(stderr,"no seeds\n");return 1;}
  time_t t0=time(NULL); long evals=0,found=0,miss=0;
  long long evalBudget = K<=5?60000: K==6?150000:300000;
  while(difftime(time(NULL),t0)<tlim){
    Pos cur; if(!fromSfen(seeds[rnd(ns)],&cur)) continue;
    int curScore=-1, stall=0;
    while(stall<1500 && difftime(time(NULL),t0)<tlim){
      Pos c=cur; int nm=1+rnd(2); for(int i=0;i<nm;i++) mutate(&c);
      if(!inZone(&c)||!legalPos(&c)||npieces(&c)>maxp||nhand(&c)>4||natt(&c)+nhand(&c)<2) { stall++; continue; }
      aborted=0; nodes=0; budget=evalBudget; int L=mateLength(&c,K); evals++;
      if(L<=0){stall++; continue;}
      int sc=L*4, w=0;
      if(L==K){ aborted=0; nodes=0; budget=evalBudget; w=countFirstWins(&c,K); sc+= w==1?3: w==2?1:0; }
      if(sc>=curScore){ if(sc>curScore) stall=0; else stall++; cur=c; curScore=sc; } else { stall++; continue; }
      if(L==K && w==1){ Line Ln; if(fullVerify(&c,K,&Ln)){ int fc=0,fm=0; int fl=lineFlags3(&c,&Ln,&fc,&fm);
          if((WANT && (fl&WANT)!=WANT) || !finOk(fc) || !firstOk(fm)) { miss++; stall+=50; continue; }
          char sf[160]; toSfen(&c,sf); printf("%d|%s|",K,sf);
          for(int i=0;i<Ln.n;i++) printf("%d,%d,%d,%d;",Ln.mv[i].drop?0:Ln.mv[i].from,Ln.mv[i].to,Ln.mv[i].drop,Ln.mv[i].promote);
          printf("|%d|%d\n",Ln.ties,npieces(&c)+nhand(&c)); fflush(stdout); found++; break; } }
    }
  }
  fprintf(stderr,"K=%d zone=%d want=%d fin=%d first=%d evals=%ld found=%ld miss=%ld\n",K,ZONE,WANT,FIN,FIRST,evals,found,miss);
}
