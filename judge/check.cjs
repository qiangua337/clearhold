'use strict'
const { readFileSync } = require('node:fs')
const { isDeepStrictEqual: equal } = require('node:util')
const { generate } = require('./new.cjs')

function verify(truth, packet) {
  if (!equal(truth, generate(truth?.seed).truth)) throw Error('truth.json does not match its seed and schema.')
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) throw Error('Expected a packet object.')
  const errors = []
  const compare = (field, actual, expected) => {
    if (!equal(actual, expected)) errors.push(field + ' mismatch')
  }
  if (typeof packet.jobId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(packet.jobId)) errors.push('invalid jobId')
  if (typeof packet.runId !== 'string' || !packet.runId.trim()) errors.push('invalid runId')
  compare('effect', packet.effect, 'local-review-only')
  compare('ledgerHash', packet.ledgerHash, truth.ledgerHash)
  compare('counts', packet.counts, truth.counts)
  const keys = ['jobId', 'runId', 'ledgerHash', 'effect', 'counts', 'orders', 'payments']
  for (const key of Object.keys(packet)) if (!keys.includes(key)) errors.push('unexpected packet field ' + key)

  for (const name of ['orders', 'payments']) {
    const rows = packet[name]
    if (!Array.isArray(rows)) {
      errors.push('missing or invalid ' + name)
      continue
    }
    const expected = new Map(truth[name].map(row => [row.id, row]))
    const seen = new Set()
    for (const [index, row] of rows.entries()) {
      const id = row?.id
      if (!expected.has(id)) {
        errors.push(`unexpected ${name}[${index}].id`)
        continue
      }
      if (seen.has(id)) errors.push('duplicate ' + id)
      seen.add(id)
      const gold = expected.get(id)
      for (const key of Object.keys(gold)) compare(id + '.' + key, row[key], gold[key])
      for (const key of Object.keys(row)) if (!Object.hasOwn(gold, key)) errors.push('unexpected ' + id + '.' + key)
    }
    for (const id of expected.keys()) if (!seen.has(id)) errors.push('missing ' + id)
    compare(name + ' sequence', rows.map(row => row?.id), [...expected.keys()])
  }
  if (errors.length) throw Error(errors.slice(0, 12).join(', ') + (errors.length > 12 ? ' …' : ''))
  return { ok: true, jobId: packet.jobId, runId: packet.runId, orders: packet.orders.length, payments: packet.payments.length, counts: packet.counts }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw Error('Usage: node judge/check.cjs <truth.json> <packet.json>')
    const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    console.log(JSON.stringify(verify(read(process.argv[2]), read(process.argv[3]))))
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error.message }))
    process.exitCode = 1
  }
}
module.exports = { verify }
