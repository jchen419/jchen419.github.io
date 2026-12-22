// Hanamikoji solver v3: race-free self-play, symmetric value features, fast greedy play,
// optional search-guided self-play, bounded paired rollouts, exact last-decision analysis.
// Build: g++ -std=c++17 -O3 -march=native -pthread -o hana3 hana3.cpp
// Run ./hana3 help for commands. v2 net.bin is NOT compatible with v3 checkpoints.
#include <algorithm>
#include <array>
#include <atomic>
#include <assert.h>
#include <cerrno>
#include <chrono>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <numeric>
#include <random>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>
using namespace std;
using M = uint32_t;
using Clock = chrono::steady_clock;
static constexpr int V[7]={2,2,2,3,3,4,5}, SIZE[4]={1,2,3,4};
static const char* N[7]={"2A","2B","2C","3A","3B","4","5"};
static const char* A[4]={"bank","discard","gift","comp"};
static inline int C(M m,int i){return (m>>(3*i))&7;}
static inline M U(int i){return 1u<<(3*i);}
static int cnt(M m){int n=0;for(int i=0;i<7;i++)n+=C(m,i);return n;}
static int pc(unsigned n){return __builtin_popcount(n);}
static double elapsed(Clock::time_point t){return chrono::duration<double>(Clock::now()-t).count();}
static void require(bool b,const string&msg){if(!b)throw runtime_error(msg);}
struct Rng{
 uint64_t s;explicit Rng(uint64_t x=1):s(x*0x9E3779B97F4A7C15ULL|1){}
 uint32_t operator()(){s^=s<<13;s^=s>>7;s^=s<<17;return s>>16;}
 int below(int n){assert(n>0);return (*this)()%n;}
 float unit(){return ((*this)()&0xffffff)/16777216.f;}
};
struct Mv{uint8_t a;M c,pr;};
struct S{
 M h[2],t[2],b[2],x[2];
 uint8_t u[2],turn,starter,di,pending;
 int8_t mark[7]; // +1 player 0, -1 player 1
 uint8_t deck[8]; // eight draws; one additional card is never drawn
 Mv off;
};
static int done_actions(const S&s){return pc(s.u[0])+pc(s.u[1]);}
static bool over(const S&s){return s.u[0]==15&&s.u[1]==15&&!s.pending;}
static int actor(const S&s){return s.pending?1-s.turn:s.turn;}
static bool last_decision(const S&s){return s.pending?done_actions(s)==8:done_actions(s)==7;}

// ---------- game engine (same rules as v2) ----------
static void subs_rec(M h,int i,int left,M cur,M*out,int&n){
 if(!left){out[n++]=cur;return;}if(i<0)return;
 for(int c=min(left,C(h,i));c>=0;c--)subs_rec(h,i-1,left-c,cur+c*U(i),out,n);
}
static int subs(M h,int k,M*out){int n=0;subs_rec(h,6,k,0,out,n);return n;}
static void moves(const S&s,vector<Mv>&mv){
 mv.clear();int p=s.turn,used=s.u[p];M h=s.h[p],o[64],q[16];
 if(!(used&1)){int n=subs(h,1,o);for(int i=0;i<n;i++)mv.push_back({0,o[i],0});}
 if(!(used&2)){int n=subs(h,2,o);for(int i=0;i<n;i++)mv.push_back({1,o[i],0});}
 if(!(used&4)){int n=subs(h,3,o);for(int i=0;i<n;i++)mv.push_back({2,o[i],0});}
 if(!(used&8)){int n=subs(h,4,o);for(int i=0;i<n;i++){int m=subs(o[i],2,q);for(int j=0;j<m;j++)if(q[j]<=o[i]-q[j])mv.push_back({3,o[i],q[j]});}}
}
static int options(const Mv&m,M*o){
 int n=0;if(m.a==2){for(int i=0;i<7;i++)if(C(m.c,i))o[n++]=U(i);}
 else{o[n++]=m.pr;if(m.pr!=m.c-m.pr)o[n++]=m.c-m.pr;}return n;
}
static void advance(S&s){s.pending=0;if(over(s))return;s.turn^=1;assert(s.di<8);s.h[s.turn]+=U(s.deck[s.di++]);}
static void act(S&s,const Mv&m){
 int p=s.turn;s.h[p]-=m.c;s.u[p]|=1<<m.a;
 if(m.a==0){s.b[p]+=m.c;advance(s);}else if(m.a==1){s.x[p]+=m.c;advance(s);}else{s.pending=1;s.off=m;}
}
static void take(S&s,M give){int p=s.turn,o=1-p;s.t[o]+=give;s.t[p]+=s.off.c-give;advance(s);}
static int marker_winner(const int8_t*m){
 int pts[2]={},fav[2]={};for(int i=0;i<7;i++)if(m[i]){int w=m[i]>0?0:1;pts[w]+=V[i];fav[w]++;}
 if(pts[0]>=11)return 1;if(pts[1]>=11)return 0;if(fav[0]>=4)return 1;if(fav[1]>=4)return 0;return -1;
}
static int settle(const S&s,int8_t*m){
 for(int i=0;i<7;i++){int d=C(s.t[0]+s.b[0],i)-C(s.t[1]+s.b[1],i);m[i]=d>0?1:d<0?-1:s.mark[i];}return marker_winner(m);
}
static void deal(S&s,int starter,const int8_t*mark,Rng&r){
 int8_t keep[7];memcpy(keep,mark,7);memset(&s,0,sizeof s);memcpy(s.mark,keep,7);
 uint8_t d[21];int n=0;for(int i=0;i<7;i++)for(int k=0;k<V[i];k++)d[n++]=i;
 for(int i=20;i>0;i--)swap(d[i],d[r.below(i+1)]);
 for(int i=0;i<6;i++){s.h[0]+=U(d[i]);s.h[1]+=U(d[6+i]);}
 s.starter=s.turn=starter;for(int i=0;i<8;i++)s.deck[i]=d[12+i];s.h[starter]+=U(s.deck[0]);s.di=1;
}
struct Choices{
 vector<Mv> mv;M op[4]{};int n;bool pending;
 explicit Choices(const S&s):pending(s.pending){if(pending)n=options(s.off,op);else{moves(s,mv);n=mv.size();}require(n>0,"no legal choices");}
 void apply(S&s,int i)const{if(pending)take(s,op[i]);else act(s,mv[i]);}
};
// Cards not identified to player p (opponent hand, secret, discards, undrawn + removed card).
static int unseen_count(const S&s,int p,int i){
 return V[i]-C(s.h[p],i)-C(s.t[0],i)-C(s.t[1],i)-C(s.b[p],i)-C(s.x[p],i)-(s.pending?C(s.off.c,i):0);
}
static vector<uint8_t> unseen_pool(const S&s,int p){
 vector<uint8_t> a;a.reserve(21);for(int i=0;i<7;i++){int n=unseen_count(s,p,i);require(n>=0,"negative unseen count");while(n--)a.push_back(i);}return a;
}
static S assign_world(const S&s,int p,const vector<uint8_t>&pool){
 S w=s;int o=1-p,nh=cnt(s.h[o]),nb=cnt(s.b[o]),nx=cnt(s.x[o]);size_t j=0;
 require(pool.size()==size_t(nh+nb+nx+8-s.di+1),"inconsistent hidden card count");
 w.h[o]=w.b[o]=w.x[o]=0;
 for(int i=0;i<nh;i++)w.h[o]+=U(pool[j++]);
 for(int i=0;i<nb;i++)w.b[o]+=U(pool[j++]);
 for(int i=0;i<nx;i++)w.x[o]+=U(pool[j++]);
 for(int i=s.di;i<8;i++)w.deck[i]=pool[j++];return w;
}
static S world(const S&s,int p,Rng&r){
 auto pool=unseen_pool(s,p);for(int i=int(pool.size())-1;i>0;i--)swap(pool[i],pool[r.below(i+1)]);return assign_world(s,p,pool);
}

// ---------- symmetric value network ----------
// 7*16 suit features, 22 original global features, 10 allocation/attainability features.
// v3 deliberately changes feature semantics and input size. Equal-value suit blocks are
// lexicographically canonicalized using only the player's observation, at train AND test time.
static constexpr int IN=144,H1=96,H2=64,SF=16;
struct Net{float w1[IN][H1],b1[H1],w2[H1][H2],b2[H2],w3[H2],b3;};
static constexpr int NP=IN*H1+H1+H1*H2+H2+H2+1;
static_assert(sizeof(Net)==NP*sizeof(float) && sizeof(float)==4,"unexpected float/Net layout");
struct Obs{float x[IN];};
struct Bounds{bool secure,lost;};
static Bounds bounds(int d,int mark,int remaining,int mycap,int theircap){
 int a=min(remaining,mycap),b=min(remaining,theircap);
 // Their capacity here includes the already-allocated but unknown secret card.
 return {d>b||(d==b&&mark==1),-d>a||(-d==a&&mark==-1)};
}
static void observe(const S&s,int p,Obs&ob){
 int o=1-p,k=0,pts[2]={},fav[2]={},locked[2]={},attain[2]={},attainfav[2]={};
 int own=cnt(s.t[p])+cnt(s.b[p]),oppvis=cnt(s.t[o]);
 int mycap=8-own,theircap=8-oppvis; // maximum additions relative to known totals
 int waste[2]={};array<array<float,SF>,7> block{};
 for(int i=0;i<7;i++){
  int mine=C(s.t[p]+s.b[p],i),theirs=C(s.t[o],i),hand=C(s.h[p],i),dis=C(s.x[p],i);
  int off=s.pending?C(s.off.c,i):0,unseen=unseen_count(s,p,i),mk=p==0?s.mark[i]:-s.mark[i],d=mine-theirs;
  int remaining=unseen+off+hand;auto b=bounds(d,mk,remaining,mycap,theircap);
  // Minimum additional own cards to lead/retain if opposing allocation does not increase.
  int need=max(0,(mk==1?0:1)-d);
  block[i]={mine*.4f,theirs*.4f,hand*.4f,dis*.4f,unseen*.3f,float(mk==1),float(mk==-1),
   float(d>0),float(d==0),float(d<0),d*.4f,float(b.secure),float(b.lost),float(need<=hand),
   float(C(s.b[p],i)),need*.2f};
  int lead=d>0?1:d<0?-1:mk;if(lead){int w=lead>0?0:1;pts[w]+=V[i];fav[w]++;}
  if(b.secure){locked[0]+=V[i];waste[1]+=theirs;}
  if(b.lost){locked[1]+=V[i];waste[0]+=mine;}
  if(!b.lost){attain[0]+=V[i];attainfav[0]++;}
  if(!b.secure){attain[1]+=V[i];attainfav[1]++;}
 }
 // Sorting observed blocks (not actual private cards) guarantees equal-value suit symmetry.
 if(block[1]<block[0])swap(block[0],block[1]);if(block[2]<block[1])swap(block[1],block[2]);
 if(block[1]<block[0])swap(block[0],block[1]);if(block[4]<block[3])swap(block[3],block[4]);
 float*x=ob.x;for(const auto&b:block)for(float v:b)x[k++]=v;
 for(int a=0;a<4;a++){x[k++]=(s.u[p]>>a)&1;x[k++]=(s.u[o]>>a)&1;}
 x[k++]=cnt(s.h[o])*.15f;x[k++]=s.turn==p;x[k++]=(8-done_actions(s))*.125f;x[k++]=s.starter==p;
 x[k++]=done_actions(s)==0;x[k++]=done_actions(s)==8;
 x[k++]=pts[0]*.1f;x[k++]=pts[1]*.1f;x[k++]=fav[0]*.25f;x[k++]=fav[1]*.25f;
 x[k++]=pts[0]>=11;x[k++]=pts[1]>=11;x[k++]=fav[0]>=4;x[k++]=fav[1]>=4;
 x[k++]=mycap*.125f;x[k++]=(theircap-int(s.u[o]&1))*.125f; // remaining actual allocation capacity
 x[k++]=waste[0]*.125f;x[k++]=waste[1]*.125f; // known allocations to guaranteed-lost suits
 x[k++]=attain[0]*.1f;x[k++]=attain[1]*.1f;x[k++]=attainfav[0]*.25f;x[k++]=attainfav[1]*.25f;
 x[k++]=locked[0]*.1f;x[k++]=locked[1]*.1f;assert(k==IN);
}
struct Act{float a1[H1],a2[H2],y,z;};
static inline float forward(const Net&n,const float*x,Act* c=nullptr){
 alignas(32) float a1[H1],a2[H2];memcpy(a1,n.b1,sizeof a1);memcpy(a2,n.b2,sizeof a2);
 for(int j=0;j<IN;j++)if(x[j]!=0){float v=x[j];for(int i=0;i<H1;i++)a1[i]+=v*n.w1[j][i];}
 for(int i=0;i<H1;i++)a1[i]=a1[i]>0?a1[i]:.01f*a1[i];
 for(int i=0;i<H1;i++){float v=a1[i];for(int j=0;j<H2;j++)a2[j]+=v*n.w2[i][j];}
 float z=n.b3;for(int j=0;j<H2;j++){a2[j]=a2[j]>0?a2[j]:.01f*a2[j];z+=a2[j]*n.w3[j];}
 float y=1/(1+expf(-z));if(c){memcpy(c->a1,a1,sizeof a1);memcpy(c->a2,a2,sizeof a2);c->y=y;c->z=z;}return y;
}
static void backward_logit(const Net&n,const float*x,const Act&c,float e,Net&g){
 float d2[H2],d1[H1];g.b3+=e;
 for(int j=0;j<H2;j++){g.w3[j]+=e*c.a2[j];d2[j]=e*n.w3[j]*(c.a2[j]>0?1:.01f);g.b2[j]+=d2[j];}
 for(int i=0;i<H1;i++){float s=0;for(int j=0;j<H2;j++){g.w2[i][j]+=c.a1[i]*d2[j];s+=n.w2[i][j]*d2[j];}d1[i]=s*(c.a1[i]>0?1:.01f);g.b1[i]+=d1[i];}
 for(int k=0;k<IN;k++)if(x[k]!=0){float v=x[k];for(int i=0;i<H1;i++)g.w1[k][i]+=v*d1[i];}
}
static void backward(const Net&n,const float*x,const Act&c,float target,Net&g){
 backward_logit(n,x,c,c.y-target,g);
}
static Net init_net(uint64_t seed){
 Rng r(seed);Net n{};
 for(auto&row:n.w1)for(float&w:row)w=(r.unit()-.5f)*.4f;
 for(auto&row:n.w2)for(float&w:row)w=(r.unit()-.5f)*.3f;
 for(float&w:n.w3)w=(r.unit()-.5f)*.2f;return n;
}
// Compact exact index: 10 possible marker multisets for the 2s, 6 for the 3s,
// 3 each for 4 and 5, 2 for starter relative to p. Only 1080 entries.
static int marker_key(const int8_t*m,int starter,int p){
 int a=0,b=0,c=0,d=0;for(int i=0;i<3;i++){int q=m[i]*(p==0?1:-1);a+=q==-1;b+=q==0;}
 for(int i=3;i<5;i++){int q=m[i]*(p==0?1:-1);c+=q==-1;d+=q==0;}
 int i2=a*4-a*(a-1)/2+b,i3=c*3-c*(c-1)/2+d;
 int m4=m[5]*(p==0?1:-1)+1,m5=m[6]*(p==0?1:-1)+1;
 return ((((i2*6+i3)*3+m4)*3+m5)*2)+(starter==p);
}
struct Outcome{double score=0,win=0,loss=0;};
struct Eval{
 const Net&net;array<float,1080> cache;
 explicit Eval(const Net&n):net(n){cache.fill(-1);}
 float value(const S&s,int p)const{Obs ob;observe(s,p,ob);return forward(net,ob.x);}
 float continuation(const int8_t*m,int starter,int p){
  int k=marker_key(m,starter,p);float&v=cache[k];if(v>=0)return v;
  S s{};memcpy(s.mark,m,7);s.starter=s.turn=starter;
  // Symmetrize the two perspectives for the same self-play policy.
  v=.5f*(value(s,p)+1.f-value(s,1-p));cache[marker_key(m,starter,1-p)]=1.f-v;return v;
 }
 Outcome result(const S&s,int p){
  int8_t m[7];int res=settle(s,m);if(res>=0){bool win=(res==1)==(p==0);return {double(win),double(win),double(!win)};}
  return {continuation(m,s.starter^1,p),0,0};
 }
 // Exact conditional expectation at a resolved round end; the opponent's secret
 // is one uniformly located card from the unseen multiset. Never inspect actual b[o].
 Outcome terminal(const S&s,int p){
  assert(over(s));int o=1-p;S z=s;z.b[o]=0;
  if(!(s.u[o]&1))return result(z,p);
  Outcome ans{};int total=0;
  for(int i=0;i<7;i++){int n=unseen_count(s,p,i);if(n<=0)continue;z.b[o]=U(i);auto t=result(z,p);total+=n;
   ans.score+=n*t.score;ans.win+=n*t.win;ans.loss+=n*t.loss;}
  require(total>0,"missing possible opponent secret");return {ans.score/total,ans.win/total,ans.loss/total};
 }
 float after(const S&s,int p){return over(s)?float(terminal(s,p).score):value(s,p);}
};
// Hypothetical states always omit the next draw; training uses the same timing.
static float move_value(const S&s,const Mv&m,Eval&e){
 int p=s.turn;S y=s;y.h[p]-=m.c;y.u[p]|=1<<m.a;
 if(m.a<2){if(m.a==0)y.b[p]+=m.c;else y.x[p]+=m.c;if(!over(y))y.turn^=1;return e.after(y,p);}
 M op[4];int n=options(m,op);float worst=2;
 for(int i=0;i<n;i++){S z=y;z.t[1-p]+=op[i];z.t[p]+=m.c-op[i];if(!over(z))z.turn^=1;worst=min(worst,e.after(z,p));}return worst;
}
static float take_value(const S&s,M give,Eval&e){
 int p=s.turn,o=1-p;S z=s;z.t[o]+=give;z.t[p]+=s.off.c-give;z.pending=0;if(!over(z))z.turn^=1;return e.after(z,o);
}
static float prior(const S&s,const Choices&c,int i,Eval&e){return c.pending?take_value(s,c.op[i],e):move_value(s,c.mv[i],e);}
static int random_choice(const Choices&c,Rng&r){
 if(c.pending)return r.below(c.n);
 // Explore action types uniformly, then card combinations within the type.
 int kinds[4]={},n=0;for(auto&m:c.mv)if(!kinds[m.a]++)n++;
 int k=r.below(n),a=0;while(!kinds[a]||k-- >0)a++;
 int j=r.below(kinds[a]);for(int i=0;i<c.n;i++)if(c.mv[i].a==a&&j--==0)return i;
 throw logic_error("random choice failed");
}
static int greedy_choice(const S&s,const Choices&c,Eval&e){
 if(c.n==1)return 0;int best=0;float bv=-1;
 for(int i=0;i<c.n;i++){float v=prior(s,c,i,e);if(v>bv){bv=v;best=i;}}return best;
}

// ---------- bounded search ----------
struct Res{double score,win,loss;long n;int idx;};
struct SearchResult{vector<Res> ranks;string method;};
struct SearchCfg{
 double secs=0;int worlds=0,candidates=24;double adaptive_gap=-1; // -1: always search if budget > 0
};
static void sort_results(vector<Res>&r){stable_sort(r.begin(),r.end(),[](const Res&a,const Res&b){return a.score>b.score;});}
// At the last decision the unseen pool contains only four cards. Enumerate distinct
// suit permutations (equally likely); the final responder sees only their own info.
static SearchResult exact_last(const S&s,const Choices&c,Eval&e){
 int p=actor(s);auto pool=unseen_pool(s,p);require(s.di==8&&pool.size()==4,"invalid final decision");
 vector<Res> r(c.n);for(int i=0;i<c.n;i++)r[i].idx=i;long n=0;
 do{
  S w=assign_world(s,p,pool);n++;
  for(int i=0;i<c.n;i++){
   S z=w;c.apply(z,i);if(!over(z)){assert(z.pending);Choices opt(z);opt.apply(z,greedy_choice(z,opt,e));}
   auto t=e.result(z,p);r[i].score+=t.score;r[i].win+=t.win;r[i].loss+=t.loss;
  }
 }while(next_permutation(pool.begin(),pool.end()));
 for(auto&v:r){v.score/=n;v.win/=n;v.loss/=n;v.n=n;}sort_results(r);return {std::move(r),"exact-final"};
}
static bool playout(S w,int p,Eval&e,Outcome&out,const Clock::time_point*deadline){
 while(!over(w)){
  if(deadline&&Clock::now()>=*deadline)return false;
  Choices c(w);int i=c.n>1&&last_decision(w)?exact_last(w,c,e).ranks.front().idx:greedy_choice(w,c,e);c.apply(w,i);
 }
 out=e.result(w,p);return true;
}
static SearchResult search(const S&s,const Choices&c,Eval&e,const SearchCfg&cfg,uint64_t seed){
 auto start=Clock::now();auto deadline=start+chrono::duration_cast<Clock::duration>(chrono::duration<double>(cfg.secs));
 const Clock::time_point*limit=cfg.secs>0?&deadline:nullptr;
 if(last_decision(s))return exact_last(s,c,e);
 vector<Res> base;for(int i=0;i<c.n;i++)base.push_back({prior(s,c,i,e),0,0,0,i});sort_results(base);
 if(c.n==1||(!cfg.worlds&&cfg.secs<=0)||(limit&&Clock::now()>=*limit)||
    (cfg.adaptive_gap>=0&&base[0].score-base[1].score>=cfg.adaptive_gap))return {std::move(base),"greedy"};
 vector<int> alive;bool kinds[4]={};
 for(const auto&v:base){int i=v.idx;bool extra=!c.pending&&!kinds[c.mv[i].a];
  if(int(alive.size())<cfg.candidates||extra){alive.push_back(i);if(!c.pending)kinds[c.mv[i].a]=true;}}
 struct Acc{Outcome sum;vector<float> h;};vector<Acc> acc(c.n);vector<double> pri(c.n);
 for(auto&v:base)pri[v.idx]=v.score;
 int p=actor(s),n=0,cap=cfg.worlds>0?cfg.worlds:200000;Rng rng(seed);
 vector<Outcome> vals;vals.reserve(alive.size());
 // A small prior pseudo-count stabilizes rankings when only a few worlds fit.
 auto estimate=[&](int i){return (acc[i].sum.score+2*pri[i])/(acc[i].h.size()+2);};
 while(n<cap&&alive.size()>1){
  if(limit&&Clock::now()>=*limit)break;
  S w=world(s,p,rng);vals.clear();bool complete=true;
  for(int i:alive){
   if(limit&&Clock::now()>=*limit){complete=false;break;}
   S z=w;c.apply(z,i);Outcome t;if(!playout(z,p,e,t,limit)){complete=false;break;}vals.push_back(t);
  }
  // Discard interrupted worlds rather than compare different hidden deals.
  if(!complete)break;
  for(size_t j=0;j<alive.size();j++){auto&a=acc[alive[j]];auto&t=vals[j];a.sum.score+=t.score;a.sum.win+=t.win;a.sum.loss+=t.loss;a.h.push_back(t.score);}n++;
  // Stage caps trade breadth for deeper testing under a limited budget. Paired
  // uncertainty checks also eliminate clearly inferior choices between stages.
  if(n==8||n==24||n==64){
   stable_sort(alive.begin(),alive.end(),[&](int a,int b){return estimate(a)>estimate(b);});
   int keep=n==8?12:n==24?6:3;if(int(alive.size())>keep)alive.resize(keep);
  }else if(n>=16&&n%8==0&&alive.size()>3){
   stable_sort(alive.begin(),alive.end(),[&](int a,int b){return estimate(a)>estimate(b);});
   int b=alive.front();vector<int> keep{b};
   for(size_t j=1;j<alive.size();j++){
    int i=alive[j];double m=0,q=0;for(int k=0;k<n;k++){double d=acc[b].h[k]-acc[i].h[k];m+=d;q+=d*d;}
    m/=n;double se=sqrt(max(0.,q/n-m*m)/n);
    if(keep.size()<3||m<=2.5*se+.01)keep.push_back(i);
   }alive=std::move(keep);
  }
 }
 if(!n)return {std::move(base),"greedy (no complete world)"};
 vector<Res> out;for(int i:alive){auto&a=acc[i];double k=a.h.size();out.push_back({estimate(i),a.sum.win/k,a.sum.loss/k,long(k),i});}
 sort_results(out);return {std::move(out),"paired-search"};
}

#ifndef HANA3_INFERENCE_ONLY
// A search score for a bank/discard or a response is a target for a single
// resolved afterstate. An offer's score averages across possible responses, so
// do NOT attach it to a particular response's observation.
static bool resolved_afterstate(const S&s,const Choices&c,int i,Obs&out){
 int p=actor(s);S y=s;
 if(c.pending){y.t[p]+=c.op[i];y.t[1-p]+=s.off.c-c.op[i];y.pending=0;}
 else{const Mv&m=c.mv[i];if(m.a>=2)return false;y.h[p]-=m.c;y.u[p]|=1<<m.a;
  if(m.a==0)y.b[p]+=m.c;else y.x[p]+=m.c;}
 if(!over(y))y.turn^=1;observe(y,p,out);return true;
}

// ---------- curated, observation-only tactical preferences ----------
// For a non-final move the greedy policy scores its resolved afterstate,
// taking the minimum across all legal responses to an offer. Precompute
// precisely these observations; no sampled/actual private cards or draws.
struct Tactic{
 string name;
 vector<string> names;
 vector<vector<Obs>> branches;
 vector<bool> preferred;
};
static vector<Obs> tactic_branches(const S&s,const Choices&c,int i){
 require(!last_decision(s),"tactical training currently requires a non-final decision");
 Obs ob;
 if(resolved_afterstate(s,c,i,ob))return {ob};
 int p=actor(s);const auto&m=c.mv[i];S y=s;y.h[p]-=m.c;y.u[p]|=1<<m.a;
 M op[4];int n=options(m,op);vector<Obs> out;
 for(int j=0;j<n;j++){
  S z=y;z.t[1-p]+=op[j];z.t[p]+=m.c-op[j];z.turn^=1;
  observe(z,p,ob);out.push_back(ob);
 }return out;
}
struct TacticalValue{int idx;float score;const Obs*ob;};
static vector<TacticalValue> tactical_rank(const Net&n,const Tactic&t){
 vector<TacticalValue> rank;rank.reserve(t.branches.size());
 for(size_t i=0;i<t.branches.size();i++){
  TacticalValue v{int(i),2.f,nullptr};
  for(const auto&ob:t.branches[i]){
   float score=forward(n,ob.x);
   if(score<v.score){v.score=score;v.ob=&ob;}
  }
  require(v.ob!=nullptr,"invalid tactical afterstate value");rank.push_back(v);
 }
 stable_sort(rank.begin(),rank.end(),[](const auto&a,const auto&b){return a.score>b.score;});
 return rank;
}
static pair<TacticalValue,TacticalValue> tactical_pair(const Tactic&t,const vector<TacticalValue>&rank){
 auto good=find_if(rank.begin(),rank.end(),[&](const auto&v){return t.preferred[v.idx];});
 auto bad=find_if(rank.begin(),rank.end(),[&](const auto&v){return !t.preferred[v.idx];});
 require(good!=rank.end()&&bad!=rank.end(),"tactic needs both preferred and alternative moves");
 return {*good,*bad};
}
// Rank the best acceptable move above the strongest alternative. Backpropagate
// the pairwise logistic loss on their logits (using the worst offer response
// for each move), only while the requested probability-score margin is unmet.
// No absolute win/loss label is imposed; ordinary TD examples retain calibration.
static bool tactical_gradient(const Net&n,const Tactic&t,Net&g,double margin){
 auto [good,bad]=tactical_pair(t,tactical_rank(n,t));
 if(double(good.score)-bad.score>=margin)return false;
 Act a,b;forward(n,good.ob->x,&a);forward(n,bad.ob->x,&b);
 float d=float(1/(1+exp(clamp(double(a.z)-b.z,-60.,60.))));
 backward_logit(n,good.ob->x,a,-d,g);
 backward_logit(n,bad.ob->x,b,d,g);return true;
}
static vector<Tactic> load_tactics(const string&file);

// ---------- versioned checkpoints and synchronized training ----------
struct Checkpoint{Net net{};array<float,NP> am{},av{};uint64_t step=0;};
static constexpr char MAGIC[8]={'H','A','N','A','3','N','E','T'};
static void save_checkpoint(const string&file,const Checkpoint&c){
 string temp=file+".tmp";ofstream out(temp,ios::binary|ios::trunc);require(bool(out),"cannot write "+temp);
 const uint32_t header[4]={1,IN,H1,H2};out.write(MAGIC,sizeof MAGIC);out.write(reinterpret_cast<const char*>(header),sizeof header);
 out.write(reinterpret_cast<const char*>(&c.step),sizeof c.step);out.write(reinterpret_cast<const char*>(&c.net),sizeof c.net);
 out.write(reinterpret_cast<const char*>(c.am.data()),sizeof c.am);out.write(reinterpret_cast<const char*>(c.av.data()),sizeof c.av);
 out.close();require(bool(out),"checkpoint write failed: "+temp);
 if(rename(temp.c_str(),file.c_str())!=0)throw runtime_error("cannot replace checkpoint "+file+": "+strerror(errno));
}
static Checkpoint load_checkpoint(const string&file){
 ifstream in(file,ios::binary);require(bool(in),"cannot open checkpoint "+file);char magic[8]{};uint32_t h[4]{};
 in.read(magic,sizeof magic);in.read(reinterpret_cast<char*>(h),sizeof h);
 require(bool(in)&&memcmp(magic,MAGIC,8)==0&&h[0]==1&&h[1]==IN&&h[2]==H1&&h[3]==H2,
  "incompatible checkpoint (v3 requires retraining; do not use v2 net.bin): "+file);
 Checkpoint c;in.read(reinterpret_cast<char*>(&c.step),sizeof c.step);in.read(reinterpret_cast<char*>(&c.net),sizeof c.net);
 in.read(reinterpret_cast<char*>(c.am.data()),sizeof c.am);in.read(reinterpret_cast<char*>(c.av.data()),sizeof c.av);
 require(bool(in)&&in.peek()==EOF,"incorrect checkpoint length: "+file);
 array<float,NP>w;memcpy(w.data(),&c.net,sizeof c.net);
 for(int i=0;i<NP;i++)require(isfinite(w[i])&&isfinite(c.am[i])&&isfinite(c.av[i])&&c.av[i]>=0,"non-finite/corrupt checkpoint: "+file);
 return c;
}
static void adam(Checkpoint&c,const Net&g,int batch,double lr){
 array<float,NP> w,gr;memcpy(w.data(),&c.net,sizeof c.net);memcpy(gr.data(),&g,sizeof g);++c.step;
 double b1=1-pow(.9,double(c.step)),b2=1-pow(.999,double(c.step));
 for(int i=0;i<NP;i++){
  float gg=gr[i]/batch;c.am[i]=.9f*c.am[i]+.1f*gg;c.av[i]=.999f*c.av[i]+.001f*gg*gg;
  w[i]-=lr*(c.am[i]/b1)/(sqrt(c.av[i]/b2)+1e-8);
 }memcpy(&c.net,w.data(),sizeof c.net);
}
struct TrainCfg{
 double secs=0;int threads=1;uint64_t seed=12345,games=0;int teacher_worlds=0,teacher_candidates=12;
 double teacher_rate=.1,teacher_weight=.5;float epsilon=.08f;
 string positions;double position_rate=0,position_margin=.02,learning_rate=0;
};
static void train(const string&file,const TrainCfg&cfg){
 const auto tactics=cfg.positions.empty()?vector<Tactic>{}:load_tactics(cfg.positions);
 Checkpoint ck;bool resume=filesystem::exists(file);if(resume)ck=load_checkpoint(file);else ck.net=init_net(cfg.seed);
 mutex mu;atomic<uint64_t> issued{0},games{0},teachers{0},distilled{0},samples{0},tactical_samples{0},tactical_active{0};atomic<bool> stop{false};exception_ptr err;
 auto t0=Clock::now();uint64_t initial_step=ck.step;
 fprintf(stderr,"%s v3: threads=%d seed=%llu starting_step=%llu teacher_worlds=%d teacher_rate=%.3f\n",
  resume?"Resuming":"Training",cfg.threads,(unsigned long long)cfg.seed,(unsigned long long)ck.step,cfg.teacher_worlds,cfg.teacher_rate);
 if(!tactics.empty())fprintf(stderr,"tactical positions=%zu position_rate=%.6g margin=%.6g\n",tactics.size(),cfg.position_rate,cfg.position_margin);
 if(cfg.learning_rate>0)fprintf(stderr,"fixed learning_rate=%.8g\n",cfg.learning_rate);
 auto worker=[&](int id){
  try{
   Net local{},g{};{lock_guard<mutex> l(mu);local=ck.net;}int batch=0;
   Rng r(cfg.seed+7919ULL*(id+1)+1000003ULL*initial_step);
   Rng tactical_rng(cfg.seed+0x73a9c53bULL+104729ULL*(id+1)+1000033ULL*initial_step);
   uint64_t nsamples=0,ntactics=0,nactive=0;
   auto use_tactic=[&](){
    ++nsamples;
    if(tactics.empty()||cfg.position_rate<=0||tactical_rng.unit()>=cfg.position_rate)return false;
    ++ntactics;if(tactical_gradient(local,tactics[tactical_rng.below(int(tactics.size()))],g,cfg.position_margin))++nactive;
    return true;
   };
   double last=0,loss=0;uint64_t nloss=0;
   auto fraction=[&](){double f=0;if(cfg.secs>0)f=max(f,elapsed(t0)/cfg.secs);if(cfg.games)f=max(f,double(games.load())/cfg.games);return f;};
   auto flush=[&](){if(!batch)return;double f=fraction(),lr=cfg.learning_rate>0?cfg.learning_rate:(f<.5?1.5e-3:f<.8?6e-4:2e-4);
    // All shared weights, Adam state and step counter are protected. Workers
    // never read shared weights during a game or backpropagate through a moving network.
    {lock_guard<mutex> l(mu);adam(ck,g,batch,lr);local=ck.net;}g=Net{};batch=0;};
   while(!stop.load()&&(!cfg.secs||elapsed(t0)<cfg.secs)){
    uint64_t ticket=issued.fetch_add(1);if(cfg.games&&ticket>=cfg.games)break;
    Eval e(local);vector<Obs>tr[2];vector<pair<Obs,Res>> targets;int8_t mark[7]={};int starter=r.below(2),result=-1;
    for(int round=0;round<12&&result<0;round++){
     S s;deal(s,starter,mark,r);
     S empty{};memcpy(empty.mark,mark,7);empty.starter=empty.turn=starter;
     for(int p=0;p<2;p++){Obs ob;observe(empty,p,ob);tr[p].push_back(ob);}
     while(!over(s)){
      Choices c(s);int choice=0;
      if(c.n>1){
       if(r.unit()<cfg.epsilon)choice=random_choice(c,r);
       else if(cfg.teacher_worlds>0&&!last_decision(s)&&r.unit()<cfg.teacher_rate){
        SearchCfg teacher;teacher.worlds=cfg.teacher_worlds;teacher.candidates=cfg.teacher_candidates;
        auto ranked=search(s,c,e,teacher,r());choice=ranked.ranks.front().idx;
        teachers++;
        if(cfg.teacher_weight>0&&ranked.method=="paired-search"){
         int added=0;for(const auto&v:ranked.ranks){Obs ob;
          if(v.n>=8&&resolved_afterstate(s,c,v.idx,ob)){targets.push_back({ob,v});if(++added==4)break;}
         }
        }
       }else if(last_decision(s))choice=exact_last(s,c,e).ranks.front().idx;
       else choice=greedy_choice(s,c,e);
      }
      c.apply(s,choice);if(s.pending)continue;
      // Learn resolved afterstates BEFORE the next card is drawn, matching priors.
      S y=s;if(!over(y))y.h[y.turn]-=U(y.deck[y.di-1]);
      for(int p=0;p<2;p++){Obs ob;observe(y,p,ob);tr[p].push_back(ob);}
     }
     result=settle(s,mark);starter^=1;
    }
    for(int p=0;p<2;p++){
     float z=result<0?.5f:float((result==1)==(p==0)),G=z;
     for(int t=int(tr[p].size())-1;t>=0;t--){Act c;forward(local,tr[p][t].x,&c);if(!use_tactic())backward(local,tr[p][t].x,c,G,g);
      loss+=(c.y-z)*(c.y-z);nloss++;batch++;G=.2f*c.y+.8f*G;}
    }
    for(const auto&target:targets){Act c;forward(local,target.first.x,&c);
     // More rollouts give a more reliable soft target; cap the auxiliary weight.
     double w=cfg.teacher_weight*target.second.n/(target.second.n+16.0);
     float z=c.y+w*(target.second.score-c.y);if(!use_tactic()){backward(local,target.first.x,c,z,g);distilled++;}batch++;
    }
    games++;if(batch>=256)flush();
    if(id==0&&elapsed(t0)-last>=60){last=elapsed(t0);Checkpoint snapshot;{lock_guard<mutex> l(mu);snapshot=ck;}
     save_checkpoint(file,snapshot);fprintf(stderr,"t=%.1f games=%llu updates=%llu brier=%.4f teacher=%llu\n",last,
      (unsigned long long)games.load(),(unsigned long long)snapshot.step,loss/max(uint64_t(1),nloss),(unsigned long long)teachers.load());loss=0;nloss=0;}
   }flush();samples+=nsamples;tactical_samples+=ntactics;tactical_active+=nactive;
  }catch(...){stop=true;lock_guard<mutex> l(mu);if(!err)err=current_exception();}
 };
 vector<thread> th;try{for(int i=0;i<cfg.threads;i++)th.emplace_back(worker,i);}catch(...){stop=true;for(auto&t:th)t.join();throw;}
 for(auto&t:th)t.join();if(err)rethrow_exception(err);save_checkpoint(file,ck);
 fprintf(stderr,"trained %llu games in %.3fs; updates=%llu (+%llu); teacher decisions=%llu; distillation targets=%llu\n",
  (unsigned long long)games.load(),elapsed(t0),(unsigned long long)ck.step,(unsigned long long)(ck.step-initial_step),(unsigned long long)teachers.load(),(unsigned long long)distilled.load());
 if(!tactics.empty())fprintf(stderr,"samples=%llu tactical_samples=%llu tactical_active=%llu\n",(unsigned long long)samples.load(),(unsigned long long)tactical_samples.load(),(unsigned long long)tactical_active.load());
}

// ---------- paired benchmark (greedy/search vs same net, other net, or random) ----------
struct ArenaCfg{int games=0;SearchCfg search;uint64_t seed=1;string opponent,csv;bool random=false;};
static void arena(const Net&n,const Net&opp,const ArenaCfg&cfg){
 int wins=0,loss=0,draw=0,pair[3]={},unresolved_pairs=0,prev=-1;double used=0,opp_used=0;
 vector<double> latency;uint64_t methods[3]={};auto start=Clock::now();ofstream csv;
 if(!cfg.csv.empty()){csv.open(cfg.csv);require(bool(csv),"cannot open arena CSV");csv<<"pair,seat,starter,deal_seed,outcome,rounds,player_seconds,opponent_seconds,decisions\n";}
 for(int g=0;g<cfg.games;g++){
  auto deal_seed=cfg.seed+g/2;Rng r(deal_seed),pr(cfg.seed+9876543ULL+g),sr(cfg.seed+111111ULL+g/2);
  int me=g&1,starter=(g/2)&1,initial_starter=starter,result=-1,rounds=0;int8_t mark[7]={};
  Eval mine(n),theirs(opp);double mine_time=0,their_time=0;int decisions=0;
  for(;rounds<12&&result<0;rounds++){
   S s;deal(s,starter,mark,r);
   while(!over(s)){
    int who=actor(s);Choices c(s);int choice=0;
    if(c.n>1){auto t=Clock::now();
     if(who==me){
      auto a=search(s,c,mine,cfg.search,sr());choice=a.ranks.front().idx;
      methods[a.method=="exact-final"?2:a.method=="paired-search"?1:0]++;
      double dt=elapsed(t);latency.push_back(dt);mine_time+=dt;decisions++;
     }else{choice=cfg.random?random_choice(c,pr):last_decision(s)?exact_last(s,c,theirs).ranks.front().idx:greedy_choice(s,c,theirs);their_time+=elapsed(t);}
    }c.apply(s,choice);
   }result=settle(s,mark);starter^=1;
  }
  int outcome=result<0?-1:int((result==1)==(me==0));
  if(outcome<0)draw++;else if(outcome)wins++;else loss++;
  if(g%2==0)prev=outcome;else if(prev<0||outcome<0)unresolved_pairs++;else pair[prev+outcome]++;
  used+=mine_time;opp_used+=their_time;
  if(csv.is_open())csv<<g/2<<','<<me<<','<<initial_starter<<','<<deal_seed<<','<<(outcome<0?"draw":outcome?"win":"loss")<<','<<rounds<<','<<setprecision(9)<<mine_time<<','<<their_time<<','<<decisions<<'\n';
  if((g+1)%20==0||g+1==cfg.games)fprintf(stderr,"games=%d W=%d L=%d D=%d elapsed=%.3fs\n",g+1,wins,loss,draw,elapsed(start));
 }
 if(csv.is_open()){csv.close();require(bool(csv),"arena CSV write failed");}
 sort(latency.begin(),latency.end());auto pct=[&](double p){return latency.empty()?0.:latency[min(latency.size()-1,size_t(ceil(p*latency.size())-1))]*1000;};
 printf("games=%d wins=%d losses=%d unresolved=%d score=%.3f\n",cfg.games,wins,loss,draw,(wins+.5*draw)/cfg.games);
 printf("pairs: WW=%d split=%d LL=%d unresolved=%d unpaired=%d\n",pair[2],pair[1],pair[0],unresolved_pairs,cfg.games%2);
 printf("wall_s/match=%.6f player_s/match=%.6f opponent_s/match=%.6f\n",elapsed(start)/cfg.games,used/cfg.games,opp_used/cfg.games);
 printf("player_decisions=%zu mean_ms=%.4f p50_ms=%.4f p95_ms=%.4f p99_ms=%.4f max_ms=%.4f\n",latency.size(),1000*used/max(size_t(1),latency.size()),pct(.5),pct(.95),pct(.99),pct(1));
 printf("decision_methods greedy=%llu paired_search=%llu exact_final=%llu\n",(unsigned long long)methods[0],(unsigned long long)methods[1],(unsigned long long)methods[2]);
}

#endif // HANA3_INFERENCE_ONLY

// ---------- validated v2-style position files ----------
static string trim(string s){auto a=s.find_first_not_of(" \t\r\n");if(a==string::npos)return {};return s.substr(a,s.find_last_not_of(" \t\r\n")-a+1);}
static M parse(const string&s,bool marker=false){
 M m=0;stringstream ss(s);string t;while(ss>>t){int f=-1;for(int i=0;i<7;i++)if(t==N[i])f=i;
  require(f>=0,"unknown card "+t);require(C(m,f)<(marker?1:V[f]),"too many copies of "+t);m+=U(f);}return m;
}
static string show(M m){string s;for(int i=0;i<7;i++)for(int j=0;j<C(m,i);j++)s+=string(s.empty()?"":" ")+N[i];return s;}
static int acts(const string&s){
 int u=0;stringstream ss(s);string t;while(ss>>t){int f=-1;for(int i=0;i<4;i++)if(t==A[i])f=i;
  require(f>=0,"unknown action "+t);require(!(u&(1<<f)),"duplicate action "+t);u|=1<<f;}return u;
}
static double number(const string&s,const string&name,double lo,double hi){
 size_t n=0;double x=stod(s,&n);require(n==s.size()&&isfinite(x)&&x>=lo&&x<=hi,"invalid "+name+": "+s);return x;
}
static uint64_t integer(const string&s,const string&name,uint64_t lo,uint64_t hi){
 require(!s.empty()&&all_of(s.begin(),s.end(),[](char c){return c>='0'&&c<='9';}),"invalid "+name+": "+s);
 size_t n=0;auto x=stoull(s,&n);require(n==s.size()&&x>=lo&&x<=hi,"invalid "+name+": "+s);return x;
}
struct Position{S s{};SearchCfg search;uint64_t seed=1;};
static Position read_position(istream&in){
 const set<string> keys={"hand","my_table","opp_table","my_bank","my_discard","my_used","opp_used","my_markers","opp_markers","offer","seconds","worlds","candidates","adaptive_gap","seed"};
 map<string,string>kv;string line;
 while(getline(in,line)){line=trim(line);if(line.empty()||line[0]=='#')continue;auto e=line.find('=');require(e!=string::npos,"expected key=value: "+line);
  string k=trim(line.substr(0,e));require(keys.count(k),"unknown key "+k);require(!kv.count(k),"duplicate key "+k);kv[k]=trim(line.substr(e+1));}
 Position pos;S&s=pos.s;M mm=parse(kv["my_markers"],true),om=parse(kv["opp_markers"],true);
 for(int i=0;i<7;i++){require(!(C(mm,i)&&C(om,i)),"marker belongs to both players");s.mark[i]=C(mm,i)?1:C(om,i)?-1:0;}
 require(marker_winner(s.mark)<0,"previous round already ended game");
 s.h[0]=parse(kv["hand"]);s.t[0]=parse(kv["my_table"]);s.t[1]=parse(kv["opp_table"]);s.b[0]=parse(kv["my_bank"]);s.x[0]=parse(kv["my_discard"]);
 s.u[0]=acts(kv["my_used"]);s.u[1]=acts(kv["opp_used"]);
 int t=done_actions(s),offer_a=-1;M offer=0,pairA=0;
 if(!kv["offer"].empty()){
  stringstream ss(kv["offer"]);string type,rest;ss>>type;getline(ss,rest);
  if(type=="gift"){offer_a=2;offer=parse(rest);require(cnt(offer)==3,"a gift has 3 cards");}
  else if(type=="comp"){offer_a=3;auto bar=rest.find('|');require(bar!=string::npos,"comp needs two pairs split by |");pairA=parse(rest.substr(0,bar));M pb=parse(rest.substr(bar+1));offer=pairA+pb;require(cnt(pairA)==2&&cnt(pb)==2,"each pair has 2 cards");}
  else throw runtime_error("offer starts with gift or comp");
  require(!(s.u[1]&(1<<offer_a)),"opp has already used offered action; omit it from opp_used");
 }
 require(t<8,"round is over");int cur=offer_a>=0?1:0;s.turn=cur;s.starter=cur^(t&1);s.di=t+1;
 for(int p=0;p<2;p++)require(pc(s.u[p])==t/2+(t%2&&p==s.starter),"action counts inconsistent with alternation");
 require(cnt(s.b[0])==int(s.u[0]&1),"my_bank does not match my_used");require(cnt(s.x[0])==((s.u[0]&2)?2:0),"my_discard does not match my_used");
 for(int p=0;p<2;p++){int q=1-p,expected=2*bool(s.u[p]&4)+bool(s.u[q]&4)+2*bool(s.u[p]&8)+2*bool(s.u[q]&8);
  require(cnt(s.t[p])==expected,"public table counts do not match resolved offers");}
 int draws=pc(s.u[1])+cur,cost=0;for(int a=0;a<4;a++)if(s.u[1]>>a&1)cost+=SIZE[a];
 int opp_hidden=6+draws-cost-cnt(offer);require(opp_hidden>=0&&opp_hidden<=7,"invalid opponent hand size");
 int mydraws=pc(s.u[0])+(cur==0),mycost=0;for(int a=0;a<4;a++)if(s.u[0]>>a&1)mycost+=SIZE[a];
 require(cnt(s.h[0])==6+mydraws-mycost,"hand should have "+to_string(6+mydraws-mycost)+" cards");
 // Placeholders for only hidden card counts; never used as identities by a policy.
 for(int i=0;i<opp_hidden;i++)s.h[1]+=U(i%7);if(s.u[1]&1)s.b[1]=U(0);if(s.u[1]&2)s.x[1]=U(1)+U(2);
 if(offer_a>=0){s.u[1]|=1<<offer_a;s.pending=1;s.off={(uint8_t)offer_a,offer,pairA};}
 auto pool=unseen_pool(s,0);require(pool.size()==size_t(opp_hidden+cnt(s.b[1])+cnt(s.x[1])+8-s.di+1),"inconsistent unseen card count");
 if(kv.count("seconds"))pos.search.secs=number(kv["seconds"],"seconds",0,3600);
 if(kv.count("worlds"))pos.search.worlds=integer(kv["worlds"],"worlds",0,200000);
 if(kv.count("candidates"))pos.search.candidates=integer(kv["candidates"],"candidates",2,168);
 if(kv.count("adaptive_gap"))pos.search.adaptive_gap=number(kv["adaptive_gap"],"adaptive_gap",0,1);
 if(kv.count("seed"))pos.seed=integer(kv["seed"],"seed",0,UINT64_MAX);
 return pos;
}
#ifndef HANA3_INFERENCE_ONLY
// The curated format is a blank-line-delimited collection of native position
// files, with a name (optional) and semicolon-separated preferred legal moves.
// Prefer official Secret/Trade-off/Competition names; accept legacy aliases.
static string tactical_name(const Choices&c,int i){
 if(c.pending)return "take "+show(c.op[i]);
 const auto&m=c.mv[i];const char*names[]={"secret","trade-off","gift","competition"};
 return string(names[m.a])+" "+(m.a==3?show(m.pr)+" | "+show(m.c-m.pr):show(m.c));
}
static int preferred_index(const Choices&c,const string&label){
 stringstream ss(label);string verb,rest;ss>>verb;getline(ss,rest);
 transform(verb.begin(),verb.end(),verb.begin(),[](unsigned char x){return char(tolower(x));});
 if(c.pending){
  require(verb=="take","preferred response must start with take");M cards=parse(rest);
  for(int i=0;i<c.n;i++)if(c.op[i]==cards)return i;
 }else{
  int a=verb=="secret"||verb=="bank"?0:verb=="trade-off"||verb=="discard"?1:verb=="gift"?2:verb=="competition"||verb=="comp"?3:-1;
  require(a>=0,"unknown preferred action "+verb);
  M cards=0,pairA=0;
  if(a==3){
   auto bar=rest.find('|');require(bar!=string::npos,"competition requires two pairs");
   M x=parse(rest.substr(0,bar)),y=parse(rest.substr(bar+1));
   require(cnt(x)==2&&cnt(y)==2,"each preferred pair must have two cards");
   cards=x+y;pairA=min(x,y);
  }else{cards=parse(rest);require(cnt(cards)==SIZE[a],"incorrect preferred card count");}
  for(int i=0;i<c.n;i++){const auto&m=c.mv[i];if(m.a==a&&m.c==cards&&(a!=3||m.pr==pairA))return i;}
 }
 throw runtime_error("preferred move is not legal: "+label);
}
static Tactic make_tactic(const S&s,string name,const string&labels){
 require(!last_decision(s),"final decisions use exact enumeration; not supported for tactical training");
 Choices c(s);require(c.n>1,"tactical position has only one legal choice");
 Tactic t;t.name=std::move(name);t.preferred.resize(c.n,false);
 stringstream list(labels);string label;
 while(getline(list,label,';')){
  label=trim(label);require(!label.empty(),"empty preferred move");
  int i=preferred_index(c,label);require(!t.preferred[i],"duplicate preferred move "+label);t.preferred[i]=true;
 }
 int count=int(std::count(t.preferred.begin(),t.preferred.end(),true));
 require(count>0&&count<c.n,"specify at least one but not all legal moves as preferred");
 for(int i=0;i<c.n;i++){t.names.push_back(tactical_name(c,i));t.branches.push_back(tactic_branches(s,c,i));}
 return t;
}
static vector<Tactic> load_tactics(const string&file){
 ifstream in(file);require(bool(in),"cannot open tactical positions "+file);
 vector<Tactic> out;string line,body,name,preferred;bool hasName=false,hasPreferred=false;
 auto finish=[&](){
  if(body.empty()&&!hasName&&!hasPreferred)return;
  string id=hasName?name:"position "+to_string(out.size()+1);
  try{
   require(!id.empty(),"empty position name");require(hasPreferred&&!preferred.empty(),"missing preferred=...");
   istringstream position(body);auto pos=read_position(position);
   require(pos.search.secs==0&&pos.search.worlds==0,"tactical positions must use zero search");
   out.push_back(make_tactic(pos.s,id,preferred));
  }catch(const exception&e){throw runtime_error(file+" ("+id+"): "+e.what());}
  body.clear();name.clear();preferred.clear();hasName=hasPreferred=false;
 };
 while(getline(in,line)){
  line=trim(line);if(line.empty()){finish();continue;}if(line[0]=='#')continue;
  auto e=line.find('=');require(e!=string::npos,"expected key=value in "+file+": "+line);
  string key=trim(line.substr(0,e)),value=trim(line.substr(e+1));
  if(key=="name"){require(!hasName,"duplicate name in "+file);name=value;hasName=true;}
  else if(key=="preferred"){require(!hasPreferred,"duplicate preferred in "+file);preferred=value;hasPreferred=true;}
  else body+=line+"\n";
 }
 finish();require(!out.empty(),"no tactical positions in "+file);
 require(out.size()<=size_t(numeric_limits<int>::max()),"too many tactical positions");return out;
}
static bool report_tactics(const Net&n,const vector<Tactic>&positions,double margin){
 size_t correct=0,passed=0;
 for(const auto&t:positions){
  auto rank=tactical_rank(n,t);auto [good,bad]=tactical_pair(t,rank);
  bool top=t.preferred[rank[0].idx];double gap=double(good.score)-bad.score;
  bool pass=top&&gap>=margin;correct+=top;passed+=pass;
  auto i=find_if(rank.begin(),rank.end(),[&](const auto&v){return t.preferred[v.idx];});
  printf("%s: top=%s; preferred=%s; rank=%zu/%zu; margin=%+.6f; %s\n",
   t.name.c_str(),t.names[rank[0].idx].c_str(),t.names[good.idx].c_str(),size_t(i-rank.begin()+1),rank.size(),gap,pass?"PASS":"FAIL");
  for(size_t j=0;j<rank.size();j++){const auto&v=rank[j];
   printf("  %3zu %.7f %s%s\n",j+1,v.score,t.names[v.idx].c_str(),t.preferred[v.idx]?" *":"");}
 }
 printf("positions=%zu correct=%zu margin_pass=%zu required_margin=%.6f\n",positions.size(),correct,passed,margin);
 return passed==positions.size();
}
static void tune(const string&file,const vector<Tactic>&positions,uint64_t steps,double lr,double margin){
 auto ck=load_checkpoint(file);uint64_t done=0;
 for(;done<steps;done++){
  Net g{};bool active=false;
  for(const auto&t:positions)active=tactical_gradient(ck.net,t,g,margin)||active;
  if(!active)break;
  adam(ck,g,int(positions.size()),lr);
 }
 if(done)save_checkpoint(file,ck);
 fprintf(stderr,"tactical-only updates=%llu checkpoint_step=%llu learning_rate=%.8g\n",(unsigned long long)done,(unsigned long long)ck.step,lr);
 report_tactics(ck.net,positions,margin);
}

static void solve_file(const char*path,const Net&n){
 ifstream in;istream* input=&cin;if(string(path)!="-"){in.open(path);require(bool(in),"cannot open position file");input=&in;}
 auto pos=read_position(*input);S&s=pos.s;Eval e(n);Choices c(s);auto t=Clock::now();
 auto a=search(s,c,e,pos.search,pos.seed);fprintf(stderr,"method=%s latency_ms=%.3f\n",a.method.c_str(),1000*elapsed(t));
 printf("%-7s %-6s %-6s %-7s choice\n","score","win","loss","samples");
 for(size_t k=0;k<a.ranks.size()&&k<6;k++){auto&v=a.ranks[k];int i=v.idx;
  string name=s.pending?"take "+show(c.op[i]):string(A[c.mv[i].a])+" "+(c.mv[i].a==3?show(c.mv[i].pr)+" | "+show(c.mv[i].c-c.mv[i].pr):show(c.mv[i].c));
  // Preserve v2 numeric columns: samples=0 means win/loss are unavailable.
  printf("%-7.3f %-6.3f %-6.3f %-7ld %s\n",v.score,v.win,v.loss,v.n,name.c_str());}
}

// ---------- regression tests ----------
static S permute_state(S s,const array<int,7>&p){
 auto remap=[&](M a){M b=0;for(int i=0;i<7;i++)b+=C(a,i)*U(p[i]);return b;};
 for(int i=0;i<2;i++){s.h[i]=remap(s.h[i]);s.t[i]=remap(s.t[i]);s.b[i]=remap(s.b[i]);s.x[i]=remap(s.x[i]);}
 int8_t old[7];memcpy(old,s.mark,7);for(int i=0;i<7;i++)s.mark[p[i]]=old[i];
 for(auto&d:s.deck)d=p[d];s.off.c=remap(s.off.c);s.off.pr=remap(s.off.pr);return s;
}
static string position_text(const S&s){
 int p=actor(s),o=1-p;int u[2]={s.u[p],s.u[o]};if(s.pending)u[1]&=~(1<<s.off.a);
 ostringstream out;auto cards=[&](const char*k,M a){out<<k<<'='<<show(a)<<'\n';};
 cards("hand",s.h[p]);cards("my_table",s.t[p]);cards("opp_table",s.t[o]);cards("my_bank",s.b[p]);cards("my_discard",s.x[p]);
 for(int j=0;j<2;j++){out<<(j?"opp_used=":"my_used=");for(int a=0;a<4;a++)if(u[j]&(1<<a))out<<A[a]<<' ';out<<'\n';}
 M my=0,opp=0;for(int i=0;i<7;i++){if(s.mark[i]==(p==0?1:-1))my+=U(i);if(s.mark[i]==(p==0?-1:1))opp+=U(i);}
 cards("my_markers",my);cards("opp_markers",opp);
 if(s.pending){out<<"offer="<<A[s.off.a]<<' ';if(s.off.a==2)out<<show(s.off.c);else out<<show(s.off.pr)<<" | "<<show(s.off.c-s.off.pr);out<<'\n';}
 return out.str();
}
static void selftest(){
 auto check=[](bool b,const char*m){require(b,string("selftest: ")+m);};
 check(!bounds(1,1,2,7,8).secure,"own hand could benefit opponent");
 check(bounds(1,1,1,7,8).secure,"tie retains favor");check(!bounds(1,-1,1,7,8).secure,"opponent retains tie");
 check(bounds(0,1,0,0,0).secure,"zero-card retained tie");check(bounds(-1,-1,1,7,8).lost,"lost on retained tie");
 set<int> keys;for(int v=0;v<2187;v++){int x=v;int8_t m[7];for(auto&q:m){q=x%3-1;x/=3;}for(int s=0;s<2;s++)keys.insert(marker_key(m,s,0));}
 check(keys.size()==1080&&*keys.begin()==0&&*keys.rbegin()==1079,"continuation key coverage");
 bool threw=false;try{parse("2A 2A 2A 2A 2A 2A 2A 2A");}catch(...){threw=true;}check(threw,"packed count overflow rejected");
 Net n=init_net(123);Eval e(n);Rng r(567);long decisions=0,finals=0,world_checks=0;
 for(int g=0;g<1000;g++){
  int8_t mark[7]={};if(g%2){do{for(auto&v:mark)v=r.below(3)-1;}while(marker_winner(mark)>=0);}
  S s;deal(s,g%2,mark,r);
  while(!over(s)){
   int p=actor(s);Choices c(s);Obs a,b;observe(s,p,a);
   auto pool=unseen_pool(s,p);S w=world(s,p,r);observe(w,p,b);check(!memcmp(a.x,b.x,sizeof a.x),"hidden-world observation invariance");world_checks++;
   array<int,7> perm{0,1,2,3,4,5,6};do{
    for(int j=0;j<2;j++){array<int,7> q=perm;if(j)swap(q[3],q[4]);S z=permute_state(s,q);observe(z,p,b);check(!memcmp(a.x,b.x,sizeof a.x),"suit symmetry");}
   }while(next_permutation(perm.begin(),perm.begin()+3));
   // Round-trip from v2-style input, including pending offers and alternating starts.
   istringstream in(position_text(s));auto pos=read_position(in);observe(pos.s,0,b);check(!memcmp(a.x,b.x,sizeof a.x),"position round trip");
   if(!last_decision(s)&&g<8){
    for(int i=0;i<c.n;i++){
     float value=2.f;for(const auto&ob:tactic_branches(s,c,i))value=min(value,forward(n,ob.x));
     check(value==prior(s,c,i,e),"tactical branches match greedy scores");
    }
   }
   if(last_decision(s)){
    auto exact=exact_last(s,c,e),again=exact_last(w,c,e);check(exact.ranks.size()==again.ranks.size(),"exact size");
    for(size_t i=0;i<exact.ranks.size();i++){
     auto v=exact.ranks[i],u=again.ranks[i];check(v.idx==u.idx&&abs(v.score-u.score)<1e-10,"exact final hidden invariance");
     // For a resolved final choice, independent marginal expectation equals enumeration.
     if(c.pending||c.mv[v.idx].a<2){S z=w;c.apply(z,v.idx);auto t=e.terminal(z,p);
      check(abs(t.score-v.score)<1e-7&&abs(t.win-v.win)<1e-7&&abs(t.loss-v.loss)<1e-7,"exact enumeration agrees with marginal");}
    }finals++;
   }
   int i=random_choice(c,r);check(i>=0&&i<c.n,"random legal choice");Obs expected;bool resolved=resolved_afterstate(s,c,i,expected);c.apply(s,i);decisions++;
   if(resolved){S z=s;if(!over(z))z.h[z.turn]-=U(z.deck[z.di-1]);observe(z,p,b);check(!memcmp(expected.x,b.x,sizeof b.x),"teacher afterstate timing");}
   M all=s.h[0]+s.h[1]+s.t[0]+s.t[1]+s.b[0]+s.b[1]+s.x[0]+s.x[1]+(s.pending?s.off.c:0);
   for(int j=s.di;j<8;j++)all+=U(s.deck[j]);check(cnt(all)==20,"card conservation");for(int j=0;j<7;j++)check(C(all,j)<=V[j],"suit conservation");
  }for(int p=0;p<2;p++)check(cnt(s.t[p])+cnt(s.b[p])==8&&cnt(s.x[p])==2&&!cnt(s.h[p]),"round allocation totals");
 }
 // A legal early position and a fixed-world search must produce deterministic rankings.
 S s{};int8_t m[7]={};deal(s,0,m,r);Choices c(s);SearchCfg cfg;cfg.worlds=3;cfg.candidates=8;
 Eval e1(n),e2(n);auto a=search(s,c,e1,cfg,123),b=search(s,c,e2,cfg,123);
 check(a.method=="paired-search"&&a.ranks.size()==b.ranks.size(),"fixed search works");
 for(size_t i=0;i<a.ranks.size();i++)check(a.ranks[i].idx==b.ranks[i].idx&&a.ranks[i].score==b.ranks[i].score,"fixed search reproducibility");
 printf("selftest PASS: 1000 rounds, %ld decisions, %ld hidden-world checks, %ld exact final decisions, all 12 suit permutations per decision, position round-trips, 1080 continuation keys\n",decisions,world_checks,finals);
}
static void help(){
 puts("Hanamikoji v3 (v2 weights are incompatible)\n"
  "  hana3 train FILE SECONDS [--threads N] [--seed N] [--games N]\n"
  "       [--teacher-worlds N] [--teacher-rate P] [--teacher-candidates N] [--teacher-weight P] [--epsilon P]\n"
  "       [--positions PATH] [--position-rate P] [--position-margin P] [--learning-rate LR]\n"
  "       SECONDS=0 requires --games; defaults to up to 4 workers. FILE is a full checkpoint.\n"
  "  hana3 tune FILE POSITIONS [--steps N] [--learning-rate LR] [--position-margin P]\n"
  "       Tactical-only experiment; stops when all margins pass or the update limit is reached.\n"
  "  hana3 tactics FILE POSITIONS [--position-margin P] [--require-all]\n"
  "  hana3 arena FILE GAMES MSEC [seed] [--opponent FILE | --random]\n"
  "       [--worlds N] [--candidates N] [--adaptive-gap P] [--csv FILE]\n"
  "       MSEC=0: greedy + exact final; --worlds enables fixed-world search (or caps timed search).\n"
  "  hana3 position.txt|- [FILE]  (default checkpoint: net3.bin beside program)\n"
  "       position keys: original v2 keys plus worlds, candidates, adaptive_gap, seed.\n"
  "       seconds=0 or omitted: greedy + exact final. Positive seconds: optional paired search.\n"
  "  hana3 selftest\n"
  "  hana3 help");
}
int main(int argc,char**argv){
 try{
  if(argc<2){help();return 1;}string cmd=argv[1];if(cmd=="help"||cmd=="--help"){help();return 0;}
  if(cmd=="selftest"){require(argc==2,"selftest takes no arguments");selftest();return 0;}
  auto next=[&](int&i){require(i+1<argc,string("missing value for ")+argv[i]);return string(argv[++i]);};
  if(cmd=="train"){
   require(argc>=4,"train FILE SECONDS");TrainCfg c;c.secs=number(argv[3],"seconds",0,1e9);c.threads=min(4u,max(1u,thread::hardware_concurrency()));c.position_rate=-1;
   for(int i=4;i<argc;i++){string k=argv[i];
    if(k=="--threads")c.threads=integer(next(i),k,1,256);else if(k=="--seed")c.seed=integer(next(i),k,0,UINT64_MAX);
    else if(k=="--games")c.games=integer(next(i),k,1,UINT64_MAX);else if(k=="--teacher-worlds")c.teacher_worlds=integer(next(i),k,0,200000);
    else if(k=="--teacher-candidates")c.teacher_candidates=integer(next(i),k,2,168);else if(k=="--teacher-rate")c.teacher_rate=number(next(i),k,0,1);
    else if(k=="--teacher-weight")c.teacher_weight=number(next(i),k,0,1);else if(k=="--epsilon")c.epsilon=number(next(i),k,0,1);
    else if(k=="--positions")c.positions=next(i);else if(k=="--position-rate")c.position_rate=number(next(i),k,0,1);
    else if(k=="--position-margin")c.position_margin=number(next(i),k,1e-6,.5);else if(k=="--learning-rate")c.learning_rate=number(next(i),k,1e-12,1);
    else throw runtime_error("unknown argument "+k);}
   if(c.position_rate<0)c.position_rate=c.positions.empty()?0:.01;
   require(c.position_rate==0||!c.positions.empty(),"--position-rate requires --positions");
   require(c.secs>0||c.games,"supply positive seconds or --games");train(argv[2],c);return 0;
  }
  if(cmd=="tune"||cmd=="tactics"){
   require(argc>=4,cmd+" FILE POSITIONS");double margin=.02,lr=.0001;uint64_t steps=100;bool strict=false;
   for(int i=4;i<argc;i++){string k=argv[i];
    if(k=="--position-margin")margin=number(next(i),k,1e-6,.5);
    else if(cmd=="tune"&&k=="--steps")steps=integer(next(i),k,1,1000000000);
    else if(cmd=="tune"&&k=="--learning-rate")lr=number(next(i),k,1e-12,1);
    else if(cmd=="tactics"&&k=="--require-all")strict=true;
    else throw runtime_error("unknown argument "+k);}
   auto positions=load_tactics(argv[3]);
   if(cmd=="tune"){tune(argv[2],positions,steps,lr,margin);return 0;}
   auto ck=load_checkpoint(argv[2]);bool passed=report_tactics(ck.net,positions,margin);return strict&&!passed?2:0;
  }
  if(cmd=="arena"){
   require(argc>=5,"arena FILE GAMES MSEC [seed]");ArenaCfg c;c.games=integer(argv[3],"games",1,10000000);c.search.secs=number(argv[4],"msec",0,3600000)/1000;
   int i=5;if(i<argc&&string(argv[i]).rfind("--",0)!=0)c.seed=integer(argv[i++],"seed",0,UINT64_MAX);
   for(;i<argc;i++){string k=argv[i];if(k=="--opponent")c.opponent=next(i);else if(k=="--random")c.random=true;
    else if(k=="--worlds")c.search.worlds=integer(next(i),k,0,200000);else if(k=="--candidates")c.search.candidates=integer(next(i),k,2,168);
    else if(k=="--adaptive-gap")c.search.adaptive_gap=number(next(i),k,0,1);else if(k=="--csv")c.csv=next(i);else throw runtime_error("unknown argument "+k);}
   require(!c.random||c.opponent.empty(),"choose --opponent OR --random");auto ck=load_checkpoint(argv[2]);Net opp=c.opponent.empty()?ck.net:load_checkpoint(c.opponent).net;arena(ck.net,opp,c);return 0;
  }
  require(argc<=3,"position.txt [FILE]");string file=argc==3?argv[2]:(filesystem::path(argv[0]).parent_path()/"net3.bin").string();
  auto ck=load_checkpoint(file);solve_file(argv[1],ck.net);return 0;
 }catch(const exception&e){fprintf(stderr,"error: %s\n",e.what());return 1;}
}

#endif // HANA3_INFERENCE_ONLY
