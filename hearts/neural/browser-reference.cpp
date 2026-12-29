// Native inference reference: reads raw HEARTSW1 payload on stdin, emits seeded replay JSONL.
#include "net.hpp"
#include <cstring>
#include <iomanip>
#include <iostream>
using namespace hearts;
using namespace hearts::neural;
static uint64_t get(int n){uint64_t x=0;for(int i=0;i<n;++i){int c=std::cin.get();require(c!=EOF,"truncated weights");x|=uint64_t(c)<<(8*i);}return x;}
static Net read_weights(){
    char magic[8];std::cin.read(magic,8);require(bool(std::cin)&&std::memcmp(magic,"HEARTSW1",8)==0,"bad weights magic");
    for(uint32_t x:{1,SCHEMA,INPUT,H1,H2,OUTPUT,NP})require(get(4)==x,"wrong weight schema");
    for(int i=0;i<3;++i)get(8);
    Net n;for(float& x:n.w){uint32_t bits=get(4);std::memcpy(&x,&bits,4);require(std::isfinite(x),"nonfinite weight");}
    require(std::cin.peek()==EOF,"extra weight data");return n;
}
template<class A> static void arr(const A& a,int n){std::cout<<'[';for(int i=0;i<n;++i){if(i)std::cout<<',';std::cout<<a[i];}std::cout<<']';}
int main(){try{
    auto net=read_weights();Rng d(20270105),r(51);std::cout<<std::setprecision(std::numeric_limits<float>::max_digits10);
    // Replay policies deliberately vary, covering pass/hold, leading/following and discard.
    for(int m=0;m<12;++m){Game g;std::cout<<"{\"match\":"<<m<<"}\n";
        while(g.phase()!=Phase::End){require(g.round()<1000,"match runaway");auto deck=deal(d);g.start(deck);std::cout<<"{\"deck\":";arr(deck,52);std::cout<<"}\n";
            while(g.actor()>=0){auto o=g.observe(g.actor());auto f=encode(o);auto a=forward(net,f);Mask lm=legal(o);int pick=choose(net,o),c=m%3==0?pick:m%3==1?heuristic(o):random_card(o,r);
                std::cout<<"{\"actor\":"<<g.actor()<<",\"card\":"<<c<<",\"pick\":"<<pick<<",\"features\":[";
                for(int i=0;i<f.n;++i){if(i)std::cout<<',';std::cout<<'['<<f.data[i].index<<','<<f.data[i].value<<']';}
                std::cout<<"],\"scores\":[";bool comma=false;for(Mask x=lm;x;x&=x-1){int k=first(x);float z=logit(net,a,k);require(std::isfinite(z),"nonfinite logit");if(comma)std::cout<<',';comma=true;std::cout<<'['<<k<<','<<z<<']';}std::cout<<"]}\n";g.act(c);
            }
            std::cout<<"{\"totals\":";arr(g.scores(),4);std::cout<<",\"winners\":"<<g.winner_mask()<<"}\n";
        }
    }
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
