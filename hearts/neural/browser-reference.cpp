// Native inference reference for either schema: reads the inference payload on stdin.
#include "net.hpp"
#include "v2/net.hpp"
#include <cstring>
#include <iomanip>
#include <iostream>
#include <type_traits>
using namespace hearts;
static uint64_t get(int n){uint64_t x=0;for(int i=0;i<n;++i){int c=std::cin.get();require(c!=EOF,"truncated weights");x|=uint64_t(c)<<(8*i);}return x;}
template<class N> static N read_weights(){
    if constexpr(std::is_same_v<N,neural::Net>){for(uint32_t x:{1,neural::SCHEMA,neural::INPUT,neural::H1,neural::H2,neural::OUTPUT,neural::NP})require(get(4)==x,"wrong weight schema");}
    else {for(uint32_t x:{1,neural2::SCHEMA,neural2::INPUT,neural2::H1,neural2::H2,neural2::OUTPUT,neural2::NP})require(get(4)==x,"wrong weight schema");}
    for(int i=0;i<3;++i)get(8);
    N n;for(float& x:n.w){uint32_t bits=get(4);std::memcpy(&x,&bits,4);require(std::isfinite(x),"nonfinite weight");}
    require(std::cin.peek()==EOF,"extra weight data");return n;
}
template<class A> static void arr(const A& a,int n){std::cout<<'[';for(int i=0;i<n;++i){if(i)std::cout<<',';std::cout<<a[i];}std::cout<<']';}
static void features(const neural::Features& f){std::cout<<",\"features\":[";for(int i=0;i<f.n;++i){if(i)std::cout<<',';std::cout<<'['<<f.data[i].index<<','<<f.data[i].value<<']';}std::cout<<']';}
static void features(const neural2::Features& f){features(f.state);std::cout<<",\"cardFeatures\":[";bool comma=false;for(Mask m=f.legal_mask;m;m&=m-1){int c=first(m);if(comma)std::cout<<',';comma=true;std::cout<<'['<<c<<',';arr(f.card[c],neural2::AF);std::cout<<']';}std::cout<<']';}
template<class N> static void replay(const N& net){
    Rng d(20270105),r(51);std::cout<<std::setprecision(std::numeric_limits<float>::max_digits10);
    for(int m=0;m<12;++m){Game g;std::cout<<"{\"match\":"<<m<<"}\n";
        while(g.phase()!=Phase::End){require(g.round()<1000,"match runaway");auto deck=deal(d);g.start(deck);std::cout<<"{\"deck\":";arr(deck,52);std::cout<<"}\n";
            while(g.actor()>=0){auto o=g.observe(g.actor());Mask lm=legal(o);auto f=[&]{if constexpr(std::is_same_v<N,neural::Net>)return neural::encode(o);else return neural2::encode(o);}();auto a=forward(net,f);int pick=choose(net,o),c=m%3==0?pick:m%3==1?heuristic(o):random_card(o,r);
                std::cout<<"{\"actor\":"<<g.actor()<<",\"card\":"<<c<<",\"pick\":"<<pick;features(f);
                std::cout<<",\"scores\":[";bool comma=false;for(Mask x=lm;x;x&=x-1){int k=first(x);float z=logit(net,a,k);require(std::isfinite(z),"nonfinite logit");if(comma)std::cout<<',';comma=true;std::cout<<'['<<k<<','<<z<<']';}std::cout<<"]}\n";g.act(c);
            }
            std::cout<<"{\"totals\":";arr(g.scores(),4);std::cout<<",\"winners\":"<<g.winner_mask()<<"}\n";
        }
    }
}
int main(){try{
    char magic[8];std::cin.read(magic,8);require(bool(std::cin),"bad weights magic");
    if(std::memcmp(magic,"HEARTSW1",8)==0)replay(read_weights<neural::Net>());
    else if(std::memcmp(magic,"HEARTSW2",8)==0)replay(read_weights<neural2::Net>());
    else throw std::logic_error("bad weights magic");
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
