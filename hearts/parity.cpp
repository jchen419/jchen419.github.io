// Emit native observations and actions as JSON Lines for test.cjs.
#include "hearts.hpp"
#include <iostream>
using namespace hearts;
static const char* phase(Phase p){switch(p){case Phase::Between:return "between";case Phase::Pass:return "pass";case Phase::Play:return "play";case Phase::End:return "end";}return "?";}
template<class A> void arr(const A& a,int n){std::cout<<'[';for(int i=0;i<n;++i){if(i)std::cout<<',';std::cout<<a[i];}std::cout<<']';}
void mask(Mask m){std::cout<<'[';bool comma=false;for(;m;m&=m-1){if(comma)std::cout<<',';std::cout<<first(m);comma=true;}std::cout<<']';}
void obs(const Observation& o){
    std::cout<<"{\"phase\":\""<<phase(o.phase)<<"\",\"round\":"<<o.round<<",\"direction\":"<<o.direction<<",\"actor\":"<<o.actor<<",\"leader\":"<<o.leader<<",\"tricks\":"<<o.tricks<<",\"n\":"<<o.n<<",\"broken\":"<<(o.broken?"true":"false");
    std::cout<<",\"hand\":";mask(o.hand);std::cout<<",\"selected\":";mask(o.selected);std::cout<<",\"sent\":";mask(o.sent);std::cout<<",\"received\":";mask(o.received);
    std::cout<<",\"scores\":";arr(o.scores,4);std::cout<<",\"captured\":";arr(o.captured,4);std::cout<<",\"sizes\":";arr(o.sizes,4);
    std::cout<<",\"played\":[";for(int p=0;p<4;++p){if(p)std::cout<<',';mask(o.played[p]);}std::cout<<"],\"voids\":";arr(o.voids,4);std::cout<<",\"trick\":";arr(o.trick,o.n);
    std::cout<<",\"history\":";arr(o.history,o.history_size);std::cout<<",\"seats\":";arr(o.seats,o.history_size);std::cout<<'}';
}
int main(){Rng d(20261229),r(51);for(int m=0;m<24;++m){Game g;std::cout<<"{\"match\":"<<m<<"}\n";while(g.phase()!=Phase::End){auto deck=deal(d);g.start(deck);std::cout<<"{\"deck\":";arr(deck,52);std::cout<<"}\n";
    while(g.actor()>=0){auto o=g.observe(g.actor());int h=heuristic(o),c=m%2?h:random_card(o,r);std::cout<<"{\"actor\":"<<g.actor()<<",\"legal\":";mask(legal(o));std::cout<<",\"heuristic\":"<<h<<",\"card\":"<<c<<",\"views\":[";for(int p=0;p<4;++p){if(p)std::cout<<',';obs(g.observe(p));}std::cout<<"]}\n";g.act(c);}
    std::cout<<"{\"scores\":";arr(g.scores(),4);std::cout<<",\"raw\":";arr(g.raw(),4);std::cout<<",\"winners\":"<<g.winner_mask()<<"}\n";
}}}
