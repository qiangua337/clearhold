'use strict'
// Reproduce the public recorded run with three real processes and a fourth, uninterrupted control.
// This script never reads external ledgers. Passing --record replaces only the public demo receipt.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const assert=require('node:assert/strict')
const root=__dirname
const parent=path.join(root,'.clearhold')
fs.mkdirSync(parent,{recursive:true})
const dir=fs.mkdtempSync(path.join(parent,'drill-'))
const jobId='shift-07'
function execute(job,stopAfter){
 const r=cp.spawnSync(process.execPath,['omega/cli.mjs','--dir',dir,'--job',job,...(stopAfter?['--stop-after',String(stopAfter)]:[])],{encoding:'utf8',cwd:root})
 assert.equal(r.status,stopAfter?73:0,r.stderr)
 const events=r.stdout.trim().split('\n').map(s=>JSON.parse(s)).map(({packetPath,...e})=>e)
 const last=events.at(-1)
 assert.equal(last.jobId,job)
 assert.ok(last.runId)
 console.log('PID',r.pid,'exit',r.status,'·',events[0].type,'·',last.processed+'/'+last.total,'·',last.runId)
 return {jobId:job,runId:last.runId,status:stopAfter?'interrupted':'succeeded',processed:last.processed,total:last.total,events,pid:r.pid,exit:r.status,reused:last.type==='reused'}
}
const packetFile=job=>path.join(dir,'job-'+job,'packet.json')
const first=execute(jobId,2)
assert.equal(first.processed,2)
assert.equal(fs.existsSync(packetFile(jobId)),false)
const second=execute(jobId)
const packet=JSON.parse(fs.readFileSync(packetFile(jobId)))
const third=execute(jobId)
assert.ok(third.reused)
assert.equal(third.events.length,1)
assert.deepEqual(JSON.parse(fs.readFileSync(packetFile(jobId))),packet)
assert.equal(first.runId,second.runId)
assert.equal(second.runId,third.runId)
assert.equal(second.events[0].processed,2)
assert.equal(second.events[0].type,'resume')
const checked=[...first.events,...second.events].filter(e=>e.type==='checked')
assert.deepEqual(checked.map(e=>e.orderId),packet.orders.map(o=>o.id))
assert.equal(new Set(checked.map(e=>e.orderId)).size,7)
assert.equal(checked.length,7)
execute('uninterrupted')
const control=JSON.parse(fs.readFileSync(packetFile('uninterrupted')))
for(const key of ['orders','counts','effect','ledgerHash'])assert.deepEqual(control[key],packet[key])
const receipt={recorded:new Date().toISOString(),node:process.version,omega:require('./package-lock.json').packages['node_modules/@future-agi/omega-core'].version,first,second:{...second,packet},third,controlMatches:true}
if(process.argv.includes('--record'))fs.writeFileSync(path.join(root,'public/recovery.json'),JSON.stringify(receipt,null,2)+'\n')
console.log('Verified 7 unique decisions, no duplicate emitted orders, stable retry and parity with uninterrupted execution.',packet.counts)

