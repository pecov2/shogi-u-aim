// Fast tsume-shogi engine mirroring shogi.js semantics (same board encoding and rules)
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <time.h>

typedef struct { int8_t b[81]; int8_t h[2][8]; } Pos;
typedef struct { int8_t from, to, drop, promote; } Move;

static const int PROMO[16]={0,9,10,11,12,0,14,15,0,0,0,0,0,0,0,0};
static const int UNPROMO[16]={0,1,2,3,4,5,6,7,8,1,2,3,4,0,6,7};
static const int TOTALS[8]={0,18,4,4,4,4,2,2};
static int nst[16], st[16][8][2], nsl[16], sl[16][4][2];
static const char *LETTER="?PLNSGBRK";

static void addst(int t,int a,int b){st[t][nst[t]][0]=a;st[t][nst[t]][1]=b;nst[t]++;}
static void addsl(int t,int a,int b){sl[t][nsl[t]][0]=a;sl[t][nsl[t]][1]=b;nsl[t]++;}
static void init_tables(void){
  int GOLD[6][2]={{-1,-1},{-1,0},{-1,1},{0,-1},{0,1},{1,0}};
  int DIAG[4][2]={{-1,-1},{-1,1},{1,-1},{1,1}};
  int ORTH[4][2]={{-1,0},{1,0},{0,-1},{0,1}};
  int i,t;
  addst(1,-1,0);
  addst(3,-2,-1); addst(3,-2,1);
  addst(4,-1,-1); addst(4,-1,0); addst(4,-1,1); addst(4,1,-1); addst(4,1,1);
  int gl[]={5,9,10,11,12};
  for(t=0;t<5;t++) for(i=0;i<6;i++) addst(gl[t],GOLD[i][0],GOLD[i][1]);
  for(i=0;i<4;i++) addst(8,DIAG[i][0],DIAG[i][1]);
  for(i=0;i<4;i++) addst(8,ORTH[i][0],ORTH[i][1]);
  for(i=0;i<4;i++) addst(14,ORTH[i][0],ORTH[i][1]);
  for(i=0;i<4;i++) addst(15,DIAG[i][0],DIAG[i][1]);
  addsl(2,-1,0);
  for(i=0;i<4;i++){addsl(6,DIAG[i][0],DIAG[i][1]); addsl(14,DIAG[i][0],DIAG[i][1]);}
  for(i=0;i<4;i++){addsl(7,ORTH[i][0],ORTH[i][1]); addsl(15,ORTH[i][0],ORTH[i][1]);}
}

static inline int far_(int side,int row){return side==1?row:8-row;}

static int targets(const int8_t*b,int s,int pc,int*out){
  int side=pc>0?1:-1,t=pc>0?pc:-pc,r=s/9,c=s%9,n=0,i;
  for(i=0;i<nst[t];i++){int nr=r+st[t][i][0]*side,nc=c+st[t][i][1];
    if(nr<0||nr>8||nc<0||nc>8)continue; int ns=nr*9+nc; if(b[ns]*side>0)continue; out[n++]=ns;}
  for(i=0;i<nsl[t];i++){int nr=r+sl[t][i][0]*side,nc=c+sl[t][i][1];
    while(nr>=0&&nr<=8&&nc>=0&&nc<=8){int ns=nr*9+nc,q=b[ns]; if(q*side>0)break; out[n++]=ns; if(q)break; nr+=sl[t][i][0]*side; nc+=sl[t][i][1];}}
  return n;
}
static int attacks(const int8_t*b,int s,int pc,int sq){
  int side=pc>0?1:-1,t=pc>0?pc:-pc,r=s/9,c=s%9;
  int dr=(sq/9-r)*side, dc=sq%9-c,i;
  for(i=0;i<nst[t];i++) if(st[t][i][0]==dr&&st[t][i][1]==dc) return 1;
  for(i=0;i<nsl[t];i++){int u0=sl[t][i][0],u1=sl[t][i][1],m;
    if(u0==0&&dr!=0)continue; if(u1==0&&dc!=0)continue;
    m=u0?dr/u0:dc/u1; if(m<1)continue; if(u0&&dr!=m*u0)continue; if(u1&&dc!=m*u1)continue;
    int ok=1,j; for(j=1;j<m;j++){ if(b[(r+j*u0*side)*9+c+j*u1]){ok=0;break;} }
    if(ok) return 1;}
  return 0;
}
static int kingSq(const int8_t*b){for(int s=0;s<81;s++) if(b[s]==-8) return s; return -1;}
static int attackedByAtt(const int8_t*b,int sq){
  static const int D[8][2]={{-1,-1},{-1,0},{-1,1},{0,-1},{0,1},{1,-1},{1,0},{1,1}};
  int r=sq/9,c=sq%9;
  for(int i=0;i<8;i++){int nr=r+D[i][0],nc=c+D[i][1];
    while(nr>=0&&nr<=8&&nc>=0&&nc<=8){int s=nr*9+nc,pc=b[s]; if(pc){ if(pc>0&&attacks(b,s,pc,sq)) return 1; break;} nr+=D[i][0]; nc+=D[i][1];}}
  if(r+2<=8){ if(c-1>=0&&b[(r+2)*9+c-1]==3) return 1; if(c+1<=8&&b[(r+2)*9+c+1]==3) return 1; }
  return 0;}

// dropList: NULL = all squares; else list of nd squares
static int pseudoMoves(const Pos*p,int side,const int*dropList,int nd,Move*out){
  const int8_t*b=p->b; const int8_t*hand=p->h[side==1?0:1]; int n=0,s,i,d,tg[81];
  for(s=0;s<81;s++){int pc=b[s]; if(pc*side<=0)continue; int t=pc>0?pc:-pc;
    int k=targets(b,s,pc,tg),fr=far_(side,s/9);
    for(i=0;i<k;i++){int to=tg[i],tr=far_(side,to/9);
      int canP=PROMO[t]&&(fr<=2||tr<=2);
      int must=((t==1||t==2)&&tr==0)||(t==3&&tr<=1);
      if(canP){out[n].from=s;out[n].to=to;out[n].drop=0;out[n].promote=1;n++;}
      if(!must){out[n].from=s;out[n].to=to;out[n].drop=0;out[n].promote=0;n++;}}}
  for(d=1;d<=7;d++){ if(!hand[d])continue; int cnt=dropList?nd:81;
    for(i=0;i<cnt;i++){int s2=dropList?dropList[i]:i; if(b[s2])continue; int r=far_(side,s2/9);
      if((d==1||d==2)&&r==0)continue; if(d==3&&r<=1)continue;
      if(d==1){int c=s2%9,dup=0; for(int rr=0;rr<9;rr++) if(b[rr*9+c]==side){dup=1;break;} if(dup)continue;}
      out[n].from=-1;out[n].to=s2;out[n].drop=d;out[n].promote=0;n++;}}
  return n;
}
static void applyMove(const Pos*p,int side,const Move*m,Pos*o){
  *o=*p; int8_t*h=o->h[side==1?0:1];
  if(m->drop){h[m->drop]--; o->b[m->to]=side*m->drop;}
  else{int pc=o->b[m->from],cap=o->b[m->to];
    if(cap){int ct=cap>0?cap:-cap; if(ct>8)ct=UNPROMO[ct]; if(ct!=8)h[ct]++;}
    o->b[m->from]=0; if(m->promote){int t=pc>0?pc:-pc; pc=side*PROMO[t];} o->b[m->to]=pc;}
}
static int legalDefender(const Pos*p,Move*out);
static int legalAttacker(const Pos*p,Move*out){
  int ksq=kingSq(p->b),n=0,i; if(ksq<0)return 0;
  Move ms[1200]; int k=pseudoMoves(p,1,NULL,0,ms);
  for(i=0;i<k;i++){Move*m=&ms[i];
    if(m->drop){ if(!attacks(p->b,m->to,m->drop,ksq))continue;
      if(m->drop==1){Pos np; Move dm[600]; applyMove(p,1,m,&np); if(legalDefender(&np,dm)==0)continue;}
    } else {
      int8_t b2[81]; memcpy(b2,p->b,81); int pc=b2[m->from]; b2[m->from]=0;
      if(m->promote)pc=PROMO[pc]; b2[m->to]=pc;
      if(!attacks(b2,m->to,pc,ksq)){
        int fr=m->from/9,fc=m->from%9,dr=fr-ksq/9,dc=fc-ksq%9;
        if(!(dr==0||dc==0||dr==dc||dr==-dc)) continue;
        if(!attackedByAtt(b2,ksq))continue; } }
    out[n++]=*m;}
  return n;
}
static int legalDefender(const Pos*p,Move*out){
  const int8_t*b=p->b; int ksq=kingSq(b),n=0; if(ksq<0)return 0;
  int kr=ksq/9,kc=ksq%9,nCheck=0,between[16],nb=0,s,chk=-1;
  for(s=0;s<81;s++){int pc=b[s]; if(pc<=0)continue; if(attacks(b,s,pc,ksq)){nCheck++; chk=s;
    int sr=s/9,sc=s%9,dr=kr-sr,dc=kc-sc,adr=dr<0?-dr:dr,adc=dc<0?-dc:dc,ad=adr>adc?adr:adc;
    if(ad>=2&&(dr==0||dc==0||adr==adc)){int ur=dr>0?1:dr<0?-1:0,uc=dc>0?1:dc<0?-1:0;
      for(int i=1;i<ad;i++) between[nb++]=(sr+ur*i)*9+sc+uc*i;}}}
  Move ms[1200]; int k;
  if(nCheck==0) k=pseudoMoves(p,-1,NULL,0,ms);
  else if(nCheck>=2) k=pseudoMoves(p,-1,between,0,ms);
  else k=pseudoMoves(p,-1,between,nb,ms);
  int8_t okto[81]; if(nCheck){ memset(okto,0,81); for(int i=0;i<nb;i++) okto[between[i]]=1; if(nCheck==1) okto[chk]=1; }
  for(int j=0;j<k;j++){Move*m=&ms[j]; if(nCheck && m->from!=ksq && !okto[m->to]) continue;
    if(nCheck==1 && m->from!=ksq){ if(m->drop){ out[n++]=*m; continue; }
      int dr=m->from/9-kr,dc=m->from%9-kc; if(!(dr==0||dc==0||dr==dc||dr==-dc)){ out[n++]=*m; continue; } }
    int8_t b2[81]; memcpy(b2,b,81);
    if(m->drop) b2[m->to]=-m->drop; else {int pc=b2[m->from]; b2[m->from]=0; if(m->promote)pc=-PROMO[-pc]; b2[m->to]=pc;}
    int k2=m->from==ksq?m->to:ksq;
    if(!attackedByAtt(b2,k2)) out[n++]=*m;}
  return n;
}

/* ---- search ---- */
static uint64_t zb[81][32], zh[8][20];
typedef struct { uint64_t key; int8_t win, lose; } TTE;
static TTE*tt; static uint64_t ttmask;
static long long nodes, budget; static int aborted;
static uint64_t rng_s=88172645463325252ULL;
static uint64_t rnd64(void){rng_s^=rng_s<<13;rng_s^=rng_s>>7;rng_s^=rng_s<<17;return rng_s;}
static void init_search(int bits){
  uint64_t save=rng_s; rng_s=0x9E3779B97F4A7C15ULL;
  for(int i=0;i<81;i++)for(int j=0;j<32;j++)zb[i][j]=rnd64();
  for(int i=0;i<8;i++)for(int j=0;j<20;j++)zh[i][j]=rnd64();
  rng_s=save; ttmask=(1ULL<<bits)-1; tt=calloc(1ULL<<bits,sizeof(TTE));
}
static uint64_t phash(const Pos*p){uint64_t h=0; for(int s=0;s<81;s++) if(p->b[s]) h^=zb[s][p->b[s]+16];
  for(int t=1;t<=7;t++) h^=zh[t][p->h[0][t]]; return h;}

static int andMate(const Pos*np,int kAfter);
static int orMate(const Pos*p,int k){
  if(k<=0||aborted) return 0;
  if(++nodes>budget){aborted=1;return 0;}
  uint64_t key=phash(p); TTE*e=&tt[key&ttmask];
  if(e->key==key){ if(k>=e->win) return 1; if(k<=e->lose) return 0; }
  Move ms[600]; int n=legalAttacker(p,ms),i,res=0;
  Pos ch[n>0?n:1]; int nd[n>0?n:1], ord[n>0?n:1];
  Move dm[600];
  for(i=0;i<n;i++){applyMove(p,1,&ms[i],&ch[i]); nd[i]=legalDefender(&ch[i],dm); ord[i]=i; if(nd[i]==0){res=1;break;}}
  if(!res && k>1){
    // insertion sort by nd
    for(i=1;i<n;i++){int x=ord[i],j=i; while(j>0&&nd[ord[j-1]]>nd[x]){ord[j]=ord[j-1];j--;} ord[j]=x;}
    for(i=0;i<n;i++){ if(andMate(&ch[ord[i]],k-1)){res=1;break;} if(aborted) return 0; }
  }
  if(aborted) return 0;
  if(e->key!=key){e->key=key;e->win=99;e->lose=0;}
  if(res){ if(k<e->win)e->win=k; } else { if(k>e->lose)e->lose=k; }
  return res;
}
static int andMate(const Pos*np,int kAfter){
  Move dm[600]; int n=legalDefender(np,dm);
  if(n==0) return 1; if(kAfter<=0) return 0;
  // order: non-drops first
  for(int pass=0;pass<2;pass++) for(int i=0;i<n;i++){ if((dm[i].drop!=0)!=pass)continue;
    Pos c; applyMove(np,-1,&dm[i],&c); if(!orMate(&c,kAfter)) return 0; }
  return 1;
}
static int mateLength(const Pos*p,int maxK){ for(int k=1;k<=maxK;k++){ if(orMate(p,k)) return k; if(aborted) return -1;} return 0; }

/* ---- I/O ---- */
static int LET(char ch){switch(ch){case 'P':return 1;case 'L':return 2;case 'N':return 3;case 'S':return 4;case 'G':return 5;case 'B':return 6;case 'R':return 7;case 'K':return 8;}return 0;}
static void computeRemaining(Pos*p){int cnt[8]={0},i,t; for(i=0;i<81;i++){t=p->b[i]<0?-p->b[i]:p->b[i]; if(!t)continue; if(t>8)t=UNPROMO[t]; if(t<=7)cnt[t]++;}
  for(t=1;t<=7;t++){cnt[t]+=p->h[0][t]; int r=TOTALS[t]-cnt[t]; p->h[1][t]=r>0?r:0;}}
static int fromSfen(const char*str,Pos*p){memset(p,0,sizeof *p); char bs[200],hs[64]="-"; if(sscanf(str,"%199s %63s",bs,hs)<1)return 0;
  int r=0,c=0,promo=0; for(const char*q=bs;*q;q++){char ch=*q; if(ch=='/'){r++;c=0;continue;} if(ch>='1'&&ch<='9'){c+=ch-'0';continue;} if(ch=='+'){promo=1;continue;}
    int up=ch>='A'&&ch<='Z',t=LET(up?ch:ch-32); if(promo){t=PROMO[t];promo=0;} if(r>8||c>8)return 0; p->b[r*9+c]=(up?1:-1)*t; c++;}
  if(strcmp(hs,"-")){int num=0; for(const char*q=hs;*q;q++){if(*q>='0'&&*q<='9'){num=num*10+*q-'0';continue;} p->h[0][LET(*q)]+=num?num:1; num=0;}}
  computeRemaining(p); return 1;}
static void toSfen(const Pos*p,char*out){char*o=out; for(int r=0;r<9;r++){int e=0; for(int c=0;c<9;c++){int pc=p->b[r*9+c]; if(!pc){e++;continue;} if(e){*o++='0'+e;e=0;}
    int t=pc>0?pc:-pc,pro=t>8; if(pro){t=UNPROMO[t];*o++='+';} char l=LETTER[t]; *o++=pc>0?l:l+32;} if(e)*o++='0'+e; if(r<8)*o++='/';}
  *o++=' '; int any=0; for(int t=7;t>=1;t--){int n=p->h[0][t]; if(n){any=1; if(n>1)o+=sprintf(o,"%d",n); *o++=LETTER[t];}} if(!any)*o++='-'; *o=0;}
