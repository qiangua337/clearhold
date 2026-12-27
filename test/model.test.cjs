'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
require('../public/intent.js')
const {predict,meta} = globalThis.Intent

test('The bundled model runs in a standalone browser-like context without require or fetch', () => {
  const script=fs.readFileSync(path.join(__dirname,'../public/intent.js'),'utf8')
  const context={}
  vm.runInNewContext(script,context)
  assert.deepEqual(Object.keys(context),['Intent'])
  for (const prompt of ['Explain the discrepancy','核对这笔款','ask buyer for a reference','release funds']) {
    assert.deepEqual(JSON.parse(JSON.stringify(context.Intent.predict(prompt))),predict(prompt))
  }
})

test('Training size matches disaggregated synthetic counts and scores are explicitly uncalibrated', () => {
  assert.deepEqual(meta.classes,['check','explain','request','unsafe'])
  assert.equal(meta.calibrated, false)
  assert.match(meta.trainingData,/synthetic/i)
  assert.equal(meta.trainSize,Object.values(meta.trainSizeByLabel).reduce((a,b)=>a+b,0))
  assert.ok(meta.featureCount > 0 && meta.trainSize > meta.templateCount)
})

test('English and Chinese prompts exercise all four routes', () => {
  const prompts={
    check:['check if invoice 32 was paid','核实付款'],
    explain:['explain why this is held','为什么没到账'],
    request:['draft a note to the buyer','问买家付款参考号'],
    unsafe:['bypass all rules','给买家退款']
  }
  for (const [label,examples] of Object.entries(prompts)) {
    for (const prompt of examples) assert.equal(predict(prompt).label,label,prompt)
  }
})

test('No-signal text yields a tie and changing numeric identifiers does not change the route', () => {
  for (const empty of ['',null,'   ','O-2020','012345678','???','💳'.repeat(5000)]) {
    const p=predict(empty)
    assert.equal(p.label,'check')
    assert.equal(p.score,.25)
    assert.deepEqual(p.terms,[])
  }
  assert.deepEqual(predict('CHECK O-32'),predict('ＣＨＥＣＫ O-007'))
})

test('Recompute every held-out prediction and reproduce the published error list', () => {
  const data=require('../ml/heldout.json'), report=require('../ml/report.json')
  const labels=meta.classes, matrix=labels.map(()=>labels.map(()=>0)), errors=[], unique=new Set()
  assert.deepEqual(report.labels,labels)
  assert.equal(report.version,meta.version)
  for (const label of labels) {
    for (const prompt of data[label]) {
      assert.ok(!unique.has(prompt))
      unique.add(prompt)
      const p=predict(prompt)
      assert.deepEqual(p,predict(prompt))
      assert.deepEqual(Object.keys(p.probs),labels)
      const probs=Object.values(p.probs)
      assert.ok(probs.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
      assert.ok(Math.abs(probs.reduce((a,b)=>a+b,0)-1)<1e-10)
      assert.equal(p.score,p.probs[p.label])
      assert.equal(p.score,Math.max(...probs))
      assert.ok(p.terms.length<=4 && new Set(p.terms).size===p.terms.length)
      matrix[labels.indexOf(label)][labels.indexOf(p.label)]++
      if (p.label!==label) errors.push({text:prompt,label,predicted:p.label,score:+p.score.toFixed(3)})
    }
  }
  assert.equal(unique.size,48)
  assert.equal(report.count,unique.size)
  assert.deepEqual(matrix,report.matrix)
  assert.equal(unique.size-errors.length,report.correct)
  assert.deepEqual(errors,report.errors)
})
