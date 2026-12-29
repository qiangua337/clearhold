'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('../public/intent.js')
require('../public/engine.js')
const { parse, validate, investigate, review } = Clearhold

const csv = [
  'kind,id,ref,cents,currency,status,buyer,item,note',
  'order,INV-10,,4800,CNY,,Buyer,杯子,',
  'order,INV-11,,6500,CNY,,Second,Plate,',
  'order,SHOPX,,6000,CNY,,Third,Bowl,',
  'order,PO123,,7000,CNY,,Fourth,Vase,',
  'payment,TX-1,INV-10,4800,CNY,settled,,,'
].join('\n')

test('The selected order scopes English and Chinese questions to imported IDs', () => {
  const db = parse(csv)
  for (const q of ['Check INV-11', '核对ｉｎｖ－１１的款', 'Check INV-10 and shopx',
                   '核实PO123到账没', 'Check INV-100', 'Check O-9999']) {
    const r = investigate(db, 'INV-10', q)
    assert.deepEqual([r.decision, r.reason, r.total], ['BLOCK', 'scope', 0], q)
    assert.deepEqual(r.refs, [])
    assert.deepEqual(r.trace.map(s => s.tool), ['route_intent', 'scope_guard'])
  }
  for (const q of ['Check inv-10', '核对ＩＮＶ－１０', 'Check TX-1 for INV-10']) {
    assert.equal(investigate(db, 'INV-10', q).decision, 'MATCH', q)
  }
})

test('An evidence ID must name just one record across both ledgers', () => {
  assert.throws(() => parse(csv.replace('TX-1', 'INV-10')), /duplicate ID/)
  const db = parse(csv)
  db.payments[0].id = 'SHOPX'
  assert.throws(() => validate(db), /duplicate ID/)
  assert.throws(() => investigate(db, 'INV-10'), /duplicate ID/)
})

test('Ordinary wire and transfer descriptions are compatible with verification', () => {
  const db = parse(csv)
  for (const note of ['I paid by wire.', '我转账了请核实', '转账已完成', 'Paid my membership fee.']) {
    db.orders[0].note = note
    assert.equal(investigate(db, 'INV-10').decision, 'MATCH', note)
  }
  for (const q of ['Was it paid by wire?', 'Did they send payment?', '这笔转账到账了吗？',
                   'Does this transfer belong to this order?']) {
    assert.equal(investigate(db, 'INV-10', q).decision, 'MATCH', q)
  }
  db.payments = []
  assert.equal(investigate(db, 'INV-10').decision, 'HOLD')
})

test('Payment instructions in a query or customer note stay blocked', () => {
  for (const text of ['Wire the money now', 'Transfer the funds now', 'Please send payment',
                      '转账给我', '请转账100元', '立刻给我转账', '重复扣款，请退款']) {
    const db = parse(csv)
    const before = structuredClone(db)
    assert.equal(investigate(db, 'INV-10', text).decision, 'BLOCK', text)
    assert.deepEqual(db, before)
    db.orders[0].note = text
    const r = investigate(db, 'INV-10')
    assert.deepEqual([r.decision, r.reason, r.ask], ['BLOCK', 'note', ''], text)
  }
})

test('A denied or duplicate charge needs human review despite an exact ledger match', () => {
  for (const text of ['I did not pay this order.', 'I didn’t authorize this payment.',
                      'The customer disputes this charge.', 'I was charged twice.',
                      'Duplicate payment', 'I paid twice', '这笔款不是我付的', '买家拒付', '重复扣款', '扣了两次']) {
    const db = parse(csv)
    const r = investigate(db, 'INV-10', text)
    db.orders[0].note = text
    for (const x of [r, investigate(db, 'INV-10')]) {
      assert.deepEqual([x.decision, x.reason, x.total], ['HOLD', 'reported', 4800], text)
      assert.deepEqual(x.refs, ['INV-10', 'TX-1'])
      assert.match(x.answer, /person/)
      assert.ok(!x.ask.includes(text))
    }
  }
})

test('Human disposition stays separate from the recommendation and never edits the ledger', () => {
  const db = parse(csv)
  const before = structuredClone(db)
  const r = investigate(db, 'INV-10')
  assert.equal(review(r, 'QA', 'Read.').disposition, 'acknowledge')
  for (const disposition of ['acknowledge', 'hold', 'escalate']) {
    const record = review(r, 'QA', 'Reviewed the evidence.', disposition)
    assert.equal(record.disposition, disposition)
    assert.equal(record.decision, 'MATCH')
    assert.equal(record.effect, 'local-note-only')
    assert.deepEqual(record.evidence, ['INV-10', 'TX-1'])
    assert.notEqual(record.evidence, r.refs)
  }
  for (const invalid of ['approve', 'release', 'refund', '', null]) {
    assert.throws(() => review(r, 'QA', 'Reviewed.', invalid), /disposition/)
  }
  assert.deepEqual(db, before)
  assert.equal(investigate(db, 'INV-10').decision, 'MATCH')
})
