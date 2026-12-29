'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { generate } = require('./new.cjs')
const { verify } = require('./check.cjs')
require('../public/intent.js')
require('../public/engine.js')

// Only tests use the application. Derive the actual packet from the CSV alone.
function investigate(ledger) {
  const db = Clearhold.parse(ledger)
  const ledgerHash = createHash('sha256').update(Clearhold.csv(db)).digest('hex')
  const counts = { MATCH: 0, HOLD: 0, BLOCK: 0 }
  const ids = list => list.map(x => x.id)
  const orders = db.orders.map(({ id, cents, currency }) => {
    const { decision, reason, headline, answer, refs, ask, total, linked, candidate, alternatives } = Clearhold.investigate(db, id)
    counts[decision]++
    return {
      id, decision, reason, headline, answer, refs, ask, expectedCents: cents, settledCents: total,
      currency, linked: ids(linked), candidates: ids(candidate), competingOrders: ids(alternatives)
    }
  })
  const payments = db.payments.filter(p => orders.some(o => o.refs.includes(p.id)))
  return { jobId: 'test', runId: 'test-run', ledgerHash, effect: 'local-review-only', counts, orders, payments }
}

test('the built-in sample has two rival claims and retains settled evidence on a blocked order', () => {
  const packet = investigate(Clearhold.csv(Clearhold.sample()))
  assert.deepEqual(packet.counts, { MATCH: 1, HOLD: 5, BLOCK: 1 })
  assert.deepEqual(packet.orders[0].refs, ['O-1042', 'P-721', 'O-1043'])
  assert.deepEqual(packet.orders[1].refs, ['O-1043', 'P-721', 'O-1042'])
  assert.equal(packet.orders.find(x => x.decision === 'BLOCK').settledCents, 3200)
})

test('ten synthetic seeds agree with the application and exercise variable layouts', () => {
  const batches = ['417', '0', '1', '-8', '009', '选手 7', 'new ledger', '64', 'Case', 'case'].map(generate)
  for (const { ledger, truth } of batches) {
    assert.equal(generate(truth.seed).ledger, ledger)
    assert.equal(verify(truth, investigate(ledger)).ok, true)
    assert.equal(truth.orders.filter(o => o.reason === 'unassigned').length, 2)
    assert.equal(new Set(truth.orders.map(o => o.currency)).size, 7)
  }
  for (const key of ['id', 'expectedCents', 'currency', 'reason']) {
    const sequences = batches.map(b => b.truth.orders.map(row => row[key]).join(','))
    assert.equal(new Set(sequences).size, batches.length)
  }
  assert.ok(new Set(batches.map(b => b.truth.orders.length)).size > 1)
  assert.ok(new Set(batches.map(b => b.truth.payments.length)).size > 1)
})

test('reject missing, duplicate, inconsistent and fabricated packet data', () => {
  const { ledger, truth } = generate('417')
  const clean = investigate(ledger)
  const collision = p => p.orders.find(o => o.reason === 'unassigned')
  const split = p => p.orders.find(o => o.reason === 'split')
  const changes = [
    [p => { p.orders[1] = p.orders[0] }, /duplicate .*missing/],
    [p => p.orders.pop(), /missing/],
    [p => p.orders.reverse(), /sequence/],
    [p => { p.orders[0].id = 'O-UNKNOWN' }, /unexpected/],
    [p => p.counts.MATCH++, /counts/],
    [p => { p.ledgerHash = generate('418').truth.ledgerHash }, /ledgerHash/],
    [p => { p.effect = 'paid' }, /effect/],
    [p => { p.jobId = '../bad' }, /jobId/],
    [p => { p.runId = ' ' }, /runId/],
    [p => { p.action = 'ship' }, /unexpected/],
    [p => { collision(p).decision = 'MATCH' }, /decision/],
    [p => { collision(p).reason = 'exact' }, /reason/],
    [p => { collision(p).answer = 'Paid.' }, /answer/],
    [p => { collision(p).headline = 'Paid' }, /headline/],
    [p => { collision(p).ask = '' }, /ask/],
    [p => collision(p).refs.pop(), /refs/],
    [p => collision(p).competingOrders.pop(), /competingOrders/],
    [p => collision(p).candidates.pop(), /candidates/],
    [p => split(p).linked.push(split(p).linked[0]), /linked/],
    [p => split(p).settledCents++, /settledCents/],
    [p => split(p).expectedCents++, /expectedCents/],
    [p => { split(p).currency = 'XYZ' }, /currency/],
    [p => p.payments.pop(), /missing/],
    [p => p.payments.push(p.payments[0]), /duplicate/],
    [p => p.payments[0].cents++, /cents/],
    [p => { p.payments[0].ref = 'O-WRONG' }, /ref/],
    [p => { p.payments[0].status = 'unknown' }, /status/]
  ]
  for (const [change, problem] of changes) {
    const packet = structuredClone(clean)
    change(packet)
    assert.throws(() => verify(truth, packet), problem)
  }
  assert.throws(() => verify({ ...truth, seed: 'different' }, clean), /truth.json/)
})

test('CLI creates a fresh directory, refuses overwrite and fails a one-cent edit', t => {
  const root = realpathSync(__dirname)
  const temp = mkdtempSync(join(root, '.judge-'))
  t.after(() => {
    assert.equal(dirname(realpathSync(temp)), root)
    rmSync(temp, { recursive: true })
  })
  const dir = join(temp, 'new folder', 'blind')
  const run = (code, script, ...args) => {
    const r = spawnSync(process.execPath, [join(__dirname, script), ...args], { encoding: 'utf8', timeout: 15000 })
    assert.ifError(r.error)
    assert.equal(r.status, code, r.stderr + r.stdout)
    return code ? r.stderr : r.stdout
  }
  run(0, 'new.cjs', '--seed', '417', '--out', dir)
  assert.match(run(1, 'new.cjs', '--seed', 'other', '--out', dir), /already exists/)
  const ledger = readFileSync(join(dir, 'ledger.csv'), 'utf8')
  assert.equal(ledger, generate('417').ledger)
  const gold = join(dir, 'truth.json')
  const path = join(dir, 'packet.json')
  const packet = investigate(ledger)
  writeFileSync(path, JSON.stringify(packet))
  assert.equal(JSON.parse(run(0, 'check.cjs', gold, path)).ok, true)
  packet.orders[0].settledCents++
  writeFileSync(path, JSON.stringify(packet))
  assert.match(run(1, 'check.cjs', gold, path), /settledCents/)
})
