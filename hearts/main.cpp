#include "hearts.hpp"
#include <chrono>
#include <iostream>
#include <string>
using namespace hearts;
static void check(bool b,const char* msg){require(b,msg);}
static Deck ordered(){Deck d{};for(int i=0;i<52;++i)d[i]=i;return d;}
static void tests(){
    check(settle({90,50,80,60},{26,0,0,0})==Scores{64,50,80,60},"losing moon subtracts");
    check(settle({10,75,80,60},{26,0,0,0})==Scores{10,101,106,86},"winning moon adds");
    check(settle({70,10,20,30},{26,0,0,0})==Scores{70,36,46,56},"nonterminal moon adds even behind");
    check(settle({76,50,50,80},{26,0,0,0})==Scores{76,76,76,106},"shared winning moon adds");
    check(winners({76,76,76,106})==7&&winners({0,1,2,99})==0,"full tied victory mask");
    check(settle({99,0,1,2},{0,13,10,3})==Scores{99,13,11,5},"ordinary scoring");
    for(int a=0;a<100;++a)for(int b=0;b<100;++b){Scores x{a,b,99,20};auto y=settle(x,{26,0,0,0});check(y[0]>=0&&(!finished(y)||lowest(y,0)),"moon safety");}
    Observation o;o.phase=Phase::Play;o.actor=0;o.hand=bit(0)|bit(QS)|bit(39);
    check(legal(o)==bit(0),"forced opening");o.n=1;o.trick[0]=0;o.hand=bit(1)|bit(13)|bit(QS);check(legal(o)==bit(1),"follow suit");
    o.hand=bit(13)|bit(QS)|bit(39);check(legal(o)==bit(13),"first-trick safe discard");o.hand=bit(QS)|bit(39);check(legal(o)==o.hand,"first-trick forced points");
    o.tricks=1;o.n=0;check(legal(o)==bit(QS),"unbroken hearts and queen");o.hand=bit(39)|bit(40);check(legal(o)==o.hand,"only hearts");o.broken=true;o.hand|=bit(QS);check(legal(o)==o.hand,"broken hearts");
    check(winning_index({2,51,12,38},4)==2,"led suit determines winner");
    Game g;g.start(ordered());auto p0=g.observe(0);auto p1=g.observe(1);check(p0.direction==1&&p0.actor==0&&p1.actor==3,"pass rotation and relative seats");
    bool rejected=false;try{g.act(first(p1.hand));}catch(const std::logic_error&){rejected=true;}check(rejected&&g.observe(0).hand==p0.hand,"illegal card rejected");
    std::array<Mask,4> orig{},pass{};for(int p=0;p<4;++p)orig[p]=g.observe(p).hand;
    for(int p=0;p<4;++p)for(int j=0;j<3;++j){int c=first(legal(g.observe(p)));pass[p]|=bit(c);g.act(c);if(p!=3||j!=2){for(int q=0;q<4;++q)check(g.observe(q).hand==orig[q]&&g.observe(q).received==0,"exchange must be simultaneous");}}
    for(int p=0;p<4;++p){auto v=g.observe(p);check(v.sent==pass[p]&&v.received==pass[(p+3)%4]&&v.hand==((orig[p]&~pass[p])|v.received),"left exchange");}
    check(g.actor()==1&&legal(g.observe(1))==bit(0),"2C holder after passing");
    Deck d=ordered(),e=d;std::swap(e[1],e[2]);Game x,y;x.start(d);y.start(e);auto a=x.observe(0),b=y.observe(0);
    Rng ra(10),rb(10);check(a.hand==b.hand&&a.played==b.played&&a.sizes==b.sizes&&a.selected==b.selected&&a.received==b.received&&legal(a)==legal(b)&&heuristic(a)==heuristic(b)&&random_card(a,ra)==random_card(b,rb),"hidden deals must not affect policy");
    // Reach the hold round, then arrange a legal first-trick forced queen discard.
    Game fixture;Rng fr(7);for(int k=0;k<3;++k){fixture.start(deal(fr));while(fixture.actor()>=0)fixture.act(random_card(fixture.observe(fixture.actor()),fr));}
    Deck fd{};std::array<Mask,4> fh={suit_mask(C),(suit_mask(H)&~bit(51))|bit(QS),suit_mask(D),(suit_mask(S)&~bit(QS))|bit(51)};
    for(int p=0;p<4;++p){int j=0;for(Mask t=fh[p];t;t&=t-1){fd[4*j+p]=first(t);++j;}}
    fixture.start(fd);check(fixture.observe(0).direction==0&&fixture.actor()==0,"hold round");fixture.act(0);
    check(legal(fixture.observe(1))==fh[1],"forced point discard with queen");fixture.act(QS);
    check(!fixture.observe(2).broken&&fixture.observe(2).voids[3]==1,"queen does not break hearts; public void");fixture.act(13);fixture.act(26);
    check(fixture.actor()==0&&fixture.raw()[0]==13,"queen trick scoring");fixture.act(1);fixture.act(39);check(fixture.observe(2).broken,"heart breaks hearts");
    Rng r(20261229);int rounds=0,matches=0;
    for(int k=0;k<200;++k){Game m;while(m.phase()!=Phase::End){check(m.round()<1000,"match runaway");m.start(deal(r));constexpr int dir[]={1,3,2,0};check(m.observe(0).direction==dir[m.round()%4],"pass cycle");
        int actions=0;while(m.phase()==Phase::Pass||m.phase()==Phase::Play){auto v=m.observe(m.actor());int c=k%2?heuristic(v):random_card(v,r);check(legal(v)&bit(c),"bot legality");m.act(c);check(++actions<=64,"round action limit");
            Mask seen=0;for(int p=0;p<4;++p){auto q=m.observe(p);check(!(seen&q.hand),"duplicate hand card");seen|=q.hand;}
            auto q=m.observe(0);for(Mask played:q.played){check(!(seen&played),"duplicate played card");seen|=played;}check(seen==ALL,"card conservation");
        }
        auto q=m.observe(0);check(actions==(q.direction?64:52)&&q.history_size==52&&q.tricks==13,"round length");int sum=0;for(int z:m.raw())sum+=z;check(sum==26,"point conservation");for(int z:m.scores())check(z>=0,"nonnegative scores");++rounds;
    }check(m.winner_mask()!=0,"match winner");++matches;}
    std::cout<<"selftest OK: "<<matches<<" matches, "<<rounds<<" complete rounds\n";
}
static void arena(int blocks,uint64_t seed,const std::string& mode){
    check(blocks>0&&blocks<=10000000,"invalid block count");check(mode=="hr"||mode=="rr"||mode=="hh","mode must be hr, rr or hh");
    int wins=0,sole=0,shared=0;std::array<int,4> seat_wins{};long long score=0,rank_sum=0,rounds=0,decisions=0;
    auto t=std::chrono::steady_clock::now();
    for(int b=0;b<blocks;++b)for(int me=0;me<4;++me){Game g;Rng deals(seed+b);std::array<Rng,4> rng={Rng(seed+1000003ULL*b+1),Rng(seed+1000003ULL*b+2),Rng(seed+1000003ULL*b+3),Rng(seed+1000003ULL*b+4)};
        while(g.phase()!=Phase::End){check(g.round()<1000,"match runaway");g.start(deal(deals));++rounds;
            while(g.phase()==Phase::Pass||g.phase()==Phase::Play){int p=g.actor();auto o=g.observe(p);bool h=mode=="hh"||(mode=="hr"&&p==me);g.act(h?heuristic(o):random_card(o,rng[p]));++decisions;}}
        unsigned w=g.winner_mask();if(w&(1u<<me)){++wins;++seat_wins[me];if(count(w)==1)++sole;else ++shared;}
        int s=g.scores()[me];score+=s;int rank=1;for(int q:g.scores())rank+=q<s;rank_sum+=rank;
    }
    double n=4.0*blocks,secs=std::chrono::duration<double>(std::chrono::steady_clock::now()-t).count();
    std::cout<<"mode="<<mode<<" seed="<<seed<<" matches="<<int(n)<<" rounds="<<rounds<<" decisions="<<decisions<<" seconds="<<secs<<"\nwin_rate="<<wins/n<<" sole="<<sole/n<<" shared="<<shared/n<<" mean_score="<<score/n<<" mean_rank="<<rank_sum/n<<"\nseat_wins=";for(int w:seat_wins)std::cout<<' '<<w;std::cout<<'\n';
}
int main(int argc,char**argv){try{
    std::string cmd=argc>1?argv[1]:"selftest";
    if(cmd=="selftest"&&argc<=2)tests();else if(cmd=="arena"&&argc<=5)arena(argc>2?std::stoi(argv[2]):250,argc>3?std::stoull(argv[3]):20261229,argc>4?argv[4]:"hr");else{std::cerr<<"usage: hearts selftest | arena [blocks] [seed] [hr|rr|hh]\n";return 2;}
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
