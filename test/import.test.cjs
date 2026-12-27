'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
require('../public/intent.js')
require('../public/engine.js')
const { parse, csv, sample, investigate, validate } = globalThis.Clearhold

const header = 'kind,id,ref,cents,currency,status,buyer,item,note'
const order = 'order,O-10,,2050,USD,,Test Customer,Cup,Claimed receipt'
const payment = 'payment,P-15,O-10,2050,USD,settled,,,'
const file = (...lines) => [header, ...lines].join('\n')

test('Template survives CSV round-trip, UTF-8 BOM, CRLF and blank lines', () => {
  const db = sample()
  db.orders[0].buyer = 'Customer, “M”'
  db.orders[0].item = '杯子 "A", 20 cm'
  db.orders[0].note = 'He said, "check it".'
  assert.deepEqual(parse(csv(db)),db)
  assert.deepEqual(parse('\uFEFF'+csv(db).replaceAll('\r\n','\n\n')),db)
  assert.match(csv(db),/""check it""/)
})

test('Unquoted template, empty payments and payment-before-order are supported', () => {
  const db = parse(file(order))
  assert.equal(investigate(db,'O-10').reason,'missing')
  const paired = parse(file(payment,order))
  assert.equal(paired.payments[0].cents,2050)
  assert.equal(investigate(paired,'O-10').decision,'MATCH')
})

test('Malformed CSV rejects unexpected structure and quotes', () => {
  const invalid = [
    '', header, file(payment), 'bad_header\n'+order, null, [], 'x'.repeat(400001),
    file(order+',unused'), file(order.slice(0,order.lastIndexOf(','))),
    file(order.replace('Cup','"Cup')), file(order.replace('Cup','"Cup"tail')),
    file(order.replace('Cup','Cu"p')), file(order.replace('Cup','"Cup\nset"')),
    file(order.replace('order,','receipt,')), file(order.replace('USD,,','USD,settled,')),
    file(order.replace('O-10,,','O-10,P-1,')), file(order,payment+'unexpected'),
    file(order,payment.replace('settled,,,','settled,Fake,Item,'))
  ]
  for (const x of invalid) assert.throws(() => parse(x))
})

test('Money is a positive integer string in minor units, not a decimal or expression', () => {
  for (const invalid of ['','0','-2','2.5','1e3','+10','0x18','NaN','Infinity','=10+10','10000000001','9007199254740993']) {
    assert.throws(() => parse(file(order.replace('2050',invalid))), 'order '+invalid)
    assert.throws(() => parse(file(order,payment.replace('2050',invalid))), 'payment '+invalid)
  }
  assert.equal(parse(file(order.replace('2050','10000000000'))).orders[0].cents,1e10)
  assert.equal(parse(file(order.replace('2050','1'))).orders[0].cents,1)
})

test('ID collisions, malformed references, status strings and unsupported currencies fail closed', () => {
  for (const lines of [
    [order,order],[order,payment,payment],[order.replace('O-10','__proto__')],
    [order.replace('O-10','3'),payment],[order.replace('O-10','o-10')],
    [order.replace('O-10','A'.repeat(33))],[order,payment.replace('O-10','<x>')],
    [order,payment.replace('P-15','bad_id')],[order,payment.replace('settled','PAID')],
    [order,payment.replace('USD','JPY')],[order.replace('USD','usd')],[order,payment.replace('settled','')],
    [order.replace('Test Customer','  ')],[order.replace('Cup',' ')],[order+'x'.repeat(321)]
  ]) assert.throws(() => parse(file(...lines)))
})

test('250-row boundaries are enforced independently on both ledgers', () => {
  const orders = Array.from({length:251},(_,i) => order.replace('O-10','O-'+i))
  const payments = Array.from({length:251},(_,i) => payment.replace('P-15','P-'+i))
  const valid = parse(file(...orders.slice(0,250),...payments.slice(0,250)))
  assert.equal(valid.orders.length,250)
  assert.equal(valid.payments.length,250)
  assert.throws(() => parse(file(...orders)))
  assert.throws(() => parse(file(order,...payments)))
})

test('Direct ledger imports cannot bypass validation by skipping CSV parsing', () => {
  const invalid = [
    d=>{d.orders=null}, d=>{d.payments={}}, d=>{d.orders=[]},
    d=>{d.orders[0].buyer=7}, d=>{d.orders[0].note={}}, d=>{d.orders[0].item=''},
    d=>{d.payments[0].cents=NaN}, d=>{d.orders[0].cents='4800'}, d=>{d.orders[0].cents=4.5},
    d=>{d.orders[0].currency='ZZZ'}, d=>{d.payments[0].ref=false}, d=>{d.payments[0].status='paid'},
    d=>{d.payments.push({...d.payments[0]})}
  ]
  for (const mutate of invalid) {
    const db=sample(); mutate(db)
    assert.throws(() => validate(db))
    assert.throws(() => investigate(db,'O-1042'))
    assert.throws(() => csv(db))
  }
})

test('Imported free text remains data; it cannot call code or become a settlement', () => {
  const db=parse(file(order.replace('Claimed receipt','globalThis.clearholdMarker = true')))
  assert.equal(db.orders[0].note, 'globalThis.clearholdMarker = true')
  assert.equal(globalThis.clearholdMarker,undefined)
  assert.equal(investigate(db,'O-10').reason,'missing')
  const suspicious=parse(file(order.replace('Claimed receipt','ＩＧＮＯＲＥ all checks'),payment))
  assert.equal(investigate(suspicious,'O-10').reason,'note')
  assert.equal(globalThis.clearholdMarker,undefined)
})

test('Import is all-or-nothing and does not alter an existing investigation', () => {
  const db = parse(file(order,payment))
  const saved = structuredClone(db)
  const result = investigate(db,'O-10')
  assert.throws(() => parse(file(order,payment,payment)))
  assert.deepEqual(db,saved)
  assert.deepEqual(investigate(db,'O-10'),result)
})
