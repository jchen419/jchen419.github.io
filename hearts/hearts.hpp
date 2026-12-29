#pragma once
#include <algorithm>
#include <array>
#include <cstdint>
#include <random>
#include <stdexcept>

namespace hearts {
using Mask = uint64_t;
using Scores = std::array<int,4>;
using Deck = std::array<int,52>;
constexpr int C=0,D=1,S=2,H=3, QS=36, TWO_C=0;
constexpr Mask bit(int c){return Mask(1)<<c;}
constexpr Mask suit_mask(int s){return Mask(8191)<<(13*s);}
constexpr Mask ALL=(Mask(1)<<52)-1, POINTS=suit_mask(H)|bit(QS);
constexpr int suit(int c){return c/13;}
constexpr int rank(int c){return c%13;}
inline int count(Mask m){return __builtin_popcountll(m);}
inline int first(Mask m){return __builtin_ctzll(m);}
inline int penalty(int c){return c==QS?13:suit(c)==H?1:0;}
inline int points(Mask m){return count(m&suit_mask(H))+13*bool(m&bit(QS));}
inline void require(bool b,const char* msg){if(!b)throw std::logic_error(msg);}
struct Rng {
    std::mt19937_64 gen;
    explicit Rng(uint64_t seed):gen(seed){}
    unsigned below(unsigned n){require(n>0,"empty random choice"); uint64_t x,threshold=(uint64_t(0)-n)%n;do{x=gen();}while(x<threshold);return x%n;}
};
inline Deck deal(Rng& r){Deck d{};for(int i=0;i<52;++i)d[i]=i;for(int i=51;i>0;--i)std::swap(d[i],d[r.below(i+1)]);return d;}
inline bool finished(const Scores& s){return *std::max_element(s.begin(),s.end())>=100;}
inline bool lowest(const Scores& s,int p){return s[p]==*std::min_element(s.begin(),s.end());}
inline unsigned winners(const Scores& s){unsigned m=0;if(finished(s))for(int p=0;p<4;++p)if(lowest(s,p))m|=1u<<p;return m;}
inline Scores settle(const Scores& before,const Scores& raw){
    require(!finished(before),"match already ended");int total=0,moon=-1;Scores after=before;
    for(int p=0;p<4;++p){require(before[p]>=0&&raw[p]>=0&&raw[p]<=26,"invalid points");total+=raw[p];if(raw[p]==26)moon=p;}
    require(total==26,"round must contain 26 points");
    if(moon<0){for(int p=0;p<4;++p)after[p]+=raw[p];}
    else {for(int p=0;p<4;++p)if(p!=moon)after[p]+=26;
        if(finished(after)&&!lowest(after,moon)){after=before;after[moon]-=26;}}
    return after;
}
enum class Phase { Between, Pass, Play, End };
// Seat 0 is always the observer; 1,2,3 are clockwise from them.
struct Observation {
    Phase phase=Phase::Between;
    int round=-1,direction=0,actor=-1,leader=-1,tricks=0,n=0;
    bool broken=false;
    Mask hand=0,selected=0,sent=0,received=0;
    Scores scores{},captured{},sizes{};
    std::array<Mask,4> played{};
    std::array<unsigned,4> voids{};
    std::array<int,4> trick{{-1,-1,-1,-1}}; // chronological order
    std::array<int,52> history{}; // card IDs in public play order
    std::array<int,52> seats{}; // matching relative seat IDs
    int history_size=0;
};
inline Mask legal(const Observation& o){
    if(o.actor!=0)return 0;
    if(o.phase==Phase::Pass)return o.hand&~o.selected;
    if(o.phase!=Phase::Play)return 0;
    Mask h=o.hand;
    if(o.tricks==0&&o.n==0)return h&bit(TWO_C);
    if(o.n){Mask follow=h&suit_mask(suit(o.trick[0]));if(follow)return follow;
        if(o.tricks==0&&(h&~POINTS))return h&~POINTS;
    }else if(!o.broken&&(h&~suit_mask(H)))return h&~suit_mask(H);
    return h;
}
inline int winning_index(const std::array<int,4>& t,int n){
    require(n>0&&n<=4,"invalid trick size");int w=0;
    for(int i=1;i<n;++i)if(suit(t[i])==suit(t[0])&&rank(t[i])>rank(t[w]))w=i;
    return w;
}
class Game {
    Phase phase_=Phase::Between;
    int round_=-1,dir_=0,actor_=-1,leader_=-1,tricks_=0,n_=0,nh_=0;
    bool broken_=false;
    Scores scores_{},raw_{};
    std::array<Mask,4> hands_{},selected_{},sent_{},received_{},played_{};
    std::array<unsigned,4> voids_{};
    std::array<int,4> trick_{{-1,-1,-1,-1}};
    std::array<int,52> history_{},seats_{};
    void begin_play(){phase_=Phase::Play;for(int p=0;p<4;++p)if(hands_[p]&bit(TWO_C))actor_=leader_=p;}
public:
    Phase phase()const{return phase_;} int actor()const{return actor_;} int round()const{return round_;}
    const Scores& scores()const{return scores_;} const Scores& raw()const{return raw_;}
    unsigned winner_mask()const{return winners(scores_);}
    void start(const Deck& deck){
        require(phase_==Phase::Between,"cannot deal now");Mask seen=0;
        for(int c:deck){require(c>=0&&c<52,"invalid card");require(!(seen&bit(c)),"duplicate card");seen|=bit(c);}
        ++round_;constexpr int dirs[]={1,3,2,0};dir_=dirs[round_%4];
        actor_=0;leader_=-1;tricks_=n_=nh_=0;broken_=false;raw_={};hands_={};selected_={};sent_={};received_={};played_={};voids_={};trick_.fill(-1);
        for(int i=0;i<52;++i)hands_[i%4]|=bit(deck[i]);
        if(dir_)phase_=Phase::Pass;else begin_play();
    }
    Observation observe(int p)const{
        require(p>=0&&p<4,"invalid seat");Observation o;auto rel=[p](int s){return s<0?-1:(s-p+4)%4;};
        o.phase=phase_;o.round=round_;o.direction=dir_;o.actor=rel(actor_);o.leader=rel(leader_);o.tricks=tricks_;o.n=n_;o.broken=broken_;
        o.hand=hands_[p];o.selected=selected_[p];o.sent=sent_[p];o.received=received_[p];o.trick=trick_;o.history_size=nh_;
        for(int i=0;i<nh_;++i){o.history[i]=history_[i];o.seats[i]=rel(seats_[i]);}
        for(int q=0;q<4;++q){int j=rel(q);o.scores[j]=scores_[q];o.captured[j]=raw_[q];o.sizes[j]=count(hands_[q]);o.played[j]=played_[q];o.voids[j]=voids_[q];}
        return o;
    }
    void act(int c){
        require(actor_>=0&&c>=0&&c<52,"invalid action");int p=actor_;
        require(legal(observe(p))&bit(c),"illegal card");
        if(phase_==Phase::Pass){
            selected_[p]|=bit(c);if(count(selected_[p])<3)return;
            if(p<3){++actor_;return;}
            sent_=selected_;for(int q=0;q<4;++q)received_[(q+dir_)%4]=sent_[q];
            for(int q=0;q<4;++q)hands_[q]=(hands_[q]&~sent_[q])|received_[q];
            selected_={};begin_play();return;
        }
        if(n_&&suit(c)!=suit(trick_[0]))voids_[p]|=1u<<suit(trick_[0]);
        hands_[p]&=~bit(c);played_[p]|=bit(c);history_[nh_]=c;seats_[nh_++]=p;trick_[n_++]=c;
        if(suit(c)==H)broken_=true;
        if(n_<4){actor_=(p+1)%4;return;}
        int w=(leader_+winning_index(trick_,4))%4;
        for(int x:trick_)raw_[w]+=penalty(x);
        ++tricks_;n_=0;trick_.fill(-1);actor_=leader_=w;
        if(tricks_==13){scores_=settle(scores_,raw_);phase_=finished(scores_)?Phase::End:Phase::Between;actor_=leader_=-1;}
    }
};
inline int random_card(const Observation& o,Rng& r){Mask m=legal(o);require(m!=0,"no legal move");unsigned k=r.below(count(m));while(k--)m&=m-1;return first(m);}
// Initial deterministic avoidance baseline. It sees only its observation.
inline int heuristic(const Observation& o){
    Mask m=legal(o);require(m!=0,"no legal move");int best=-1,bv=-100000;
    int high=o.n?rank(o.trick[winning_index(o.trick,o.n)]):-1;
    int lead=o.n?suit(o.trick[0]):-1, trick_pts=0;
    for(int i=0;i<o.n;++i)trick_pts+=penalty(o.trick[i]);
    for(Mask rem=m;rem;rem&=rem-1){int c=first(rem),s=suit(c),r=rank(c),v=0;
        if(o.phase==Phase::Pass){int len=count((o.hand&~o.selected)&suit_mask(s));v=4*r+4*(13-len)+(s==H?8:0);if(c==QS)v+=100;if(s==S&&r>=11)v+=80;}
        else if(!o.n){v=-5*r-(s==H?12:0);if(s==S&&!(o.hand&bit(QS))&&r<10)v+=12;}
        else if(s!=lead){v=5*r+20*penalty(c);if(s==S&&r>=11)v+=25;}
        else if(r<high){v=100+5*r+20*penalty(c);}
        else if(o.n==3&&trick_pts+penalty(c)==0){v=60+3*r;}
        else {v=-5*r-20*penalty(c);}
        if(v>bv){bv=v;best=c;}
    }
    return best;
}
} // namespace hearts
