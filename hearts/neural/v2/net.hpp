#pragma once
#include "../net.hpp"
namespace hearts::neural2 {
// Schema 2: unchanged seat-relative global features, smaller state trunk,
// and a nonlinear shared scorer conditioned on each legal card.
constexpr int INPUT=725,H1=64,H2=32,OUTPUT=52,SCHEMA=2,AF=40,AH=24;
constexpr int W1=0,B1=INPUT*H1,W2=B1+H1,B2=W2+H1*H2,WC=B2+H2,WA=WC+H2*AH,BH=WA+AF*AH,WO=BH+AH,BO=WO+AH,NP=BO+1;
using neural::activation;using neural::slope;using neural::sigmoid;using neural::unit;
using CardFeatures=std::array<float,AF>;
struct Features {neural::Features state;Mask legal_mask=0;std::array<CardFeatures,OUTPUT> card{};};
inline Features encode(const Observation& o){
    Features f;f.state=neural::encode(o);f.legal_mask=legal(o);
    Mask played=0;for(Mask m:o.played)played|=m;
    const Mask own=o.hand&~o.selected,outside=ALL&~(o.hand|played),sent=outside&o.sent;
    const bool play=o.phase==Phase::Play;
    const int lead=o.n?suit(o.trick[0]):-1,high=o.n?rank(o.trick[winning_index(o.trick,o.n)]):0;
    int pts=0;for(int i=0;i<o.n;++i)pts+=penalty(o.trick[i]);
    for(Mask m=f.legal_mask;m;m&=m-1){
        const int c=first(m),s=suit(c),r=rank(c);const Mask sm=suit_mask(s),lo=sm&(bit(c)-1),hi=sm&~(bit(c)|lo);
        const Mask hand=own&sm,other=outside&sm;const bool follow=play&&o.n&&s==lead;
        int can_follow=0,void_follow=0;if(play)for(int p=1;p<=3-o.n;++p){if(o.voids[p]&(1u<<s))++void_follow;else ++can_follow;}
        auto& x=f.card[c];int k=0;auto add=[&](float v){x[k++]=v;};
        for(int i=0;i<4;++i)add(s==i);
        add(r/12.f);add(c==QS);add(c==TWO_C);add(penalty(c)/13.f);
        add(count(hand)/13.f);add(count(hand&lo)/12.f);add(count(hand&hi)/12.f);
        add(count(other&lo)/12.f);add(count(other&hi)/12.f);add(count(other)/13.f);
        add(count(played&lo)/12.f);add(count(played&hi)/12.f);add(count(sent&lo)/12.f);add(count(sent&hi)/12.f);
        add(bool(o.received&bit(c)));add(count(hand)==1);add(!(hand&hi));add(!(hand&lo));add(!(other&hi));add(!(other&lo));
        for(int p=1;p<4;++p)add(bool(o.voids[p]&(1u<<s)));
        add(can_follow/3.f);add(void_follow/3.f);add(follow);add(play&&(!o.n||(follow&&r>high)));
        add(follow?(r-high)/12.f:0.f);add(follow?high/12.f:0.f);add(play&&o.n&&!follow);add(pts/26.f);
        add(bool(outside&bit(QS)));add(bool(o.hand&bit(QS)));add(points(hand)/26.f);add(points(other)/26.f);add(count(o.selected&sm)/3.f);
        require(k==AF,"card feature schema mismatch");
    }
    return f;
}
struct Net {std::array<float,NP> w{};};
struct Activations {std::array<float,H1> a{};std::array<float,H2> b{};std::array<std::array<float,AH>,OUTPUT> h{};std::array<float,OUTPUT> z{};};
inline Net init(uint64_t seed){
    Net n;Rng r(seed);
    auto layer=[&](int start,int size,int fanin){float a=std::sqrt(6.f/fanin);for(int i=0;i<size;++i)n.w[start+i]=a*(2*unit(r)-1);};
    layer(W1,INPUT*H1,INPUT);layer(W2,H1*H2,H1);layer(WC,H2*AH,H2+AF);layer(WA,AF*AH,H2+AF);layer(WO,AH,AH);n.w[BO]=-1.0986123f;
    return n;
}
inline Activations forward(const Net& n,const Features& f){
    Activations a;const auto* w=n.w.data();
    std::copy_n(w+B1,H1,a.a.begin());std::copy_n(w+B2,H2,a.b.begin());
    for(int k=0;k<f.state.n;++k){auto x=f.state.data[k];const float* row=w+W1+x.index*H1;for(int j=0;j<H1;++j)a.a[j]+=x.value*row[j];}
    for(float& x:a.a)x=activation(x);
    for(int i=0;i<H1;++i){const float* row=w+W2+i*H2;for(int j=0;j<H2;++j)a.b[j]+=a.a[i]*row[j];}
    for(float& x:a.b)x=activation(x);
    std::array<float,AH> base{};std::copy_n(w+BH,AH,base.begin());
    for(int i=0;i<H2;++i){const float* row=w+WC+i*AH;for(int j=0;j<AH;++j)base[j]+=a.b[i]*row[j];}
    for(Mask m=f.legal_mask;m;m&=m-1){int c=first(m);auto& h=a.h[c];h=base;
        for(int i=0;i<AF;++i){float v=f.card[c][i];if(v==0)continue;const float* row=w+WA+i*AH;for(int j=0;j<AH;++j)h[j]+=v*row[j];}
        float z=w[BO];for(int j=0;j<AH;++j){h[j]=activation(h[j]);z+=h[j]*w[WO+j];}a.z[c]=z;
    }
    return a;
}
inline float logit(const Net&,const Activations& a,int c){return a.z[c];}
inline int greedy(const Net&,const Activations& a,Mask m){
    require(m!=0,"no legal action");int best=-1;float v=-std::numeric_limits<float>::infinity();
    for(;m;m&=m-1){int c=first(m);float z=a.z[c];require(std::isfinite(z),"nonfinite network");if(z>v){v=z;best=c;}}return best;
}
inline int choose(const Net& n,const Observation& o){Mask m=legal(o);require(m!=0,"no legal action");if(count(m)==1)return first(m);return greedy(n,forward(n,encode(o)),m);}
inline void backward_logits(const Net& n,const Features& f,const Activations& a,Mask m,const std::array<float,OUTPUT>& errors,Net& g){
    std::array<float,AH> dh{};std::array<float,H2> d2{};std::array<float,H1> d1{};
    for(;m;m&=m-1){int c=first(m);float e=errors[c];g.w[BO]+=e;std::array<float,AH> dc{};
        for(int j=0;j<AH;++j){g.w[WO+j]+=e*a.h[c][j];dc[j]=e*n.w[WO+j]*slope(a.h[c][j]);dh[j]+=dc[j];}
        for(int i=0;i<AF;++i){float v=f.card[c][i];if(v==0)continue;for(int j=0;j<AH;++j)g.w[WA+i*AH+j]+=v*dc[j];}
    }
    for(int j=0;j<AH;++j)g.w[BH+j]+=dh[j];
    for(int i=0;i<H2;++i){float d=0;for(int j=0;j<AH;++j){g.w[WC+i*AH+j]+=a.b[i]*dh[j];d+=n.w[WC+i*AH+j]*dh[j];}d2[i]=d*slope(a.b[i]);g.w[B2+i]+=d2[i];}
    for(int i=0;i<H1;++i){float d=0;const float* w=n.w.data()+W2+i*H2;float* grad=g.w.data()+W2+i*H2;for(int j=0;j<H2;++j){grad[j]+=a.a[i]*d2[j];d+=w[j]*d2[j];}d1[i]=d*slope(a.a[i]);g.w[B1+i]+=d1[i];}
    for(int k=0;k<f.state.n;++k){auto x=f.state.data[k];float* row=g.w.data()+W1+x.index*H1;for(int i=0;i<H1;++i)row[i]+=x.value*d1[i];}
}
inline void backward(const Net& n,const Features& f,const Activations& a,int c,float target,Net& g,Mask legal_mask=0,int teacher=-1,float imitation=0){
    std::array<float,OUTPUT> errors{};errors[c]=sigmoid(a.z[c])-target;Mask active=bit(c);
    if(imitation>0){require(teacher>=0&&(legal_mask&bit(teacher)),"illegal teacher action");
        std::array<float,OUTPUT> z{};float maxz=-std::numeric_limits<float>::infinity();
        for(Mask m=legal_mask;m;m&=m-1){int i=first(m);maxz=std::max(maxz,a.z[i]);}
        float sum=0;for(Mask m=legal_mask;m;m&=m-1){int i=first(m);z[i]=std::exp(a.z[i]-maxz);sum+=z[i];}
        for(Mask m=legal_mask;m;m&=m-1){int i=first(m);errors[i]+=imitation*(z[i]/sum-float(i==teacher));}active|=legal_mask;
    }
    backward_logits(n,f,a,active,errors,g);
}
} // namespace hearts::neural2
