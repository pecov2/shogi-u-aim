/* 種類をねらって詰将棋を作る生成器(tools/daily/gen.c の山登りに、玉の位置と手筋の条件を足したもの)
   usage: gen2 K seed seconds seedfile zone want [maxpieces]
   zone: 0 どこでも / 1 中段(三〜五段目・端でない) / 2 入玉形(七段目より下) / 3 端(端の筋・三段目より下)
         4 一段目の中ほど / 5 二〜三段目の中ほど
   want(手筋のビット。0 なら条件なし): 1 合駒 2 空き王手 4 両王手 8 不成 16 打ち歩詰め回避
   出力は gen.c と同じ形式(K|sfen|手順|ties|駒数)。 */
#define main gen_main_unused
#include "../daily/gen.c"
#undef main

static int ZONE=0, WANT=0;
static int zoneOf(const Pos*p){ int k=kingSq(p->b); if(k<0) return -1; int r=k/9,c=k%9,ce=c<8-c?c:8-c;
  if(r>=6) return 2; if(r<=1&&ce<=1) return 6; if(ce==0) return 3; if(r==0) return 4; if(r<=2) return 5; return 1; }
static int inZone(const Pos*p){ return ZONE==0 || zoneOf(p)==ZONE; }
static int nCheckers(const int8_t*b){ int k=kingSq(b),n=0; for(int s=0;s<81;s++) if(b[s]>0&&attacks(b,s,b[s],k)) n++; return n; }
static int lineFlags(const Pos*root,const Line*L){
  Pos cur=*root; int f=0;
  for(int i=0;i<L->n;i++){ const Move*m=&L->mv[i]; Pos nx;
    if(i%2==0){
      if(cur.h[0][1]){ int k=kingSq(cur.b); for(int s=9;s<81;s++){ if(cur.b[s]) continue; int c=s%9,dup=0; for(int r=0;r<9;r++) if(cur.b[r*9+c]==1){dup=1;break;} if(dup) continue;
          if(!attacks(cur.b,s,1,k)) continue; Move pm={-1,(int8_t)s,1,0}; Pos np; applyMove(&cur,1,&pm,&np); Move dm[600]; if(legalDefender(&np,dm)==0){ f|=16; break; } } }
      applyMove(&cur,1,m,&nx);
      int nc=nCheckers(nx.b); if(nc>=2) f|=4;
      if(!m->drop){ int k=kingSq(nx.b); if(!attacks(nx.b,m->to,nx.b[m->to],k)) f|=2;
        int t=cur.b[m->from]; if(t<0)t=-t; int fr=m->from/9,tr=m->to/9; if(PROMO[t]&&!m->promote&&(fr<=2||tr<=2)&&t!=1) f|=8; }
    } else { if(m->drop) f|=1; applyMove(&cur,-1,m,&nx); }
    cur=nx; }
  return f;
}
int main(int argc,char**argv){
  if(argc<7){fprintf(stderr,"gen2 K seed seconds seedfile zone want [maxpieces]\n");return 1;}
  int K=atoi(argv[1]); rng_s^=(uint64_t)atoll(argv[2])*0x2545F4914F6CDD1DULL; for(int i=0;i<10;i++)rnd64();
  double tlim=atof(argv[3]); ZONE=atoi(argv[5]); WANT=atoi(argv[6]); int maxp=argc>7?atoi(argv[7]):10;
  if(WANT&1) allowDropDef=1;
  init_tables(); init_search(22);
  static char seeds[5000][128]; int ns=0; FILE*f=fopen(argv[4],"r"); char ln[256];
  while(f&&ns<5000&&fgets(ln,sizeof ln,f)){ln[strcspn(ln,"\n")]=0; if(*ln) strcpy(seeds[ns++],ln);} if(f)fclose(f);
  if(!ns){fprintf(stderr,"no seeds\n");return 1;}
  time_t t0=time(NULL); long evals=0,found=0;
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
      if(L==K && w==1){ Line Ln; if(fullVerify(&c,K,&Ln)){ int fl=lineFlags(&c,&Ln);
          if(WANT && !(fl&WANT)) { stall+=50; continue; }
          char sf[160]; toSfen(&c,sf); printf("%d|%s|",K,sf);
          for(int i=0;i<Ln.n;i++) printf("%d,%d,%d,%d;",Ln.mv[i].drop?0:Ln.mv[i].from,Ln.mv[i].to,Ln.mv[i].drop,Ln.mv[i].promote);
          printf("|%d|%d\n",Ln.ties,npieces(&c)+nhand(&c)); fflush(stdout); found++; break; } }
    }
  }
  fprintf(stderr,"K=%d zone=%d want=%d evals=%ld found=%ld\n",K,ZONE,WANT,evals,found);
}
