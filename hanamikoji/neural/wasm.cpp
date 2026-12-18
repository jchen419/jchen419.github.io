// Single-threaded inference bridge. Share the original v3 game/model code.
#define HANA3_INFERENCE_ONLY
#include "hana3.cpp"
#include <optional>
static Net weights{};
static optional<Eval> evaluation;
static string answer, analysis_answer, error_message;
static string format_choice(const Choices& c,int i){
 if(c.pending)return "take "+show(c.op[i]);
 const auto&m=c.mv[i];
 return string(A[m.a])+" "+(m.a==3?show(m.pr)+" | "+show(m.c-m.pr):show(m.c));
}
static uint32_t le32(const uint8_t* p){
 return uint32_t(p[0]) | (uint32_t(p[1])<<8) | (uint32_t(p[2])<<16) | (uint32_t(p[3])<<24);
}
extern "C" {
// Wire format: HANA3WGT, six little-endian u32 fields, then IEEE754 f32 weights.
int hana_load_weights(const uint8_t* bytes, size_t size){
 try{
  require(bytes && size==32+sizeof(Net),"incorrect weight file length");
  require(memcmp(bytes,"HANA3WGT",8)==0 && le32(bytes+8)==1 && le32(bytes+12)==1 &&
    le32(bytes+16)==IN && le32(bytes+20)==H1 && le32(bytes+24)==H2 && le32(bytes+28)==NP,
    "incompatible weight format or feature schema");
  // Keep the 80 KiB scratch buffer off the WASM stack.
  vector<float> values(NP);
  for(int i=0;i<NP;i++){uint32_t bits=le32(bytes+32+4*i);memcpy(&values[i],&bits,4);require(isfinite(values[i]),"non-finite network weight");}
  memcpy(&weights,values.data(),sizeof weights);evaluation.emplace(weights);error_message.clear();return 1;
 }catch(const exception& e){evaluation.reset();error_message=e.what();return 0;}
}
const char* hana_error(){return error_message.c_str();}
const char* hana_decide(const char* position){
 try{
  require(evaluation.has_value(),"weights not loaded");require(position,"missing position");
  istringstream in(position);auto pos=read_position(in);Choices c(pos.s);
  // Always greedy + exact-final; never enable timed or fixed-world rollouts in the webapp.
  auto r=search(pos.s,c,*evaluation,SearchCfg{},0);int i=r.ranks.front().idx;
  answer=format_choice(c,i);
  error_message.clear();return answer.c_str();
 }catch(const exception& e){error_message=e.what();return nullptr;}
}
// The same search and stable ordering as hana_decide, with no additional
// sampling and no change to the gameplay path. Move strings contain only
// fixed action/suit names, spaces and "|" (no JSON escaping required).
const char* hana_analyze(const char* position){
 try{
  require(evaluation.has_value(),"weights not loaded");require(position,"missing position");
  istringstream in(position);auto pos=read_position(in);Choices c(pos.s);
  auto r=search(pos.s,c,*evaluation,SearchCfg{},0);
  ostringstream out;out<<setprecision(numeric_limits<double>::max_digits10);
  out<<"{\"mode\":\""<<r.method<<"\",\"rank\":[";
  for(size_t k=0;k<r.ranks.size();k++){
   const auto&v=r.ranks[k];
   if(k)out<<',';
   out<<"{\"answer\":\""<<format_choice(c,v.idx)<<"\",\"score\":"<<v.score;
   if(r.method=="exact-final")
    out<<",\"win\":"<<v.win<<",\"loss\":"<<v.loss<<",\"worlds\":"<<v.n;
   out<<'}';
  }
  out<<"]}";analysis_answer=out.str();
  error_message.clear();return analysis_answer.c_str();
 }catch(const exception& e){error_message=e.what();return nullptr;}
}
}
#ifdef HANA3_NATIVE_TEST
// Optional native reference executable for the cross-target regression test.
int main(int argc,char**argv){
 try{
  require(argc==2||(argc==3&&string(argv[2])=="--analyze"),"usage: native-reference WEIGHTS [--analyze]");
  const auto solve=argc==3?hana_analyze:hana_decide;
  ifstream in(argv[1],ios::binary);
  require(bool(in),"cannot open weights");vector<uint8_t> bytes((istreambuf_iterator<char>(in)),{});
  if(!hana_load_weights(bytes.data(),bytes.size()))throw runtime_error(hana_error());
  string line,request;while(getline(cin,line)){
   if(!line.empty()){request+=line+'\n';continue;}if(request.empty())continue;
   auto out=solve(request.c_str());require(out,hana_error());cout<<out<<'\n';request.clear();
  }
  if(!request.empty()){auto out=solve(request.c_str());require(out,hana_error());cout<<out<<'\n';}
  return 0;
 }catch(const exception& e){cerr<<e.what()<<'\n';return 1;}
}
#endif
