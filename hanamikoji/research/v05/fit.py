import json,glob,itertools,math,pathlib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import PolynomialFeatures
from sklearn.metrics import brier_score_loss,log_loss
from collections import defaultdict
from statistics import mean
P=pathlib.Path(__file__).parent
rows=[json.loads(l) for f in sorted(glob.glob(str(P/'logs/train*.jsonl'))) for l in open(f) if l.strip()]
assert len(rows)==4000 and len({r['i'] for r in rows})==4000
rows.sort(key=lambda r:r['i'])
v=[2,2,2,3,3,4,5]
def oriented(o,starter):return [2 if x is None else int(x!=starter) for x in o]
def key(a):return tuple(sorted(a[:3])+sorted(a[3:5])+a[5:])
def features(a):return [sum(a[i]==p for i in inds) for inds in [[0,1,2],[3,4],[5],[6]] for p in [0,1]]
def original(a):return .5+.5*(sum((.035*n+.055)*(1 if x==0 else -1 if x==1 else 0) for n,x in zip(v,a)))
sets=[[],[],[]]
for r in rows:
 if r['winner'] is None:continue
 # Fixed partition at game level: 60% train, 20% validation, 20% final held-out.
 part=0 if r['i']%5<3 else 1 if r['i']%5==3 else 2
 for s in r['path']:
  a=oriented(s['owners'],s['starter']); y=int(r['winner']==s['starter']);sets[part].append((a,y))
X=[np.asarray([features(a) for a,y in t]) for t in sets]; Y=[np.asarray([y for a,y in t]) for t in sets];keys=[[key(a) for a,y in t] for t in sets]
poly=PolynomialFeatures(2,include_bias=False);poly.fit(X[0]);
configs=[]
for degree in [1,2]:
 for c in [.005,.02,.1,.5,2]:
  for shrink in [0,20,80]:
   z=[x if degree==1 else poly.transform(x) for x in X]
   m=LogisticRegression(C=c,max_iter=1000).fit(z[0],Y[0]); pred=m.predict_proba(z[1])[:,1]; sums=defaultdict(lambda:[0,0]);
   for k,y in zip(keys[0],Y[0]):sums[k][0]+=int(y);sums[k][1]+=1
   if shrink:pred=np.array([(shrink*p+sums[k][0])/(shrink+sums[k][1]) for p,k in zip(pred,keys[1])])
   configs.append((brier_score_loss(Y[1],pred),degree,c,shrink))
configs.sort();print('Top validation configs',configs[:5]);_,degree,c,shrink=configs[0]
z=[x if degree==1 else poly.transform(x) for x in X]
model=LogisticRegression(C=c,max_iter=1000).fit(np.vstack(z[:2]),np.concatenate(Y[:2]));sums=defaultdict(lambda:[0,0]);
for k,y in zip(keys[0]+keys[1],np.concatenate(Y[:2])):sums[k][0]+=int(y);sums[k][1]+=1
def predict(a):
 x=np.asarray([features(a)]);x=x if degree==1 else poly.transform(x);p=model.predict_proba(x)[0,1];k=key(a)
 return float((shrink*p+sums[k][0])/(shrink+sums[k][1])) if shrink else float(p)
pred=np.array([predict(a) for a,y in sets[2]]);old=np.array([original(a) for a,y in sets[2]])
report={'training_matches':sum(r['i']%5<4 for r in rows),'heldout_matches':sum(r['i']%5==4 for r in rows),'training_positions':len(sets[0])+len(sets[1]),'heldout_positions':len(sets[2]),'degree':degree,'C':c,'shrink':shrink,'model_brier':float(brier_score_loss(Y[2],pred)),'old_brier':float(brier_score_loss(Y[2],old)),'model_logloss':float(log_loss(Y[2],pred)),'old_logloss':float(log_loss(Y[2],old)),'unique_training_configs':len(sums),'draws':sum(r['winner'] is None for r in rows)}
print(json.dumps(report,indent=2));
# All 274 canonical nonterminal configs, relative to next starting seat.
vals={}
for a in itertools.product(range(3),repeat=7):
 if any(sum(v[i] for i in range(7) if a[i]==p)>=11 or a.count(p)>=4 for p in [0,1]):continue
 k=key(list(a));s=''.join(map(str,k));
 if s not in vals:vals[s]=round(float(np.clip(2*predict(list(k))-1,-.95,.95)),6)
assert len(vals)==274
report['canonical_states']=len(vals)
(P/'continuation-fit.json').write_text(json.dumps(report,indent=2)+'\n')
(P/'continuation-model.cjs').write_text('"use strict";\n// Fitted from v0.2 self-play; estimates 2P(win)-1 for the next starter.\nconst table=Object.freeze('+json.dumps(vals,separators=(',',':'),sort_keys=True)+');\nfunction value(owners,me,starter){\n  const a=owners.map(x=>x===null?2:Number(x!==starter));\n  const k=a.slice(0,3).sort().concat(a.slice(3,5).sort(),a.slice(5)).join("");\n  const x=table[k];if(x===undefined)throw Error("Nonterminal continuation expected");\n  return starter===me?x:-x;\n}\nmodule.exports={value,table};\n')
for p in [0,1,2]:
 print('Data part',p,len(sets[p]),'states',len(set(keys[p])))
for a in [[2]*7,[0,0,0,2,2,2,2],[2,2,2,0,0,2,2],[0,2,2,2,0,2,0],[1,2,2,2,1,2,1]]:print('Example',a,'old',round(original(a),3),'new',round(predict(a),3))
