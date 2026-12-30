#include "net.hpp"
#include "v2/net.hpp"
#include <variant>
#include <type_traits>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <memory>
#include <thread>
#include <vector>
using namespace hearts;
#ifdef HEARTS_NEURAL_V2
using namespace hearts::neural2;
#else
using namespace hearts::neural;
#endif
using Clock=std::chrono::steady_clock;
static double elapsed(Clock::time_point t){return std::chrono::duration<double>(Clock::now()-t).count();}
static uint64_t mix(uint64_t x){x+=0x9e3779b97f4a7c15ULL;x=(x^(x>>30))*0xbf58476d1ce4e5b9ULL;x=(x^(x>>27))*0x94d049bb133111ebULL;return x^(x>>31);}
template<class N> struct Stored{N net{},m{},v{};uint64_t seed=0,games=0,step=0;};
using Checkpoint=Stored<Net>;
using Policy=std::variant<neural::Net,neural2::Net>;
template<class N> static constexpr const char* magic(){return std::is_same_v<N,neural::Net>?"HEARTS01":"HEARTS02";}
template<class N> static constexpr std::array<uint32_t,7> format(){
    if constexpr(std::is_same_v<N,neural::Net>)return {1,neural::SCHEMA,neural::INPUT,neural::H1,neural::H2,neural::OUTPUT,neural::NP};
    else return {1,neural2::SCHEMA,neural2::INPUT,neural2::H1,neural2::H2,neural2::OUTPUT,neural2::NP};
}
static int choose_policy(const Policy& n,const Observation& o){return std::visit([&](const auto& v){return choose(v,o);},n);}
// Fixed-width little-endian format, independent of struct padding.
static void put(std::ostream& o,uint64_t x,int n){for(int i=0;i<n;++i)o.put(char(x>>(8*i)));}
static uint64_t get(std::istream& i,int n){uint64_t x=0;for(int j=0;j<n;++j){int c=i.get();require(c!=EOF,"truncated checkpoint");x|=uint64_t(c)<<(8*j);}return x;}
template<class N> static void floats(std::ostream& o,const N& n){for(float x:n.w){uint32_t b;static_assert(sizeof(float)==4&&std::numeric_limits<float>::is_iec559);std::memcpy(&b,&x,4);put(o,b,4);}}
template<class N> static void floats(std::istream& i,N& n,bool nonnegative=false){for(float& x:n.w){uint32_t b=get(i,4);std::memcpy(&x,&b,4);require(std::isfinite(x)&&(!nonnegative||x>=0),"invalid checkpoint float");}}
static void save(const std::string& path,const Checkpoint& c){
    std::string tmp=path+".tmp";std::ofstream o(tmp,std::ios::binary|std::ios::trunc);require(bool(o),"cannot write checkpoint");o.write(magic<Net>(),8);
    for(uint32_t v:format<Net>())put(o,v,4);
    put(o,c.seed,8);put(o,c.games,8);put(o,c.step,8);floats(o,c.net);floats(o,c.m);floats(o,c.v);o.close();require(bool(o),"checkpoint write failed");
    require(std::rename(tmp.c_str(),path.c_str())==0,"checkpoint rename failed");
}
template<class N> static std::unique_ptr<Stored<N>> load_as(const std::string& path){
    std::ifstream i(path,std::ios::binary);require(bool(i),"cannot open checkpoint");char header[8];i.read(header,8);require(bool(i)&&std::memcmp(header,magic<N>(),8)==0,"incompatible checkpoint architecture");
    for(uint32_t v:format<N>())require(get(i,4)==v,"incompatible checkpoint schema");
    auto c=std::make_unique<Stored<N>>();c->seed=get(i,8);c->games=get(i,8);c->step=get(i,8);floats(i,c->net);floats(i,c->m);floats(i,c->v,true);require(i.peek()==EOF,"trailing checkpoint data");return c;
}
static std::unique_ptr<Checkpoint> load(const std::string& path){return load_as<Net>(path);}
struct Frozen {Policy net;uint64_t seed,games;};
template<class N> static std::unique_ptr<Frozen> frozen_as(const std::string& path){auto c=load_as<N>(path);return std::unique_ptr<Frozen>(new Frozen{std::move(c->net),c->seed,c->games});}
static std::unique_ptr<Frozen> load_frozen(const std::string& path){
    char header[8];std::ifstream in(path,std::ios::binary);require(bool(in.read(header,8)),"cannot read checkpoint header");in.close();
    if(std::memcmp(header,"HEARTS01",8)==0)return frozen_as<neural::Net>(path);
    if(std::memcmp(header,"HEARTS02",8)==0)return frozen_as<neural2::Net>(path);
    throw std::logic_error("unknown checkpoint architecture");
}
static void adam(Checkpoint& c,const Net& g,uint64_t samples,float lr){
    require(samples>0,"empty gradient batch");++c.step;double b1=1-std::pow(.9,double(c.step)),b2=1-std::pow(.999,double(c.step));
    for(int i=0;i<NP;++i){float x=g.w[i]/samples;c.m.w[i]=.9f*c.m.w[i]+.1f*x;c.v.w[i]=.999f*c.v.w[i]+.001f*x*x;c.net.w[i]-=lr*(c.m.w[i]/b1)/(std::sqrt(c.v.w[i]/b2)+1e-8);require(std::isfinite(c.net.w[i]),"nonfinite update");}
}
struct Config{uint64_t games=0,seed=1;int threads=1,batch=16;float epsilon=.10f,lambda=.95f,lr=.001f,guide=0,imitation=0;std::vector<Policy> pool;};
struct Sample{Observation o;int card;float q;};
struct Work{Net grad{};uint64_t samples=0,rounds=0,frozen_decisions=0;std::array<uint64_t,3> match_types{};std::array<uint64_t,4> learner_samples{};double brier=0;std::exception_ptr error;};
// -1 denotes the current learner. Assignment uses its own stream, never the
// deal or exploration streams, and is fixed for the entire match.
static std::array<int,4> lineup(const Config& cfg,uint64_t ticket){
    std::array<int,4> policy{{-1,-1,-1,-1}};
    if(cfg.pool.empty())return policy;
    Rng r(mix(mix(cfg.seed^mix(ticket))^0xb5ad4eceda1ce2a9ULL));
    if(r.below(2)==0)return policy;
    int n=1+r.below(2);std::array<int,4> seats{{0,1,2,3}};
    for(int i=0;i<n;++i){std::swap(seats[i],seats[i+r.below(4-i)]);policy[seats[i]]=int(r.below(unsigned(cfg.pool.size())));}
    return policy;
}
template<class N> static uint64_t fingerprint(const N& n){
    uint64_t h=14695981039346656037ULL;for(float x:n.w){uint32_t b;std::memcpy(&b,&x,4);for(int j=0;j<4;++j){h^=(b>>(8*j))&255u;h*=1099511628211ULL;}}return h;
}
static uint64_t fingerprint(const Policy& n){return std::visit([](const auto& v){return fingerprint(v);},n);}
static float td(float q,float target,float lambda){return (1-lambda)*q+lambda*target;}
static void episode(const Net& net,const Config& cfg,uint64_t ticket,Work& w){
    uint64_t s=mix(cfg.seed^mix(ticket));Rng decks(mix(s));std::array<Rng,4> rng={Rng(mix(s+1)),Rng(mix(s+2)),Rng(mix(s+3)),Rng(mix(s+4))};
    const auto policy=lineup(cfg,ticket);++w.match_types[std::count_if(policy.begin(),policy.end(),[](int i){return i>=0;})];
    std::array<std::vector<Sample>,4> trace;Game g;
    while(g.phase()!=Phase::End){require(g.round()<1000,"match runaway");g.start(deal(decks));++w.rounds;
        while(g.actor()>=0){int p=g.actor();auto o=g.observe(p);Mask m=legal(o);int c;
            if(count(m)==1)c=first(m);else if(policy[p]>=0){c=choose_policy(cfg.pool[policy[p]],o);++w.frozen_decisions;}else{auto f=encode(o);auto a=forward(net,f);float u=unit(rng[p]);
                if(u<cfg.epsilon)c=random_card(o,rng[p]);else if(u<cfg.epsilon+cfg.guide)c=heuristic(o);else c=greedy(net,a,m);
                trace[p].push_back({o,c,sigmoid(logit(net,a,c))});}
            g.act(c);
        }
    }
    unsigned win=g.winner_mask();for(int p=0;p<4;++p){if(policy[p]>=0){require(trace[p].empty(),"frozen seat trace");continue;}float z=bool(win&(1u<<p)),target=z;auto& tr=trace[p];
        for(auto it=tr.rbegin();it!=tr.rend();++it){auto f=encode(it->o);auto a=forward(net,f);backward(net,f,a,it->card,target,w.grad,legal(it->o),cfg.imitation>0?heuristic(it->o):-1,cfg.imitation);w.brier+=(it->q-z)*(it->q-z);++w.samples;++w.learner_samples[p];target=td(it->q,target,cfg.lambda);}
    }
}
static void batch(Checkpoint& c,const Config& cfg,int n,Work& totals){
    int workers=std::min(cfg.threads,n);std::vector<Work> work(workers);std::vector<std::thread> th;
    // Synchronous frozen batch, fixed ticket-to-worker assignment and reduction order.
    try{for(int id=0;id<workers;++id)th.emplace_back([&,id]{try{for(int k=id;k<n;k+=workers)episode(c.net,cfg,c.games+k,work[id]);}catch(...){work[id].error=std::current_exception();}});}
    catch(...){for(auto& t:th)t.join();throw;}
    for(auto& t:th)t.join();
    Net grad;uint64_t samples=0;
    for(auto& w:work){if(w.error)std::rethrow_exception(w.error);for(int i=0;i<NP;++i)grad.w[i]+=w.grad.w[i];samples+=w.samples;totals.rounds+=w.rounds;totals.brier+=w.brier;totals.frozen_decisions+=w.frozen_decisions;for(int i=0;i<3;++i)totals.match_types[i]+=w.match_types[i];for(int p=0;p<4;++p)totals.learner_samples[p]+=w.learner_samples[p];}
    adam(c,grad,samples,cfg.lr);totals.samples+=samples;c.games+=n;
}
static void train(const std::string& path,const Config& cfg){
    require(cfg.games>0&&cfg.threads>0&&cfg.threads<=64&&cfg.batch>0&&cfg.batch<=1024,"invalid training size");require(cfg.epsilon>=0&&cfg.guide>=0&&cfg.epsilon+cfg.guide<=1&&cfg.lambda>=0&&cfg.lambda<=1&&cfg.lr>0&&std::isfinite(cfg.lr)&&cfg.imitation>=0&&std::isfinite(cfg.imitation),"invalid hyperparameters");
    bool exists=std::filesystem::exists(path);auto c=exists?load(path):std::make_unique<Checkpoint>();if(!exists){c->seed=cfg.seed;c->net=init(cfg.seed);}require(c->seed==cfg.seed,"resume seed must match checkpoint");
    uint64_t start=c->games;require(cfg.games<=UINT64_MAX-start,"game counter overflow");auto t=Clock::now();auto total=std::make_unique<Work>();
    std::cout<<"train schema="<<SCHEMA<<" parameters="<<NP<<" seed="<<cfg.seed<<" start="<<start<<" games="<<cfg.games<<" threads="<<cfg.threads<<" batch="<<cfg.batch<<" epsilon="<<cfg.epsilon<<" lambda="<<cfg.lambda<<" lr="<<cfg.lr<<" guide="<<cfg.guide<<" imitation="<<cfg.imitation<<" pool="<<cfg.pool.size()<<std::endl;
    while(c->games-start<cfg.games){int n=int(std::min<uint64_t>(cfg.batch,cfg.games-(c->games-start)));batch(*c,cfg,n,*total);
        if(c->step%20==0||c->games-start==cfg.games){save(path,*c);std::cout<<"games="<<c->games<<" updates="<<c->step<<" samples="<<total->samples<<" brier="<<total->brier/total->samples<<" games/s="<<(c->games-start)/elapsed(t)<<" learner_samples/s="<<total->samples/elapsed(t)<<" frozen_decisions="<<total->frozen_decisions<<" matches_0f="<<total->match_types[0]<<" matches_1f="<<total->match_types[1]<<" matches_2f="<<total->match_types[2]<<std::endl;}
    }
}
// Four-seat blocks reuse the deck stream. Confidence intervals use block means.
template<class N> static void arena(const N& n,int blocks,uint64_t seed,const std::string& mode,const Policy* other=nullptr){
    require(blocks>0&&blocks<=10000000&&(mode=="heuristic"||mode=="random"||mode=="mixed"||mode=="net"),"invalid arena arguments");require(mode!="net"||other,"missing opponent model");
    int wins=0,sole=0,shared=0;std::array<int,4> seat{};double score=0,ranks=0,bs=0,bs2=0,used=0;uint64_t decisions=0;std::vector<double> times;auto t=Clock::now();
    for(int b=0;b<blocks;++b){int bw=0;for(int p=0;p<4;++p){Game g;Rng d(mix(seed+uint64_t(b))),r(mix(seed+uint64_t(b)+0xa583fULL));std::array<Rng,4> rng={Rng(r.gen()),Rng(r.gen()),Rng(r.gen()),Rng(r.gen())};
        while(g.phase()!=Phase::End){require(g.round()<1000,"match runaway");g.start(deal(d));while(g.actor()>=0){int q=g.actor();auto o=g.observe(q);int c;if(q==p){if(count(legal(o))==1)c=first(legal(o));else{auto now=Clock::now();c=choose(n,o);double dt=elapsed(now);used+=dt;times.push_back(dt);++decisions;}}else if(mode=="net")c=choose_policy(*other,o);else if(mode=="random"||(mode=="mixed"&&(q-p+4)%4==2))c=random_card(o,rng[q]);else c=heuristic(o);g.act(c);}}
        unsigned w=g.winner_mask();if(w&(1u<<p)){++wins;++bw;++seat[p];if(count(w)==1)++sole;else ++shared;}score+=g.scores()[p];int rank=1;for(int z:g.scores())rank+=z<g.scores()[p];ranks+=rank;
    }double v=bw/4.;bs+=v;bs2+=v*v;}
    double games=4.*blocks,mean=bs/blocks,se=blocks>1?std::sqrt(std::max(0.,(bs2-bs*bs/blocks)/(blocks-1)/blocks)):0;
    std::sort(times.begin(),times.end());auto pct=[&](double p){return times.empty()?0.:1000*times[std::min(times.size()-1,size_t(std::ceil(p*times.size())-1))];};
    std::cout<<"mode="<<mode<<" seed="<<seed<<" blocks="<<blocks<<" matches="<<int(games)<<" seconds="<<elapsed(t)<<"\nwin_rate="<<wins/games<<" sole="<<sole/games<<" shared="<<shared/games<<" mean_score="<<score/games<<" mean_rank="<<ranks/games<<" block_se="<<se<<" approx_95ci="<<std::max(0.,mean-1.96*se)<<","<<std::min(1.,mean+1.96*se)<<"\nseat_wins=";for(int x:seat)std::cout<<' '<<x;std::cout<<"\nnonforced_decisions="<<decisions<<" mean_ms="<<(decisions?1000*used/decisions:0)<<" p95_ms="<<pct(.95)<<'\n';
}
static void tests(){
    Game g;Rng r(17);auto d=deal(r),e=d;std::swap(e[1],e[2]);Game h;g.start(d);h.start(e);auto f=encode(g.observe(0)),f2=encode(h.observe(0));
#ifdef HEARTS_NEURAL_V2
    require(f.card==f2.card&&f.legal_mask==f2.legal_mask,"hidden card features");auto& fs=f.state;auto& fs2=f2.state;
#else
    auto& fs=f;auto& fs2=f2;
#endif
    require(fs.n==fs2.n,"hidden feature count");for(int i=0;i<fs.n;++i)require(fs.data[i].index==fs2.data[i].index&&fs.data[i].value==fs2.data[i].value,"hidden information leakage");
    auto n=std::make_unique<Net>(init(19));auto a=forward(*n,f);int c=greedy(*n,a,legal(g.observe(0)));require(legal(g.observe(0))&bit(c),"mask legality");auto grad=std::make_unique<Net>();backward(*n,f,a,c,1,*grad);
    auto loss=[&]{float z=logit(*n,forward(*n,f),c);return std::log1p(std::exp(-z));};
#ifdef HEARTS_NEURAL_V2
    const std::initializer_list<int> probes={W1+fs.data[0].index*H1,B1,W2,B2,WC,WA+suit(c)*AH,BH,WO,BO};
#else
    const std::initializer_list<int> probes={W1+fs.data[0].index*H1,B1,W2,B2,W3+c*H2,B3+c};
#endif
    for(int idx:probes){float old=n->w[idx],eps=.002f;n->w[idx]=old+eps;float up=loss();n->w[idx]=old-eps;float down=loss();n->w[idx]=old;require(std::abs((up-down)/(2*eps)-grad->w[idx])<.002f,"finite difference gradient");}
    auto aux=std::make_unique<Net>();Mask lm=legal(g.observe(0));int teach=heuristic(g.observe(0));backward(*n,f,a,c,1,*aux,lm,teach,.5f);
    auto combined=[&]{auto act=forward(*n,f);float z=logit(*n,act,c),sum=0;for(Mask m=lm;m;m&=m-1)sum+=std::exp(logit(*n,act,first(m)));return std::log1p(std::exp(-z))+.5f*(std::log(sum)-logit(*n,act,teach));};
#ifdef HEARTS_NEURAL_V2
    const std::initializer_list<int> aux_probes={B1,W2,B2,WC,WA+suit(teach)*AH,BH,WO,BO};
#else
    const std::initializer_list<int> aux_probes={B1,W2,B2,B3+c,B3+teach};
#endif
    for(int idx:aux_probes){float old=n->w[idx],eps=.002f;n->w[idx]=old+eps;float up=combined();n->w[idx]=old-eps;float down=combined();n->w[idx]=old;require(std::abs((up-down)/(2*eps)-aux->w[idx])<.003f,"imitation gradient");}
    require(td(.25f,1,1)==1&&td(.25f,1,0)==.25f,"TD limits");require(winners({42,42,42,101})==7,"shared victory credit");
    auto ck=std::make_unique<Checkpoint>();ck->seed=19;ck->net=*n;Config cfg;cfg.seed=19;cfg.threads=2;cfg.batch=2;auto w=std::make_unique<Work>();batch(*ck,cfg,2,*w);require(w->samples>0&&ck->step==1&&ck->games==2,"training update");
    auto ck2=std::make_unique<Checkpoint>();ck2->seed=19;ck2->net=*n;auto w2=std::make_unique<Work>();batch(*ck2,cfg,2,*w2);require(ck2->net.w==ck->net.w,"deterministic batch");
    auto path=(std::filesystem::temp_directory_path()/("hearts-test-"+std::to_string(Clock::now().time_since_epoch().count())+".bin")).string();save(path,*ck);auto resumed=load(path);require(resumed->net.w==ck->net.w&&resumed->m.w==ck->m.w&&resumed->v.w==ck->v.w&&resumed->games==ck->games&&resumed->seed==ck->seed&&resumed->step==ck->step,"checkpoint round trip");batch(*resumed,cfg,2,*w);batch(*ck,cfg,2,*w2);require(resumed->net.w==ck->net.w,"deterministic resume");{std::ofstream o(path,std::ios::binary|std::ios::app);o.put('x');}bool rejected=false;try{load(path);}catch(const std::logic_error&){rejected=true;}std::filesystem::remove(path);require(rejected,"corrupt checkpoint rejected");
    // Mixed episodes: reproducible assignment, balanced seat exposure, and learner-only traces.
    cfg.pool.emplace_back(neural::init(31));cfg.pool.emplace_back(neural2::init(32));auto frozen=std::array<uint64_t,2>{fingerprint(cfg.pool[0]),fingerprint(cfg.pool[1])};
    std::array<int,3> types{};std::array<int,4> frozen_seats{};std::array<int,2> models{};uint64_t mixed_ticket=0;
    for(uint64_t i=0;i<4096;++i){auto p=lineup(cfg,i);require(p==lineup(cfg,i),"lineup determinism");int k=0;for(int j=0;j<4;++j)if(p[j]>=0){require(p[j]<2,"pool index");++k;++frozen_seats[j];++models[p[j]];}require(k<=2,"too many frozen seats");++types[k];if(k==2)mixed_ticket=i;}
    require(types[0]>1800&&types[0]<2300&&types[1]>800&&types[1]<1250&&types[2]>800&&types[2]<1250,"lineup frequencies");
    for(int v:frozen_seats)require(v>600&&v<950,"seat assignment balance");
    for(int v:models)require(v>1300&&v<1800,"pool sampling balance");
    auto mixed=std::make_unique<Work>();episode(ck->net,cfg,mixed_ticket,*mixed);auto policies=lineup(cfg,mixed_ticket);
    require(mixed->samples>0&&mixed->frozen_decisions>0&&mixed->match_types[2]==1,"mixed episode counts");
    uint64_t learner_sum=0;for(int p=0;p<4;++p){require((mixed->learner_samples[p]>0)==(policies[p]<0),"learner-only samples");learner_sum+=mixed->learner_samples[p];}require(learner_sum==mixed->samples,"learner sample accounting");
    auto m1=std::make_unique<Checkpoint>(*ck),m2=std::make_unique<Checkpoint>(*ck);auto t1=std::make_unique<Work>(),t2=std::make_unique<Work>();
    batch(*m1,cfg,2,*t1);batch(*m2,cfg,2,*t2);require(m1->net.w==m2->net.w&&m1->m.w==m2->m.w&&m1->v.w==m2->v.w,"mixed deterministic batch");
    save(path,*m2);auto mr=load(path);std::filesystem::remove(path);batch(*m1,cfg,2,*t1);batch(*mr,cfg,2,*t2);
    require(m1->net.w==mr->net.w&&m1->m.w==mr->m.w&&m1->v.w==mr->v.w&&m1->games==mr->games&&m1->step==mr->step,"mixed deterministic resume");
    require(fingerprint(cfg.pool[0])==frozen[0]&&fingerprint(cfg.pool[1])==frozen[1],"frozen weights changed");
    std::cout<<"neural selftest OK (hidden deals, mask, gradient, TD, deterministic pure/mixed training/resume, frozen seats, checkpoint validation)\n";
}
int main(int argc,char** argv){try{
    std::string cmd=argc>1?argv[1]:"selftest";
    if(cmd=="selftest"&&argc<=2)tests();
    else if(cmd=="train"&&argc>=6){
        Config c;c.games=std::stoull(argv[3]);c.seed=std::stoull(argv[4]);c.threads=std::stoi(argv[5]);
        int end=6;while(end<argc&&std::string(argv[end])!="--pool")++end;require(end<=12,"too many training arguments");
        if(end>6)c.batch=std::stoi(argv[6]);
        if(end>7)c.epsilon=std::stof(argv[7]);
        if(end>8)c.lambda=std::stof(argv[8]);
        if(end>9)c.lr=std::stof(argv[9]);
        if(end>10)c.guide=std::stof(argv[10]);
        if(end>11)c.imitation=std::stof(argv[11]);
        if(end<argc){
            require(end+1<argc&&argc-end-1<=64,"pool needs 1–64 checkpoints");
            for(int i=end+1;i<argc;++i){
                require(std::filesystem::exists(argv[i]),"pool checkpoint not found");
                require(!std::filesystem::exists(argv[2])||!std::filesystem::equivalent(argv[2],argv[i]),"pool must not contain learner output");
                const std::string temp=std::string(argv[2])+".tmp";
                require(!std::filesystem::exists(temp)||!std::filesystem::equivalent(temp,argv[i]),"pool must not contain learner temporary output");
                auto opp=load_frozen(argv[i]);std::cout<<"pool["<<c.pool.size()<<"] path="<<std::quoted(argv[i])<<" games="<<opp->games<<" seed="<<opp->seed<<" fingerprint="<<std::hex<<fingerprint(opp->net)<<std::dec<<'\n';
                c.pool.push_back(std::move(opp->net));
            }
        }
        train(argv[2],c);
    }
    else if(cmd=="arena"&&argc>=6&&argc<=7){auto n=load_frozen(argv[2]);auto opp=argc==7?load_frozen(argv[6]):nullptr;std::visit([&](const auto& v){arena(v,std::stoi(argv[3]),std::stoull(argv[4]),argv[5],opp?&opp->net:nullptr);},n->net);}
    else if(cmd=="init"&&argc==4){require(!std::filesystem::exists(argv[2]),"checkpoint already exists");auto n=std::make_unique<Checkpoint>();n->seed=std::stoull(argv[3]);n->net=init(n->seed);save(argv[2],*n);}
    else {std::cerr<<"usage: neural-train selftest | init FILE SEED | train FILE GAMES SEED THREADS [BATCH EPSILON LAMBDA LR GUIDE IMITATION] [--pool FILE ...] | arena FILE BLOCKS SEED heuristic|random|mixed|net [OPPONENT]\n";return 2;}
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
