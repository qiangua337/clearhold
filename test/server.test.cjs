'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { Readable, Writable } = require('node:stream')
const { finished } = require('node:stream/promises')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHandler } = require('../serve.cjs')
const { available } = require('../job-server.cjs')
require('../public/engine.js')
const request = { csv:Clearhold.csv(Clearhold.sample()), jobId:'web-test', stopAfter:2 }
const host = '127.0.0.1:49152'
const origin = 'http://'+host

// Exercise the handler without opening a listening socket or touching the user's job store.
async function call(handle, url, { method='GET', body='', headers={}, remoteAddress='127.0.0.1' } = {}) {
  const req = Readable.from([Buffer.from(body)])
  req.method = method
  req.url = url
  req.socket = { localPort:49152, remoteAddress }
  req.headers = { host, ...headers }
  req.headersDistinct = Object.fromEntries(Object.entries(req.headers).map(([key,value]) => [key,[value]]))
  const chunks = []
  const res = new Writable({ write(chunk, encoding, next) { chunks.push(chunk); next() } })
  res.writeHead = (status, fields = {}) => Object.assign(res, { status, fields })
  await handle(req, res)
  await finished(res)
  const data = Buffer.concat(chunks)
  assert.equal(res.fields['Access-Control-Allow-Origin'], undefined)
  return { status:res.status, headers:res.fields, data, json:() => JSON.parse(data.toString()) }
}
function post(handle, input, headers = {}) {
  return call(handle, '/batch', {
    method:'POST', headers:{ origin, 'content-type':'application/json', ...headers },
    body:typeof input === 'string' ? input : JSON.stringify(input)
  })
}

test('Only exact loopback host, origin, method and JSON requests may start a batch', async () => {
  const handle = createHandler({ run:() => assert.fail('Unexpected job') })
  assert.deepEqual((await call(handle,'/omega-status')).json(), { enabled:available() })
  assert.equal((await call(handle,'/omega-status',{ remoteAddress:'192.0.2.1' })).status,403)
  for (const headers of [
    { host:'example.org' }, { host:'127.0.0.1:80' }, { origin:'null' },
    { origin:undefined }, { origin:origin+'.example.org' }, { origin:'https://'+host }
  ]) assert.equal((await post(handle,request,headers)).status,403)
  assert.equal((await post(handle,request,{ 'content-type':'text/plain' })).status,415)
  assert.equal((await call(handle,'/batch')).status,405)
  assert.equal((await call(handle,'/batch',{ method:'OPTIONS' })).status,405)
  assert.equal((await call(handle,'/batch?x=1',{ method:'POST' })).status,405)
})

test('Reject oversized, malformed and path-bearing batch inputs', async () => {
  const handle = createHandler({ run:() => assert.fail('Unexpected job') })
  assert.equal((await post(handle,'x'.repeat(1300000))).status,413)
  assert.equal((await post(handle,'{')).status,400)
  for (const fields of [
    { csv:1 }, { csv:'x'.repeat(400001) }, { jobId:'../demo' }, { jobId:'C:\\test' },
    { jobId:'a'.repeat(65) }, { dir:'docs' }, { stopAfter:-1 }, { stopAfter:1.5 }
  ]) assert.equal((await post(handle,{ ...request,...fields })).status,400)
})

test('Static files stay in docs and MP4 byte ranges return the requested bytes', async () => {
  const handle = createHandler()
  for (const url of ['/../package.json','/%2e%2e/serve.cjs','/.clearhold/web/packet.json','//index.html','http://example.org/demo.mp4']) {
    assert.equal((await call(handle,url)).status,404)
  }
  assert.match((await call(handle,'/?v=1')).headers['Content-Type'],/^text\/html/)
  const head = await call(handle,'/demo.mp4',{ method:'HEAD' })
  const size = head.headers['Content-Length']
  assert.equal(head.data.length,0)
  assert.equal(head.headers['Accept-Ranges'],'bytes')
  const video = range => call(handle,'/demo.mp4',{ headers:{ range } })
  const part = await video('bytes=3-17')
  assert.equal(part.status,206)
  assert.equal(part.headers['Content-Range'],'bytes 3-17/'+size)
  const fd = fs.openSync(path.join(__dirname,'../docs/demo.mp4'),'r')
  const expected = Buffer.alloc(15)
  try { fs.readSync(fd,expected,0,15,3) } finally { fs.closeSync(fd) }
  assert.deepEqual(part.data,expected)
  assert.equal((await video('bytes=-8')).data.length,8)
  assert.equal((await video('bytes='+size+'-')).status,416)
})

test('Concurrent submissions run serially and worker errors do not expose paths', { skip:!available() }, async () => {
  let count = 0, overlap = false
  const handle = createHandler({ async run() {
    if (++count > 1) overlap = true
    await new Promise(resolve => setImmediate(resolve))
    count--
    throw new Error(__dirname)
  } })
  const results = await Promise.all([post(handle,request),post(handle,request)])
  assert.equal(overlap,false)
  for (const result of results) {
    assert.equal(result.status,500)
    assert.deepEqual(result.json(),{ error:'Batch worker failed.' })
  }
})

test('Batch stops after committed checks and another process resumes the same Omega run', { skip:!available() }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'clearhold-server-'))
  t.after(() => fs.rmSync(dir,{ recursive:true,force:true }))
  const handle = createHandler({ dir })
  const stopped = await post(handle,request)
  assert.equal(stopped.status,200)
  const first = stopped.json()
  assert.equal(first.status,'interrupted')
  assert.equal(first.processed,2)
  assert.equal(first.total,7)
  assert.ok(first.runId)
  assert.deepEqual(first.events.map(e => e.type),['start','checked','checked'])
  assert.equal(first.packet,undefined)
  const completed = await post(handle,{ ...request,stopAfter:0 })
  assert.equal(completed.status,200)
  const final = completed.json()
  assert.equal(final.status,'succeeded')
  assert.notEqual(final.pid,first.pid)
  assert.equal(final.runId,first.runId)
  assert.equal(final.events[0].type,'resume')
  assert.equal(final.events[0].processed,2)
  assert.equal(final.events.filter(e => e.type === 'checked').length,5)
  assert.equal(final.packet.orders.length,7)
  assert.doesNotMatch(completed.data.toString(),/packetPath|\.sqlite|Mara Chen/)
  const again = (await post(handle,request)).json()
  assert.equal(again.reused,true)
  assert.deepEqual(again.packet,final.packet)
  const changed = await post(handle,{ ...request,csv:request.csv.replace('Mara Chen','Sam') })
  assert.equal(changed.status,409)
  assert.equal((await post(handle,{ ...request,csv:'bad csv' })).status,400)
})
