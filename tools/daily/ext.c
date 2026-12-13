#define main gen_main_unused
#include "gen.c"
#undef main
static int samePos(const Pos*a,const Pos*b){ if(memcmp(a->b,b->b,81)) return 0; for(int t=1;t<=7;t++) if(a->h[0][t]!=b->h[0][t]) return 0; return 1; }
static int findMove(const Move*ms,int n,const Move*m){ for(int i=0;i<n;i++) if(sameMove(&ms[i],m)) return 1; return 0; }
static long cands=0, found=0; static int K; static int maxPer;
static int perFound; static time_t deadline;
static void emit(const Pos*q,const Line*L,const char*base){ char sf[160]; toSfen(q,sf); printf("%d|%s|",K,sf);
  for(int i=0;i<L->n;i++) printf("%d,%d,%d,%d;",L->mv[i].drop?0:L->mv[i].from,L->mv[i].to,L->mv[i].drop,L->mv[i].promote);
  printf("|%d|%d|%s\n",L->ties,npieces(q)+nhand(q),base); fflush(stdout); }
/* R = position before defender reply m2 (attacker just moved, piece at w). Undo attacker move into Q and test. */
static void tryQ(const Pos*Q,const Move*m1,const Move*m2,const Pos*P,const char*base){
  if(perFound>=maxPer||time(NULL)>deadline) return;
  Pos q=*Q; computeRemaining(&q); if(!legalPos(&q)) return;
  for(int t=1;t<=7;t++){ int c=0; for(int s=0;s<81;s++){int pc=q.b[s]; int x=pc<0?-pc:pc; if(x>8)x=UNPROMO[x]; if(x==t)c++;} if(c+q.h[0][t]>TOTALS[t]) return; }
  if(npieces(&q)>12||nhand(&q)>5) return;
  Move ms[600]; int n=legalAttacker(&q,ms); if(!findMove(ms,n,m1)) return;
  Pos s; applyMove(&q,1,m1,&s); Move dm[600]; int nd=legalDefender(&s,dm); if(!findMove(dm,nd,m2)) return;
  Pos p2; applyMove(&s,-1,m2,&p2); if(!samePos(&p2,P)) return;
  cands++;
  aborted=0; nodes=0; budget=600000; int L=mateLength(&q,K); if(L!=K) return;
  Line Ln; if(!fullVerify(&q,K,&Ln)) return;
  found++; perFound++; emit(&q,&Ln,base);
}
static void undoAttacker(const Pos*R,int w,const Move*m2,const Pos*P,const char*base){
  int pc=R->b[w]; if(pc<=0) return; int tw=pc;
  // drop
  if(tw<=7){ Pos q=*R; q.b[w]=0; q.h[0][tw]++; Move m1={-1,(int8_t)w,(int8_t)tw,0}; tryQ(&q,&m1,m2,P,base); }
  // board move from v (non-capture), possibly promoting
  for(int v=0;v<81;v++){ if(R->b[v]||v==w) continue;
    for(int pr=0;pr<2;pr++){ int tv=tw; if(pr){ if(tw<9||tw==13) continue; tv=UNPROMO[tw]; }
      Pos q=*R; q.b[w]=0; q.b[v]=tv; Move m1={(int8_t)v,(int8_t)w,0,(int8_t)pr}; tryQ(&q,&m1,m2,P,base);
      // capturing variant: a defender piece stood on w
      static const int CT[]={1,2,3,4,5,6,7,9,14,15};
      for(int ci=0;ci<10;ci++){ int ct=CT[ci], bt=ct>8?UNPROMO[ct]:ct; if(R->h[0][bt]<=0) continue;
        Pos q2=q; q2.b[w]=-ct; q2.h[0][bt]--; tryQ(&q2,&m1,m2,P,base); }
    }}
}
static void extend(const Pos*P,const char*base){
  int ksq=kingSq(P->b); perFound=0;
  // (a) king moved u->t (t=ksq), non-capture
  for(int dr=-1;dr<=1;dr++)for(int dc=-1;dc<=1;dc++){ if(!dr&&!dc)continue; int ur=ksq/9+dr,uc=ksq%9+dc; if(ur<0||ur>8||uc<0||uc>8)continue; int u=ur*9+uc; if(P->b[u])continue;
    Pos R=*P; R.b[u]=-8; R.b[ksq]=0; Move m2={(int8_t)u,(int8_t)ksq,0,0};
    for(int w=0;w<81;w++) if(R.b[w]>0) undoAttacker(&R,w,&m2,P,base); }
  // (b) defender piece D at t captured attacker piece A there, coming from u
  static const int AT[]={1,2,3,4,5,6,7,9,10,11,12,14,15};
  for(int t=0;t<81;t++){ int D=P->b[t]; if(D>=0) continue; int dt=-D;
    for(int u=0;u<81;u++){ if(P->b[u]) continue;
      for(int pr=0;pr<2;pr++){ int du=dt; if(pr){ if(dt<9||dt==13) continue; du=UNPROMO[dt]; }
        Pos R=*P; R.b[t]=0; R.b[u]=-du;
        int tg[81],k=targets(R.b,u,-du,tg),ok=0; for(int i=0;i<k;i++) if(tg[i]==t) ok=1; if(!ok) continue;
        Move m2={(int8_t)u,(int8_t)t,0,(int8_t)pr};
        for(int ai=0;ai<13;ai++){ Pos R2=R; R2.b[t]=AT[ai]; undoAttacker(&R2,t,&m2,P,base); }
      }}}
}
int main(int argc,char**argv){
  K=atoi(argv[1]); maxPer=argc>3?atoi(argv[3]):3; init_tables(); init_search(22);
  FILE*f=fopen(argv[2],"r"); char ln[512];
  while(fgets(ln,sizeof ln,f)){ ln[strcspn(ln,"\n")]=0; if(!*ln) continue; Pos P; if(!fromSfen(ln,&P)) continue;
    time_t t0=time(NULL); deadline=t0+(argc>4?atoi(argv[4]):150); long f0=found; extend(&P,ln); fprintf(stderr,"%s -> %ld (%lds) cands=%ld\n",ln,found-f0,(long)(time(NULL)-t0),cands); }
}
