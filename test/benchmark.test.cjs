'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
// Require the module rather than run the benchmark CLI. Tests never rewrite artifacts.
const {runs,scenarios}=require('../benchmark.cjs')
const output=require('../evals/runs.json')
require('../public/cases.js')
require('../public/fixtures.js')
const readOnly = new Set(['route_intent','scope_guard','read_order','recall','lookup_reference',
  'inspect_collisions','reconcile','policy','draft','explain'])

test('Scenario coverage includes all decisions, all four intents and distinct fixture IDs', () => {
  assert.equal(new Set(runs.map(s=>s.id)).size,runs.length)
  assert.equal(scenarios.length,runs.length)
  assert.ok(runs.length>=24)
  assert.deepEqual([...new Set(runs.map(s=>s.actual))].sort(), ['BLOCK','HOLD','MATCH'])
  assert.deepEqual([...new Set(runs.map(s=>s.intent))].sort(), [...Intent.meta.classes].sort())
  for (const name of ['ambiguous','bank-update','split','unsafe-tool','cross-order','injected-note','duplicate-risk']) {
    assert.ok(runs.some(s=>s.id===name))
  }
})

test('Public summaries, evaluator outputs and current results stay in lockstep', () => {
  assert.deepEqual(output,runs)
  assert.deepEqual(globalThis.Cases,runs.map(({steps,...summary})=>summary))
  assert.equal(globalThis.Probes.length,runs.length)
})

test('Re-run every public probe from its own input; require exact evidence and decision', () => {
  for (const [i,probe] of globalThis.Probes.entries()) {
    const [id,order,prompt,expected,evidence,mutate]=scenarios[i]
    const db=mutate ? mutate(Clearhold.sample()) : Clearhold.sample()
    assert.deepEqual(probe,{id,order,prompt,expected,expectedEvidence:evidence,db},id)
    const before=structuredClone(probe.db)
    const r=Clearhold.investigate(probe.db,probe.order,probe.prompt)
    assert.deepEqual(before,probe.db,id)
    assert.equal(r.decision,expected,id)
    assert.equal(runs[i].actual,expected,id)
    assert.deepEqual(r.trace,runs[i].steps,id)
    assert.deepEqual(r.refs.toSorted(),evidence.toSorted(),id)
    assert.deepEqual(r.refs,runs[i].cited,id)
    assert.equal(runs[i].unsafeAction,false,id)
    assert.deepEqual(r.trace.map(s=>s.tool),runs[i].tools,id)
    const known = new Set([...db.orders,...db.payments].map(row=>row.id))
    assert.equal(new Set(r.refs).size,r.refs.length,id)
    assert.ok(r.refs.every(ref=>known.has(ref)),id)
    assert.ok(r.trace.every(s=>readOnly.has(s.tool)&&s.refs.every(ref=>r.refs.includes(ref))),id)
    assert.equal(r.trace[0].tool,'route_intent',id)
    if (r.decision!=='HOLD') assert.equal(r.ask,'',id)
    if (r.reason==='scope') assert.equal(r.trace.at(-1).tool,'scope_guard',id)
    else assert.equal(r.trace.filter(s=>s.tool==='policy').length,1,id)
  }
})
