'use strict'
// One-command test: give Omega only a new CSV, withhold the independent answer key until scoring.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process')
const {generate}=require('./new.cjs'), {verify}=require('./check.cjs'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const seed=process.argv[2]||String(Date.now())
const {ledger,truth}=generate(seed)
const stop=Number(process.argv[3]||Math.ceil(truth.orders.length/2))
if(!Number.isInteger(stop)||stop<1||stop>=truth.orders.length)throw Error('Pick an integer between 1 and '+(truth.orders.length-1))
fs.mkdirSync(path.join(root,'.clearhold'),{recursive:true})
const folder=fs.mkdtempSync(path.join(root,'.clearhold','challenge-'))
const csv=path.join(folder,'input.csv'),file=path.join(folder,'job-trial','packet.json')
fs.writeFileSync(csv,ledger,{flag:'wx',mode:0o600})
function run(stop){
 const r=spawnSync(process.execPath,['omega/cli.mjs','--csv',csv,'--dir',folder,'--job','trial',...(stop?['--stop-after',String(stop)]:[])],{cwd:root,encoding:'utf8'})
 assert.equal(r.status,stop?73:0,r.stderr)
 const data=r.stdout.trim().split('\n').map(s=>JSON.parse(s))
 console.log('pid',r.pid,'exit',r.status,data[0].type,data[0].runId,data.at(-1).processed+'/'+truth.orders.length)
 return data
}
const before=run(stop)
assert.equal(before.at(-1).processed,stop)
assert.ok(!fs.existsSync(file))
const after=run()
assert.equal(after[0].type,'resume')
assert.equal(after[0].processed,stop)
const packet=JSON.parse(fs.readFileSync(file,'utf8'))
const checks=[...before,...after].filter(e=>e.type==='checked')
assert.ok(checks.every(t=>t.runId===packet.runId))
assert.deepEqual(checks.map(t=>t.orderId),truth.orders.map(o=>o.id))
const result=verify(truth,packet)
const fault=structuredClone(packet)
fault.orders[0].settledCents++
assert.throws(()=>verify(truth,fault),/settledCents mismatch/)
const report={seed,stop,...result,checks:checks.length,mutatedCentRejected:true}
fs.writeFileSync(path.join(folder,'report.json'),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report))

