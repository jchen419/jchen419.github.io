#pragma once
#include "../hearts.hpp"
#include <cmath>
#include <limits>
namespace hearts::neural {
// Schema 1: binary card planes, then seat-relative scalars and one-hots.
// No network or policy ever accepts a Game or an opponent controller ID.
constexpr int INPUT=725, H1=128, H2=64, OUTPUT=52, SCHEMA=1;
constexpr int W1=0,B1=W1+INPUT*H1,W2=B1+H1,B2=W2+H1*H2,W3=B2+H2,B3=W3+H2*OUTPUT,NP=B3+OUTPUT;
struct Feature {uint16_t index;float value;};
struct Features {
    std::array<Feature,INPUT> data{};int n=0,k=0;
    void add(float v){if(v!=0)data[n++]={uint16_t(k),v};++k;}
    void mask(Mask m){for(;m;m&=m-1)data[n++]={uint16_t(k+first(m)),1};k+=52;}
};
inline Features encode(const Observation& o){
    require(o.actor==0&&(o.phase==Phase::Pass||o.phase==Phase::Play),"encode needs acting observation");
    Features f;
    f.mask(o.hand);f.mask(o.selected);f.mask(o.sent);f.mask(o.received);
    for(auto m:o.played)f.mask(m);
    std::array<Mask,4> trick{};for(int i=0;i<o.n;++i)trick[(o.leader+i)%4]=bit(o.trick[i]);
    for(auto m:trick)f.mask(m);
    f.mask(legal(o));
    for(int x:o.scores)f.add(x/100.f);
    for(int x:o.captured)f.add(x/26.f);
    for(int x:o.sizes)f.add(x/13.f);
    for(auto m:o.voids)for(int s=0;s<4;++s)f.add(bool(m&(1u<<s)));
    for(int i=0;i<4;++i)f.add(o.direction==i);
    f.add(o.phase==Phase::Pass);f.add(o.phase==Phase::Play);
    for(int i=0;i<4;++i)f.add(o.leader==i);
    for(int i=0;i<4;++i)f.add(o.n==i);
    f.add(o.broken);f.add(o.tricks/13.f);
    for(int s=0;s<4;++s)f.add(count(o.hand&suit_mask(s))/13.f);
    int pts=0;for(int i=0;i<o.n;++i)pts+=penalty(o.trick[i]);f.add(pts/26.f);
    require(f.k==INPUT,"feature schema mismatch");return f;
}
struct Net {std::array<float,NP> w{};};
struct Activations {std::array<float,H1> a{};std::array<float,H2> b{};};
inline float activation(float x){return x>0?x:.01f*x;}
inline float slope(float x){return x>0?1.f:.01f;}
inline float sigmoid(float x){return x>=0?1.f/(1.f+std::exp(-x)):std::exp(x)/(1.f+std::exp(x));}
inline float unit(Rng& r){return float(r.gen()>>40)/16777216.f;}
inline Net init(uint64_t seed){
    Net n;Rng r(seed);
    auto layer=[&](int start,int fanin,int fanout){float a=std::sqrt(6.f/fanin);for(int i=0;i<fanin*fanout;++i)n.w[start+i]=a*(2*unit(r)-1);};
    layer(W1,INPUT,H1);layer(W2,H1,H2);layer(W3,H2,OUTPUT);
    for(int c=0;c<OUTPUT;++c)n.w[B3+c]=-1.0986123f; // initial prior near 25%
    return n;
}
inline Activations forward(const Net& n,const Features& f){
    Activations a;const auto* w=n.w.data();
    std::copy_n(w+B1,H1,a.a.begin());std::copy_n(w+B2,H2,a.b.begin());
    for(int k=0;k<f.n;++k){auto x=f.data[k];const float* row=w+W1+x.index*H1;for(int j=0;j<H1;++j)a.a[j]+=x.value*row[j];}
    for(float& x:a.a)x=activation(x);
    for(int i=0;i<H1;++i){const float* row=w+W2+i*H2;for(int j=0;j<H2;++j)a.b[j]+=a.a[i]*row[j];}
    for(float& x:a.b)x=activation(x);
    return a;
}
// Output rows are card-major so scoring a legal subset and updating one action are cheap.
inline float logit(const Net& n,const Activations& a,int c){float z=n.w[B3+c];const float* row=n.w.data()+W3+c*H2;for(int j=0;j<H2;++j)z+=a.b[j]*row[j];return z;}
inline int greedy(const Net& n,const Activations& a,Mask m){
    require(m!=0,"no legal action");int best=-1;float v=-std::numeric_limits<float>::infinity();
    for(;m;m&=m-1){int c=first(m);float z=logit(n,a,c);if(z>v){v=z;best=c;}}require(best>=0,"nonfinite network");return best;
}
inline int choose(const Net& n,const Observation& o){Mask m=legal(o);require(m!=0,"no legal action");if(count(m)==1)return first(m);return greedy(n,forward(n,encode(o)),m);}
// Accumulate selected output-logit gradients, then backpropagate hidden layers once.
inline void backward_logits(const Net& n,const Features& f,const Activations& a,Mask m,const std::array<float,OUTPUT>& errors,Net& g){
    std::array<float,H2> d2{};std::array<float,H1> d1{};
    for(;m;m&=m-1){int c=first(m);float e=errors[c];g.w[B3+c]+=e;
        for(int j=0;j<H2;++j){g.w[W3+c*H2+j]+=e*a.b[j];d2[j]+=e*n.w[W3+c*H2+j];}}
    for(int j=0;j<H2;++j){d2[j]*=slope(a.b[j]);g.w[B2+j]+=d2[j];}
    for(int i=0;i<H1;++i){float d=0;const float* w=n.w.data()+W2+i*H2;float* grad=g.w.data()+W2+i*H2;for(int j=0;j<H2;++j){grad[j]+=a.a[i]*d2[j];d+=w[j]*d2[j];}d1[i]=d*slope(a.a[i]);g.w[B1+i]+=d1[i];}
    for(int k=0;k<f.n;++k){auto x=f.data[k];float* row=g.w.data()+W1+x.index*H1;for(int i=0;i<H1;++i)row[i]+=x.value*d1[i];}
}
// BCE for one selected action, optionally with masked heuristic-imitation loss.
inline void backward(const Net& n,const Features& f,const Activations& a,int c,float target,Net& g,Mask legal_mask=0,int teacher=-1,float imitation=0){
    std::array<float,OUTPUT> errors{};errors[c]=sigmoid(logit(n,a,c))-target;Mask active=bit(c);
    if(imitation>0){require(teacher>=0&&(legal_mask&bit(teacher)),"illegal teacher action");
        std::array<float,OUTPUT> z{};float maxz=-std::numeric_limits<float>::infinity();
        for(Mask m=legal_mask;m;m&=m-1){int i=first(m);z[i]=logit(n,a,i);maxz=std::max(maxz,z[i]);}
        float sum=0;for(Mask m=legal_mask;m;m&=m-1){int i=first(m);z[i]=std::exp(z[i]-maxz);sum+=z[i];}
        for(Mask m=legal_mask;m;m&=m-1){int i=first(m);errors[i]+=imitation*(z[i]/sum-float(i==teacher));}active|=legal_mask;
    }
    backward_logits(n,f,a,active,errors,g);
}
} // namespace hearts::neural
