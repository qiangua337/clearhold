'use strict'
function recoveryLab({safe,btn,badge,file,refresh,repo,openLedger}) {
 const M=Clearhold
 let live=false,source=null,stage=0,logs=[],busy=false,err='',cut=2,mode='sample',input=M.csv(M.sample()),jobId=newId()
 const stepOptions=()=>M.parse(input).orders
 function newId(){return 'shift-'+Array.from(crypto.getRandomValues(new Uint8Array(7)),b=>b.toString(16).padStart(2,'0')).join('')}
 const stateKey='clearhold.latest-sample-v2'
 const local=location.hostname==='127.0.0.1'||location.hostname==='localhost'
 async function init(){
   if(local)try{
     const res=await fetch('./omega-status',{cache:'no-store'})
     if(res.ok)live=(await res.json()).enabled===true
   }catch{}
   try{
     source=await (await fetch('./recovery.json',{cache:'no-store'})).json()
     if(!live)jobId=source.first.jobId
   }catch{if(!live)err='Could not open the saved run. Start the local app to run the drill.'}
   if(live)try{
     const old=JSON.parse(localStorage.getItem(stateKey))
     if(old?.stage===1&&old.logs?.[0]?.status==='interrupted'&&old.logs[0].total===stepOptions().length&&validMarker(old.logs[0])){
      logs=old.logs;stage=1;cut=old.cut;jobId=old.logs[0].jobId
     }
   }catch{}
   refresh()
 }
 function validMarker(l){
   return /^shift-[a-z0-9]{8,18}$/.test(l?.jobId)&&/^workflow_run_[a-z0-9-]+$/i.test(l?.runId)&&Number.isSafeInteger(l?.pid)&&Number.isSafeInteger(l?.processed)&&l.processed>0&&l.processed<l.total&&Array.isArray(l.events)&&l.events.every(e=>!e.orderId||(/^[A-Z][A-Z0-9-]{1,31}$/.test(e.orderId)&&['MATCH','HOLD','BLOCK'].includes(e.decision)))
 }
 async function markerKey(){
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))
   return 'clearhold.desk.'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
 }
 async function use(db){
   if(!live||busy)return
   fresh(M.csv(db),'desk')
   busy=true
   try{
     const saved=JSON.parse(localStorage.getItem(await markerKey()))
     if(validMarker(saved)&&saved.total===stepOptions().length){
       jobId=saved.jobId;stage=1;logs=[saved];cut=saved.processed
     }
   }catch{}finally{busy=false;refresh()}
 }
 function remember(){
   if(!live||mode!=='sample')return
   try{if(stage===1)localStorage.setItem(stateKey,JSON.stringify({stage,logs,cut}));else localStorage.removeItem(stateKey)}catch{}
 }
 function fresh(s=input,m=mode){
   logs=[];stage=0;err='';input=s;mode=m;jobId=live?newId():source?.first.jobId||'shift-07'
   cut=Math.min(2,Math.max(1,stepOptions().length-1));remember()
 }
 async function run(full=false){
   if(busy||stage===3)return
   busy=true;err='';refresh()
   try{
    let result
    if(live){
     const res=await fetch('./batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({csv:input,jobId,stopAfter:stage||full||stepOptions().length===1?0:cut})})
     result=await res.json()
     if(!res.ok||result.error)throw Error(result.error||'Worker unavailable. Keep the job ID and try again.')
    }else{
     if(!source)throw Error('No saved receipt. Please reload.')
     result=[source.first,source.second,source.third][stage]
    }
    const old=logs.at(-1)
    if(!result?.runId||result.jobId!==jobId||old&&result.runId!==old.runId)throw Error('The workflow identifier changed. Inspect the local job before continuing.')
    if(result.status==='succeeded'&&(!result.reused||!logs.some(l=>l.packet))){
     const packet=result.packet
     const ids=new Set(packet.orders.map(o=>o.id))
     if(packet.runId!==result.runId||packet.orders.length!==ids.size||ids.size!==result.total||!stepOptions().every(o=>ids.has(o.id)))throw Error('Incomplete or duplicated handoff. Check the saved job.')
    }
    logs.push(result);stage=result.reused?3:result.status==='interrupted'?1:2
    remember()
    if(live&&mode==='desk')try{
      const key=await markerKey()
      if(stage===1){
        const {jobId,runId,processed,total,pid,status}=result
        localStorage.setItem(key,JSON.stringify({jobId,runId,processed,total,pid,status,events:[]}))
      }else localStorage.removeItem(key)
    }catch{}
   }catch(e){err=e.message}
   finally{busy=false;refresh()}
 }
 function view(){
   const orders=stepOptions(),n=orders.length,last=logs.at(-1)
   const packet=logs.find(r=>r.packet)?.packet
   const ready=last?.processed||0,stopped=stage===1,finished=stage>=2,first=logs[0]
   const split=first?.status==='interrupted'?first.processed:0
   const work=logs.flatMap(l=>l.events.filter(e=>e.type==='checked'))
   const meta=stage===0?'Ready to reconcile':stopped?'Worker stopped':stage===3?'Receipt reused':'Handoff ready'
   const subtitle=stage===0?'Each order becomes a checkpoint. Stop the worker and pick up on the next order.':stopped?'The process exited with code 73. Omega kept the last confirmed order in SQLite.':stage===3?'The completed job returned its existing receipt without another order check.':split?'The next worker picked up at '+orders[split]?.id+'. Every order appears once.':'All orders checked. Inspect the handoff below.'
   const mainLabel=live?(stopped?'Resume job':stage===2?'Verify retry':n===1?'Run order':'Run & interrupt'):(stopped?'Replay recovery':stage===2?'Replay retry':'Replay interruption')
   const lane=orders.map((o,i)=>'<div class="segment '+(i<ready?(i<split?'saved':'resumed'):'')+'" title="'+o.id+'"></div>').join('')
   const jump=live?(mode==='sample'?'Runs on this computer. Use synthetic records. Local job files persist under .clearhold/web.':'After reloading, import the same CSV and choose Use desk ledger to recover an interrupted batch. Local files persist under .clearhold/web.'):'Recorded on '+(source?.recorded?.slice(0,10)||'a local machine')+'. This page replays saved output. Run the public repo for live workers and custom CSVs.'
   return `<div class="headline"><div><h1>Recovery lab</h1><p>Stop a payment review mid-shift. Finish it without starting over.</p></div>
   <div class="actions">${live?btn('lab-use','Use desk ledger','FileUp','plain'):''}${btn('lab-new',live?'New sample':'Restart replay','RotateCcw','plain')}${btn('lab-how','Run locally','ArrowUpRight')}</div></div>
   <section class="lab-top">
    <div class="runhead"><span class="lab-chip">${live?'LIVE WORKER':'RECORDED RUN'}</span><span>Future AGI Omega &nbsp; / &nbsp; SQLite</span><span class="job-key mono">${safe(jobId)}</span></div>
    <div class="lab-body"><div><h2 aria-live="polite">${busy?'Working…':meta}</h2><p>${safe(subtitle)}</p></div><div class="fraction">${ready}<small> / ${n} orders</small></div></div>
    <div class="lane" style="--n:${n}" aria-label="${ready} of ${n} orders completed">${lane}</div>
    <div class="lab-keys"><span>Saved before stop</span><span>Finished</span><span>Pending</span></div>
    <div class="run-control">
    <div class="id-block">${last?'<span>RUN ID</span> <code>'+safe(last.runId)+'</code>':'<span>INPUT</span> '+(mode==='sample'?'Pine &amp; Clay · synthetic ledger':'Current desk snapshot')+' · '+n+' orders'}</div>
    <div class="actions">${!stage&&live&&n>1?'<label>Stop after <input type="number" id="stop-at" min="1" max="'+(n-1)+'" step="1" value="'+cut+'"></label>':''}
    ${!stage&&live&&n>1?btn('lab-full','Run all'):''}
    ${stage===3?btn('lab-restart',live?'New job':'Start over','RotateCcw','lab-go'):btn('lab-run',busy?'Working…':mainLabel,'ArrowRight','lab-go')}</div>
    </div></section>${err?'<p role="alert" class="lab-error">'+safe(err)+'</p>':''}
    <div class="lab-note">${safe(jump)}</div>
    <div class="lab-layout">
     <section class="panel lab-table"><div class="title"><h3>Order handoff</h3>${packet?btn('lab-save','Export packet','Download','plain'):'<span class="count">Read-only</span>'}</div>
     ${packet?'<div class="totals">'+['MATCH','HOLD','BLOCK'].map(d=>'<span class="dot '+d+'">'+packet.counts[d]+' '+d.toLowerCase()+'</span>').join('')+'</div>':''}
     ${orders.map((o,i)=>{
      const r=packet?.orders[i],decision=r?.decision||work.find(e=>e.orderId===o.id)?.decision
      const route=i>=ready?'Waiting':i<split?'Saved':split?'Resumed':'Checked'
      const item='<div class="hand-row"><b class="mono">'+o.id+'</b><span>'+safe(o.item)+'</span><small>'+route+'</small>'+(decision?badge(decision):'<span class="waiting">'+(i<ready?'On disk':'Pending')+'</span>')+'</div>'
      return r?'<details><summary>'+item+'</summary><div class="e-detail"><b>'+safe(r.headline)+'</b><p>'+safe(r.answer)+'</p><p>Evidence · '+r.refs.join(', ')+'</p>'+(r.ask?'<p>Unsent · '+safe(r.ask)+'</p>':'')+'</div></details>':item
     }).join('')}</section>
     <section class="panel trail"><div class="title"><h3>Worker history</h3>${btn('lab-receipt','JSON','Download','plain')}</div>
     ${logs.length?logs.map((l,i)=>{
      const steps=l.events.filter(e=>e.type==='checked')
      return '<article><b>'+(l.reused?'Retry':l.status==='interrupted'?'Interrupted':i?'Resumed':'Finished')+'</b> <code>PID '+l.pid+'</code><p>'+(steps.length?steps.length+' checks · '+steps[0].orderId+' to '+steps.at(-1).orderId:l.status==='interrupted'?l.processed+' checks saved to disk':'No new checks')+'</p><small>'+(l.status==='interrupted'?'Exit 73 · state persisted':l.reused?'Previous packet reused':'Exit 0 · '+l.processed+' unique orders')+'</small></article>'
     }).join(''):'<article><b>Try an interruption</b><p>Stop after two checks. Then start a new process with the same job ID and compare its work.</p></article>'}
     <div class="pad"><b>${finished?(new Set(packet?.orders.map(o=>o.id)).size||0)+' distinct records':stopped?'No packet released':'What survives a restart?'}</b>
     <p>${finished?'The packet contains evidence and next steps for a person. No payment or shipment was changed.':'Only committed checks count. A changed ledger needs a fresh job ID.'}</p>
     <a href="${repo}/tree/main/omega" target="_blank" rel="noopener">Inspect the workflow ↗</a></div></section>
    </div>`
 }
 function act(op){
   if(busy)return
   if(op==='lab-how')openLedger('Run a live worker',`<p>Clone the public repository. In the repository folder, use Node.js 24 and run these commands.</p><pre>npm ci\nnpm run drill\nnpm start</pre><p>Open 127.0.0.1:54621 and choose Recovery lab. To try your own test data, import a synthetic ledger at the desk first, then select Use desk ledger.</p><a href="${repo}#live-test" target="_blank" rel="noopener">Setup &amp; new CSV challenge ↗</a>`)
   else if(op==='lab-new'){fresh(M.csv(M.sample()),'sample');refresh()}
   else if(op==='lab-restart'){fresh();refresh()}
   else if(op==='lab-run'||op==='lab-full'){
    const inputN=document.querySelector('#stop-at')
    if(op==='lab-run'&&inputN){if(!inputN.value||!inputN.reportValidity()){inputN.focus();return}cut=Number(inputN.value)}
    run(op==='lab-full')
   }
   else if(op==='lab-save') file('handoff-'+jobId+'.json',logs.find(l=>l.packet)?.packet)
   else if(op==='lab-receipt'){
    if(!logs.length){openLedger('No events yet','<p>Run a batch first to collect the process history.</p>');return}
    file('workers-'+jobId+'.json',{jobId,logs})
   }
 }
 return {init,view,act,get busy(){return busy},use}
}
