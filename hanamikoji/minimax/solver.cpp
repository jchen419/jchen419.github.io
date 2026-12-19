// Hanamikoji fixed-deal, round-local minimax, C++17 / freestanding WASM.
// No allocations in search. All values in {-1,0,+1}, from seat 0's perspective.
// Bounds are exact Boolean minimax queries, not heuristic evaluations.
using U=unsigned; using Q=unsigned long long;
static_assert(sizeof(U)==4 && sizeof(Q)==8,"integer widths");
constexpr int V[7]={2,2,2,3,3,4,5};
constexpr U B[7]={1,8,64,512,4096,32768,262144};
constexpr U D0=0x5555555u, MAXMOVES=168, MAXLINE=12, ROW=3+6*MAXLINE;
constexpr U TTN=1u<<18, MCN=1u<<13, POOLN=1u<<18;
struct Move {U spent,g[3]; int delta,gd[3]; unsigned char a,n;};
struct State {U h[2],d; unsigned char m[2],p,n; U g[3];};
struct TT {Q key; U d; unsigned epoch; unsigned char flags;};
struct MC {U key,offset; unsigned short size; unsigned epoch;};
static TT tt[TTN]; static MC mc[MCN]; static Move pool[POOLN];
static U epoch=0,usedpool=0,nodes=0,hits=0,limit=0; static bool aborted=false;
static int owners[7]; static U draws[2][4];
static int input[25], output[MAXMOVES*ROW], stats[4];
static inline U mix(U x){x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;return x^(x>>16);}
static inline int pc(U n){return __builtin_popcount(n);}
static inline int count(U h,int i){return (h>>(3*i))&7;}
static inline int cardcount(U h){int n=0;for(int i=0;i<7;i++)n+=count(h,i);return n;}
static inline int delta(U h){int d=0;for(int i=0;i<7;i++)d+=count(h,i)<<(4*i);return d;}
static inline int terminal(U d){int pts[2]={},f[2]={};for(int i=0;i<7;i++){int x=(d>>(4*i))&15,o=x>5?0:x<5?1:owners[i];if(o>=0){pts[o]+=V[i];++f[o];}}
 if(pts[0]>=11)return 1;
 if(pts[1]>=11)return -1;
 if(f[0]>=4)return 1;
 if(f[1]>=4)return -1;
 return 0;}
static inline Move make(int a,U s,U x=0,U y=0,U z=0,int n=0){Move m{};m.a=a;m.spent=s;m.delta=delta(s);m.n=n;m.g[0]=x;m.g[1]=y;m.g[2]=z;for(int i=0;i<n;i++)m.gd[i]=delta(m.g[i]);return m;}
// Enumerate combinations of suit counts, plus the three canonical pairings.
static void combinations(const U* h,int nh,int a,int start,int depth,U* c,Move* out,int& n){
 if(depth==a){U s=0;for(int i=0;i<a;i++)s+=c[i];if(a<3){out[n++]=make(a,s);return;}
  if(a==3){U g[3];int k=0;for(int i=0;i<3;i++)if(i==0||c[i]!=c[i-1])g[k++]=c[i];out[n++]=make(3,s,g[0],k>1?g[1]:0,k>2?g[2]:0,k);return;}
  U seen[3];int k=0;for(int j=1;j<4;j++){U x=c[0]+c[j],y=s-x;if(x>y){U t=x;x=y;y=t;}bool duplicate=false;for(int i=0;i<k;i++)if(seen[i]==x)duplicate=true;if(!duplicate){seen[k++]=x;out[n++]=make(4,s,x,y,0,x==y?1:2);}}return;}
 for(int i=start;i<=nh-(a-depth);i++){if(i>start&&h[i]==h[i-1])continue;c[depth]=h[i];combinations(h,nh,a,i+1,depth+1,c,out,n);}
}
static int generate(U h,U mask,Move* out){U cards[7],c[4];int nh=0,n=0;for(int i=0;i<7;i++)for(int j=0;j<count(h,i);j++)cards[nh++]=B[i];for(int a=1;a<=4;a++)if(mask&(1u<<(a-1)))combinations(cards,nh,a,0,0,c,out,n);return n;}
struct List {const Move* p;int n;};
static List moves(U h,U m,Move* scratch){U k=h*16+m,i=mix(k)&(MCN-1);for(U j=0;j<MCN;j++,i=(i+1)&(MCN-1)){MC& e=mc[i];if(e.epoch!=epoch){int n=generate(h,m,scratch);if(usedpool+U(n)>POOLN)return {scratch,n};e={k,usedpool,(unsigned short)n,epoch};for(int j=0;j<n;j++)pool[usedpool+j]=scratch[j];usedpool+=n;return {pool+e.offset,n};}if(e.key==k)return {pool+e.offset,e.size};}return {scratch,generate(h,m,scratch)};}
static inline bool tick(){if(nodes==limit){aborted=true;return false;}++nodes;return true;}
static bool solve(U h0,U h1,U d,U m0,U m1,U p,int t);
static inline bool finish(U h0,U h1,U d,U m0,U m1,U p,int t){if(!(m0|m1))return terminal(d)>=t;return p?solve(h0+draws[0][4-pc(m0)],h1,d,m0,m1,0,t):solve(h0,h1+draws[1][4-pc(m1)],d,m0,m1,1,t);}
static inline bool branch(U h0,U h1,U d,U m0,U m1,U p,const Move& m,int t){if(!tick())return false;int sign=p?-1:1;if(p){h1-=m.spent;m1^=1u<<(m.a-1);}else{h0-=m.spent;m0^=1u<<(m.a-1);}if(m.a<=2)return finish(h0,h1,d+(m.a==1?sign*m.delta:0),m0,m1,p,t);
 bool desired=p!=0;for(int i=0;i<m.n;i++){if(!tick())return false;bool r=finish(h0,h1,d+sign*(m.delta-2*m.gd[i]),m0,m1,p,t);if(aborted)return false;if(r==desired)return desired;}return !desired;}
static bool solve(U h0,U h1,U d,U m0,U m1,U p,int t){Q key=Q(h0)|(Q(h1)<<21)|(Q(m0)<<42)|(Q(m1)<<46)|(Q(p)<<50);U i=mix(U(key)^mix(U(key>>32))^mix(d))&(TTN-1);TT& e=tt[i];int shift=2*t;if(e.epoch==epoch&&e.key==key&&e.d==d){U f=(e.flags>>shift)&3;if(f){++hits;return f==2;}}
 Move scratch[MAXMOVES];List l=moves(p?h1:h0,p?m1:m0,scratch);bool desired=p==0,r=!desired;for(int j=0;j<l.n;j++){bool x=branch(h0,h1,d,m0,m1,p,l.p[j],t);if(aborted)return false;if(x==desired){r=desired;break;}}if(e.epoch!=epoch||e.key!=key||e.d!=d){e.key=key;e.d=d;e.epoch=epoch;e.flags=0;}e.flags=(e.flags&~(3u<<shift))|((r?2u:1u)<<shift);return r;}
// Explicit pending states are retained for the principal variation.
static int actor(const State& s){return s.n?1-s.p:s.p;}
static bool ended(const State& s){return !s.n&&!(s.m[0]|s.m[1]);}
static int legal(const State& s,Move* out){if(s.n){int n=0;for(int i=0;i<s.n;i++){bool dup=false;for(int j=0;j<i;j++)if(s.g[j]==s.g[i])dup=true;if(!dup)out[n++]=make(0,s.g[i]);}return n;}return generate(s.h[s.p],s.m[s.p],out);}
static void next(State& s){if(!(s.m[0]|s.m[1]))return;s.p^=1;s.h[s.p]+=draws[s.p][4-pc(s.m[s.p])];}
static State apply(State s,const Move& m){int sign=s.p?-1:1;if(s.n){U sum=0;for(int i=0;i<s.n;i++)sum+=s.g[i];s.d+=sign*(delta(sum)-2*m.delta);s.n=0;next(s);return s;}s.h[s.p]-=m.spent;s.m[s.p]^=1u<<(m.a-1);if(m.a<=2){if(m.a==1)s.d+=sign*m.delta;next(s);}else if(m.a==3){s.n=0;for(int i=0;i<7;i++)for(int j=0;j<count(m.spent,i);j++)s.g[s.n++]=B[i];}else{s.n=2;s.g[0]=m.g[0];s.g[1]=m.spent-m.g[0];}return s;}
static bool threshold(const State& s,const Move& m,int t){if(!s.n)return branch(s.h[0],s.h[1],s.d,s.m[0],s.m[1],s.p,m,t);if(!tick())return false;State z=apply(s,m);if(ended(z))return terminal(z.d)>=t;return solve(z.h[0],z.h[1],z.d,z.m[0],z.m[1],z.p,t);}
static int value(const State& s,const Move& m){return !threshold(s,m,0)?-1:threshold(s,m,1)?1:0;}
// Validate the compact input's structural invariants. The caller must still
// supply a real replay position, including the correct prior owners/draws.
static bool valid(const State& s){
 if(s.p>1||s.m[0]>15||s.m[1]>15||s.n>3||cardcount(s.h[0])>7||cardcount(s.h[1])>7||s.h[0]>=(1u<<21)||s.h[1]>=(1u<<21)||s.d>=(1u<<28)||ended(s))return false;
 const int r[2]={pc(s.m[0]),pc(s.m[1])};
 const int p=s.p,q=1-p;
 if(s.n){
  if(s.n!=2&&s.n!=3)return false;
  if(r[p]>r[q]||r[q]-r[p]>1)return false;
  const int a=s.n==2?4:3;
  if(s.m[p]&(1u<<(a-1)))return false;
  for(int j=0;j<s.n;j++)if(s.g[j]>=(1u<<21)||cardcount(s.g[j])!=(s.n==2?2:1))return false;
 }else if(!r[p]||r[p]<r[q]||r[p]-r[q]>1)return false;
 for(int j=0;j<2;j++){
  int cost=0;for(int a=1;a<=4;a++)if(s.m[j]&(1u<<(a-1)))cost+=a;
  const int future=r[j]-(!s.n&&j==p?1:0);
  if(cardcount(s.h[j])!=cost-future)return false;
 }
 for(int i=0;i<7;i++){
  const int margin=int((s.d>>(4*i))&15)-5;
  int total=count(s.h[0],i)+count(s.h[1],i)+(margin<0?-margin:margin);
  for(int j=0;j<s.n;j++)total+=count(s.g[j],i);
  for(int j=0;j<2;j++)for(int k=4-r[j]+(!s.n&&j==p?1:0);k<4;k++)total+=draws[j][k]==B[i];
  if(total>V[i])return false;
 }
 return true;
}
extern "C" {
int* solver_input(){return input;} int* solver_output(){return output;} int* solver_stats(){return stats;}
// Input: h0,h1,margin,mask0,mask1,offerer/turn,pendingN,pending[3],owners[7],draws[8].
// Output row: seat-0 value, PV length, final packed margin; then 12 slots of
// [acting seat,action,spent,group0,group1,group2]. Unused slots unspecified.
// Return candidate count, -1 on budget, -2 invalid input, -3 internal error.
int solver_run(U max_transitions){if(++epoch==0){for(U i=0;i<TTN;i++)tt[i].epoch=0;for(U i=0;i<MCN;i++)mc[i].epoch=0;++epoch;}usedpool=nodes=hits=0;limit=max_transitions;aborted=false;for(int i=0;i<4;i++)stats[i]=0;
 if(input[3]<0||input[3]>15||input[4]<0||input[4]>15||input[5]<0||input[5]>1||input[6]<0||input[6]>3)return -2;
 State s{{U(input[0]),U(input[1])},U(input[2]),{(unsigned char)input[3],(unsigned char)input[4]},(unsigned char)input[5],(unsigned char)input[6],{U(input[7]),U(input[8]),U(input[9])}};
 for(int i=0;i<7;i++){owners[i]=input[10+i];if(owners[i]<-1||owners[i]>1)return -2;}for(int p=0;p<2;p++)for(int j=0;j<4;j++){int k=input[17+p*4+j];if(k<0||k>=7)return -2;draws[p][j]=B[k];}
 if(!valid(s))return -2;
 Move root[MAXMOVES];int n=legal(s,root);for(int i=0;i<n;i++){int* row=output+i*ROW;int v=value(s,root[i]);if(aborted)break;row[0]=v;State x=s;Move m=root[i];int length=0;while(true){if(length>=int(MAXLINE))return -3;int* a=row+3+length*6;a[0]=actor(x);a[1]=m.a;a[2]=m.spent;a[3]=m.a==4?m.g[0]:0;a[4]=m.a==4?m.spent-m.g[0]:0;a[5]=0;++length;x=apply(x,m);if(ended(x))break;Move options[MAXMOVES];int k=legal(x,options);bool found=false;for(int j=0;j<k;j++){int q=value(x,options[j]);if(aborted)break;if(q==v){m=options[j];found=true;break;}}if(aborted)break;if(!found)return -3;}if(aborted)break;row[1]=length;row[2]=x.d;if(terminal(x.d)!=v)return -3;}
 stats[0]=nodes;stats[1]=hits;stats[2]=usedpool;stats[3]=n;return aborted?-1:n;}
}
