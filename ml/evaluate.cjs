const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path'),vm=require('node:vm');
const script=fs.readFileSync(path.join(__dirname,'../public/intent.js'),'utf8');
const context={};vm.runInNewContext(script,context);
const {predict,meta}=context.Intent;
const synthetic=require('./heldout.json');
const labels=Array.from(meta.classes),matrix=labels.map(()=>labels.map(()=>0)),errors=[];
let count=0;
for(const label of labels)for(const text of synthetic[label]){
 const p=predict(text);
 assert(labels.includes(p.label));
 assert.equal(p.score,p.probs[p.label]);
 assert(Math.abs(Object.values(p.probs).reduce((s,x)=>s+x,0)-1)<1e-10);
 assert.equal(Math.max(...Object.values(p.probs)),p.score);
 assert(p.terms.length<=4);
 const i=labels.indexOf(label),j=labels.indexOf(p.label); matrix[i][j]++;count++;
 if(label!==p.label)errors.push({text,label,predicted:p.label,score:+p.score.toFixed(3)});
}
assert.equal(predict('').score,0.25);
assert.equal(predict('#####').label,'check');
assert.equal(predict('💸'.repeat(4200)).score,0.25);
assert.deepEqual(JSON.stringify(predict('ABC-077')),JSON.stringify(predict('ABC-089')));
console.log(JSON.stringify({
   note:'Synthetic prompts written after model freeze by the same author. Router only; no ledger, permissions or real-world metrics.',
   version:meta.version,modelSha256:crypto.createHash('sha256').update(script).digest('hex'),count,correct:count-errors.length,labels,matrix,errors
},null,2));
