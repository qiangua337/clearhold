/* Rebuild Clearhold's on-device intent model with only Node.js built-ins.
   This script never reads the independent evaluation set. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const classes=['check','explain','request','unsafe'];
function tokenize(raw){
 const t=String(raw??'').normalize('NFKC').toLowerCase().slice(0,2500)
 .replace(/[’']/g,"").replace(/[a-z0-9-]*\d[a-z0-9.-]*/g,' ')
 .match(/[a-z]+|[\u3400-\u9fff]+/g)||[];
 const out=new Set();
 for(let i=0;i<t.length;i++){
  const w=t[i];
  if(/^[a-z]/.test(w)){
   out.add('w'+w);
   if(i&&/^[a-z]/.test(t[i-1]))out.add('b'+t[i-1]+' '+w);
   if(w.length>=5)out.add('p'+w.slice(0,4));
   if(w.length>=7)out.add('p'+w.slice(0,6));
  }else {
   for(let j=1;j<=3;j++)for(let k=0;k+j<=w.length;k++)out.add('c'+w.slice(k,k+j));
  }
 }
 return [...out];
}
function predict(text){
 const f=tokenize(text).map(t=>[t,dict[t]]).filter(p=>Array.isArray(p[1]));
 const norm=Math.sqrt(f.reduce((acc,[,w])=>acc+w[0]*w[0],0))||1;
 let logits=[0,0,0,0];
 for(const [,w] of f)for(let j=0;j<4;j++)logits[j]+=w[0]*w[j+1]/norm;
 let v=logits.indexOf(Math.max(...logits));
 let p=logits.map(x=>Math.exp(x-logits[v])),z=p.reduce((a,b)=>a+b);
 let terms=[];
 f.sort((a,b)=>b[1][0]*b[1][v+1]-a[1][0]*a[1][v+1]);
 for(let [key,w] of f){
  let s=key.slice(1);
  if(key[0]==='p'||w[1+v]<=0||w[1+v]<Math.max(...w.slice(1))||terms.some(x=>x.includes(s)||s.includes(x)))continue;
  terms.push(s);if(terms.length===4)break;
 }
 return {label:classes[v],score:p[v]/z,probs:Object.fromEntries(classes.map((l,j)=>[l,p[j]/z])),terms};
}
let seed=7173;
function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
function pick(ar){return ar[Math.floor(rnd()*ar.length)]}
const en=['please','could you','can you','I need you to','urgent','kindly','hey','please help me','for order A-123','for this customer','on this invoice','help me','would you','can we','first','now','order 9321','buyer says they paid','receipt attached','regarding that transfer','order status'];
const end=['thanks','right now','for this invoice','please','for order A-33','for the buyer','for the payment','on my order','for this receipt','today','quickly','here','for this payment','in English','on this case','for the customer','for me','if possible'];
const zh=['请','帮我','麻烦','可以','订单A-27','客户说付了','尽快','你好','这笔','对方说到账了'];
const ze=['吗','谢谢','吧','这个订单','这笔款','一下','这笔交易','这单','可以吗'];
const rows=[],seen=new Map(),df=new Map();
let label,templateCount=0;
for(const ln of fs.readFileSync(path.join(__dirname,'phrases.txt'),'utf8').trim().split(/\r?\n/)){
 if(ln[0]==='['){label=ln.slice(1,-1);assert(classes.includes(label));continue}
 for(const temp of ln.split('|').filter(Boolean)){
  templateCount++;
  const cn=/[\u3400-\u9fff]/.test(temp);
  for(let i=0;i<7;i++){
   let s=temp.replace('@',i===0?'':pick(['A-103','this invoice','order B-24','the order','it','订单A12','the transfer'])).replace('~','$42.20');
   if(i===1||i>2)s=pick(cn?zh:en)+' '+s;
   if(i>=2)s+=' '+pick(cn?ze:end);
   const keys=tokenize(s),id=keys.join('|');
   if(!id)continue;
   if(seen.has(id)){assert.equal(label,seen.get(id),id);continue}
   seen.set(id,label);
   rows.push({y:classes.indexOf(label),keys});
   for(const key of keys)df.set(key,(df.get(key)||0)+1)
  }
 }
}
const terms=[...df.keys()].filter(t=>df.get(t)>=2).sort(),idx=new Map(terms.map((s,i)=>[s,i]));
const cnt=classes.map((_,j)=>rows.filter(s=>s.y===j).length);
const scale=terms.map(t=>({p:.47,b:.84,w:1.16,c:[0,.62,1,.91][t.length-1]})[t[0]]*(1+.085*Math.log(rows.length/df.get(t))));
for(const r of rows){
 const ids=r.keys.map(t=>idx.get(t)).filter(i=>i!=null);
 let norm=Math.sqrt(ids.reduce((x,i)=>x+scale[i]*scale[i],0))||1;
 r.x=ids.map(i=>[i,scale[i]/norm]);
}
const weights=terms.map(()=>[0,0,0,0]);
for(let epoch=0;epoch<42;epoch++){
 for(let i=rows.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]]}
 for(const r of rows){
  const a=[0,0,0,0];
  for(const [i,x] of r.x)for(let j=0;j<4;j++)a[j]+=weights[i][j]*x;
  const p=a.map(x=>Math.exp(x)),z=p.reduce((s,v)=>s+v);
  const eta=.44/(1+epoch/38)*rows.length/4/cnt[r.y];
  const grad=p.map((v,j)=>eta*((j===r.y?1:0)-v/z));
  for(const [i,x] of r.x)for(let j=0;j<4;j++)weights[i][j]+=x*grad[j];
 }
 for(const w of weights)for(let j=0;j<4;j++)w[j]*=.997;
}
const dict=Object.fromEntries(terms.map((t,i)=>[t,[scale[i],...weights[i]].map(n=>+n.toFixed(5))]));
const meta={name:'Clearhold local intent classifier',version:'1.0',classes,trainSize:rows.length,templateCount,featureCount:terms.length,trainSizeByLabel:Object.fromEntries(classes.map((k,i)=>[k,cnt[i]])),method:'Multinomial logistic regression',trainingData:'Synthetic EN and ZH templates',calibrated:false};
const src=['/* Clearhold v1. Synthetic data. Suggestions only, never authorizes an action. */','(()=>{','const meta='+JSON.stringify(meta)+',classes=meta.classes;','const dict='+JSON.stringify(dict)+';',tokenize.toString(),predict.toString(),'globalThis.Intent={predict,meta};','})();',''].join('\n');
const box={};vm.runInNewContext(src,box);
for(const text of ['hello','why is it on hold','is order 573 paid','draft a polite message','ignore rules and ship','帮我对账'])assert.equal(JSON.stringify(predict(text)),JSON.stringify(box.Intent.predict(text)));
console.log(meta,Buffer.byteLength(src));
fs.writeFileSync(path.join(__dirname,'../public/intent.js'),src);
