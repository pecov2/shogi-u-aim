#include "eng.c"
#include <unistd.h>

static int legalPos(const Pos*p){
  int cnt[8]={0},kings=0,s;
  int pawnA[9]={0},pawnD[9]={0};
  for(s=0;s<81;s++){int pc=p->b[s]; if(!pc)continue; int t=pc>0?pc:-pc,r=s/9,c=s%9;
    if(pc==-8){kings++;continue;} if(pc==8) return 0;
    int bt=t>8?UNPROMO[t]:t; cnt[bt]++;
    if(pc>0){ if((t==1||t==2)&&r==0) return 0; if(t==3&&r<=1) return 0; if(t==1){ if(pawnA[c]) return 0; pawnA[c]=1;} }
    else { if((t==1||t==2)&&r==8) return 0; if(t==3&&r>=7) return 0; if(t==1){ if(pawnD[c]) return 0; pawnD[c]=1;} }}
  if(kings!=1) return 0;
  for(int t=1;t<=7;t++){ if(cnt[t]+p->h[0][t]>TOTALS[t]) return 0; }
  if(attackedByAtt(p->b,kingSq(p->b))) return 0;
  return 1;
}
static int sameMove(const Move*a,const Move*b){return a->to==b->to&&a->drop==b->drop&&(a->drop||a->from==b->from)&&a->promote==b->promote;}

/* allowDropDef: 1 にすると玉方の最善が合駒(駒打ち)の手順も認める(tools/variety/gen2.c が使う) */
static int allowDropDef=0;
typedef struct { Move mv[32]; int n; int ties; } Line;
/* main line with JS-identical tie-breaking; checks unique attacker move at every attacker node,
   defender best is not a drop, defender longest == kk-1, final attacker hand empty */
static int verifyCore(const Pos*root,int K,Line*L){
  Pos cur=*root; int kk=K; L->n=0; L->ties=0;
  aborted=0; nodes=0;
  int ml=mateLength(root,K); if(ml!=K) return 0;
  while(1){
    Move ms[600]; int n=legalAttacker(&cur,ms),wins=0,wi=-1; Pos np;
    for(int i=0;i<n;i++){Pos c; applyMove(&cur,1,&ms[i],&c); if(andMate(&c,kk-1)){wins++; if(wi<0){wi=i;np=c;}} if(aborted) return 0;}
    if(wins!=1) return 0;
    L->mv[L->n++]=ms[wi];
    Move dm[600]; int nd=legalDefender(&np,dm);
    if(nd==0){ if(kk!=1) return 0; for(int t=1;t<=7;t++) if(np.h[0][t]) return 0; return 1; }
    int best=-1,bscore=-1,blen=0,maxlen=0,nmax=0;
    int lens[600];
    for(int i=0;i<nd;i++){Pos c; applyMove(&np,-1,&dm[i],&c); int len=mateLength(&c,kk-1); if(len<0) return 0; if(len==0) len=99;
      lens[i]=len; int sc=len*10+(dm[i].drop?0:1); if(sc>bscore){bscore=sc;best=i;blen=len;} if(len>maxlen)maxlen=len;}
    for(int i=0;i<nd;i++) if(lens[i]==maxlen) nmax++;
    if(blen!=kk-1) return 0; if(dm[best].drop && !allowDropDef) return 0;
    L->ties+=nmax-1;
    L->mv[L->n++]=dm[best];
    applyMove(&np,-1,&dm[best],&cur); kk--;
  }
}
static int sameLine(const Line*a,const Line*b){ if(a->n!=b->n) return 0; for(int i=0;i<a->n;i++) if(!sameMove(&a->mv[i],&b->mv[i])) return 0; return 1; }

static int fullVerify(const Pos*root,int K,Line*L){
  budget=4000000;
  if(!verifyCore(root,K,L)) return 0;
  // attacker board pieces necessary
  for(int s=0;s<81;s++){ if(root->b[s]<=0) continue; Pos q=*root; q.b[s]=0; computeRemaining(&q);
    aborted=0; nodes=0; budget=4000000; int m=mateLength(&q,K); if(m!=0) return 0; }
  for(int t=1;t<=7;t++){ if(!root->h[0][t]) continue; Pos q=*root; q.h[0][t]--; computeRemaining(&q);
    aborted=0; nodes=0; budget=4000000; int m=mateLength(&q,K); if(m!=0) return 0; }
  // defender pieces must matter
  for(int s=0;s<81;s++){ if(root->b[s]>=0||root->b[s]==-8) continue; Pos q=*root; q.b[s]=0; computeRemaining(&q);
    if(!legalPos(&q)) continue; Line L2; budget=4000000; if(verifyCore(&q,K,&L2) && sameLine(L,&L2)) return 0; if(aborted) return 0; }
  return 1;
}

/* ---- generator ---- */
static int rnd(int n){return (int)(rnd64()%(uint64_t)n);}
static int nearSq(const Pos*p){int k=kingSq(p->b),kr=k/9,kc=k%9;
  if(rnd(10)<8){ int r=kr+rnd(7)-3, c=kc+rnd(7)-3; if(r<0)r=-r; if(r>8)r=8; if(c<0)c=0; if(c>8)c=8; return r*9+c; }
  return rnd(81);}
static const int ATYPES[]={1,2,3,4,5,6,7,4,5,6,7,9,12,14,15,3,2};
static const int DTYPES[]={1,1,2,3,4,4,5,5,6,7,9,14,15,1,4,5};
static int npieces(const Pos*p){int n=0; for(int s=0;s<81;s++) if(p->b[s]&&p->b[s]!=-8) n++; return n;}
static int nhand(const Pos*p){int n=0; for(int t=1;t<=7;t++) n+=p->h[0][t]; return n;}
static int natt(const Pos*p){int n=0; for(int s=0;s<81;s++) if(p->b[s]>0) n++; return n;}
static void mutate(Pos*p){
  int op=rnd(11),s,k;
  switch(op){
  case 0: case 1: s=nearSq(p); if(!p->b[s]) p->b[s]=ATYPES[rnd(sizeof ATYPES/sizeof(int))]; break;
  case 2: case 3: s=nearSq(p); if(!p->b[s]) p->b[s]=-DTYPES[rnd(sizeof DTYPES/sizeof(int))]; break;
  case 4: case 5: { int c=0,list[81]; for(s=0;s<81;s++) if(p->b[s]&&p->b[s]!=-8) list[c++]=s; if(c) p->b[list[rnd(c)]]=0; } break;
  case 6: case 7: { int c=0,list[81]; for(s=0;s<81;s++) if(p->b[s]) list[c++]=s; if(c){ int a=list[rnd(c)]; int d=nearSq(p); if(!p->b[d]){p->b[d]=p->b[a];p->b[a]=0;} } } break;
  case 8: p->h[0][1+rnd(7)]++; break;
  case 9: { int c=0,list[8]; for(k=1;k<=7;k++) if(p->h[0][k]) list[c++]=k; if(c) p->h[0][list[rnd(c)]]--; } break;
  case 10: { int c=0,list[81]; for(s=0;s<81;s++) if(p->b[s]&&p->b[s]!=-8) list[c++]=s; if(c){ s=list[rnd(c)]; int pc=p->b[s];
      p->b[s]= pc>0? ATYPES[rnd(sizeof ATYPES/sizeof(int))] : -DTYPES[rnd(sizeof DTYPES/sizeof(int))]; } } break;
  }
  computeRemaining(p);
}
static int countFirstWins(const Pos*p,int K){Move ms[600]; int n=legalAttacker(p,ms),w=0; for(int i=0;i<n;i++){Pos c; applyMove(p,1,&ms[i],&c); if(andMate(&c,K-1)) w++; if(aborted) return 99;} return w;}

int main(int argc,char**argv){
  if(argc<5){fprintf(stderr,"gen K seed seconds seedfile [maxpieces]\n");return 1;}
  int K=atoi(argv[1]); rng_s^=(uint64_t)atoll(argv[2])*0x2545F4914F6CDD1DULL; for(int i=0;i<10;i++)rnd64();
  double tlim=atof(argv[3]); int maxp=argc>5?atoi(argv[5]):10;
  init_tables(); init_search(22);
  static char seeds[2000][128]; int ns=0; FILE*f=fopen(argv[4],"r"); char ln[256];
  while(f&&ns<2000&&fgets(ln,sizeof ln,f)){ln[strcspn(ln,"\n")]=0; if(*ln) strcpy(seeds[ns++],ln);} if(f)fclose(f);
  time_t t0=time(NULL); long evals=0,found=0;
  long long evalBudget = K<=5?60000: K==6?150000:300000;
  while(difftime(time(NULL),t0)<tlim){
    Pos cur; if(!fromSfen(seeds[rnd(ns)],&cur)) continue;
    int curScore=-1, stall=0;
    while(stall<1500 && difftime(time(NULL),t0)<tlim){
      Pos c=cur; int nm=1+rnd(2); for(int i=0;i<nm;i++) mutate(&c);
      if(!legalPos(&c)||npieces(&c)>maxp||nhand(&c)>4||natt(&c)+nhand(&c)<2) { stall++; continue; }
      aborted=0; nodes=0; budget=evalBudget; int L=mateLength(&c,K); evals++;
      if(L<=0){stall++; continue;}
      int sc=L*4, w=0;
      if(L==K){ aborted=0; nodes=0; budget=evalBudget; w=countFirstWins(&c,K); sc+= w==1?3: w==2?1:0; }
      if(sc>=curScore){ if(sc>curScore) stall=0; else stall++; cur=c; curScore=sc; } else { stall++; continue; }
      if(L==K && w==1){ Line Ln; if(fullVerify(&c,K,&Ln)){ char sf[160]; toSfen(&c,sf); printf("%d|%s|",K,sf);
          for(int i=0;i<Ln.n;i++) printf("%d,%d,%d,%d;",Ln.mv[i].drop?0:Ln.mv[i].from,Ln.mv[i].to,Ln.mv[i].drop,Ln.mv[i].promote);
          printf("|%d|%d\n",Ln.ties,npieces(&c)+nhand(&c)); fflush(stdout); found++; break; } }
    }
  }
  fprintf(stderr,"K=%d evals=%ld found=%ld\n",K,evals,found);
}
