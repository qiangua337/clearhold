import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  createOmega, createWorkflowCheckpointer, FileTraceSink, SqliteOmegaDurableTaskJournalStore,
  SqliteWorkflowRunStore, tool
} from '@future-agi/omega-core'
import '../public/intent.js'
import '../public/engine.js'

const { validate, csv, investigate } = globalThis.Clearhold
const fail = (code, message) => { throw Object.assign(new Error(message), { code }) }

// Separate from Omega's DB. A process death releases the SQLite write lock immediately.
// The manifest commits before taking that lock so it survives an interrupted run.
function claim(guard, jobId, ledgerHash) {
  try {
    guard.exec('CREATE TABLE IF NOT EXISTS manifest (id INTEGER PRIMARY KEY, job TEXT, fingerprint TEXT)')
    guard.prepare('INSERT OR IGNORE INTO manifest VALUES (1, ?, ?)').run(jobId, ledgerHash)
    const saved = guard.prepare('SELECT * FROM manifest WHERE id=1').get()
    if (saved.job !== jobId || saved.fingerprint !== ledgerHash) {
      fail('JOB_CONFLICT', 'This job belongs to a different ledger. Use a new job ID for changed data.')
    }
    guard.exec('BEGIN IMMEDIATE')
  } catch (error) {
    if (error.errcode === 5 || error.errcode === 6) fail('JOB_BUSY', 'This job is already running.')
    throw error
  }
}

function workflow(orders) {
  const nodes = [
    { id: 'input', kind: 'input' },
    ...orders.map(({ id }, i) => ({
      id: 'check_' + i, kind: 'tool',
      config: { tool: 'investigate_order', arguments: { orderId: id } }
    })),
    { id: 'finish', kind: 'output', config: { inputFrom: 'input' } }
  ]
  return {
    id: 'clearhold_batch_v1', name: 'Reconcile an order ledger', entryNodeIds: ['input'],
    outputNodeId: 'finish', nodes,
    edges: nodes.slice(1).map((node, i) => ({ id: 'edge_' + i, source: nodes[i].id, target: node.id }))
  }
}

function investigator(db) {
  return tool({
    name: 'investigate_order', description: 'Compare an order with the supplied settlement ledger.',
    annotations: { readOnly: true, idempotent: true },
    inputSchema: { orderId: 'string' },
    execute({ orderId }) {
      const order = db.orders.find(o => o.id === orderId)
      const r = investigate(db, orderId)
      return JSON.stringify({
        id: r.id, decision: r.decision, reason: r.reason, headline: r.headline,
        answer: r.answer, refs: r.refs, ask: r.ask,
        expectedCents: order.cents, settledCents: r.total, currency: order.currency,
        linked: r.linked.map(p => p.id), candidates: r.candidate.map(p => p.id),
        competingOrders: r.alternatives.map(o => o.id)
      })
    }
  })
}

function collect(run, db, jobId, ledgerHash) {
  const counts = { MATCH: 0, HOLD: 0, BLOCK: 0 }
  const orders = run.steps.filter(s => s.kind === 'tool').map((step, index) => {
    const row = JSON.parse(step.output.content)
    if (step.status !== 'succeeded' || row.id !== db.orders[index]?.id || !Object.hasOwn(counts, row.decision)) {
      fail('INVALID_RESULT', 'The workflow did not return the expected order results.')
    }
    counts[row.decision]++
    return row
  })
  if (orders.length !== db.orders.length) fail('INVALID_RESULT', 'Incomplete workflow results.')
  // Include cited provider records once, even when two orders compete for a payment.
  // Buyer identities, free-text notes and unrelated bank rows stay out of the export.
  const refs = new Set(orders.flatMap(o => o.refs))
  const payments = db.payments.filter(p => refs.has(p.id))
    .map(({ id, ref, cents, currency, status }) => ({ id, ref, cents, currency, status }))
  return { jobId, runId: run.id, ledgerHash, effect: 'local-review-only', counts, orders, payments }
}

/** Run in a worker process when using stopAfter. It intentionally terminates that process. */
export async function runBatch({ db, dir = '.clearhold', jobId, stopAfter, onEvent = () => {} }) {
  if (typeof jobId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(jobId)) {
    fail('INVALID_JOB', 'Use 1–64 letters, digits, dashes or underscores, starting with a letter or digit.')
  }
  db = validate(structuredClone(db))
  const total = db.orders.length
  if (stopAfter !== undefined && (!Number.isInteger(stopAfter) || stopAfter < 1 || stopAfter > total)) {
    fail('INVALID_STOP', 'The stop position must be a whole number from 1 to ' + total + '.')
  }
  const ledgerHash = createHash('sha256').update(csv(db)).digest('hex')
  const folder = resolve(dir, 'job-' + jobId)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!lstatSync(folder).isDirectory()) fail('INVALID_JOB', 'The job path must be a private directory.')
  const packetPath = join(folder, 'packet.json')
  const guard = new DatabaseSync(join(folder, 'manifest.sqlite'))
  let store, journal
  try {
    claim(guard, jobId, ledgerHash)
    const path = join(folder, 'omega.sqlite')
    store = await SqliteWorkflowRunStore.open(path)
    journal = await SqliteOmegaDurableTaskJournalStore.open(path)
    const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync', maxCheckpoints: 3 })
    const app = createOmega({
      tools: [investigator(db)], journal: { store: journal, runId: jobId },
      autoTracing: false, trace: new FileTraceSink(join(folder, 'trace.json'))
    })
    const state = await app.getWorkflowState(jobId, { checkpointer })
    // A terminal failure starts a fresh run on the next call. A process killed
    // between steps has a running snapshot even though the store labels it failed.
    const previous = state && state.status !== 'failed' ? await store.get(state.runId) : undefined
    if (previous && previous.input.input.ledgerHash !== ledgerHash) {
      fail('JOB_CONFLICT', 'The saved Omega run belongs to a different ledger. Use a new job ID.')
    }
    const reused = previous?.status === 'succeeded'
    let processed = previous?.run.steps.filter(s => s.kind === 'tool' && s.status === 'succeeded').length ?? 0
    let runId = previous?.id
    const notify = (type, extra = {}) => onEvent({ type, jobId, runId, processed, total, ...extra })
    let pending
    const run = reused ? previous.run : await app.runWorkflow(workflow(db.orders), { ledgerHash }, {
      threadId: jobId, checkpointer, maxSupersteps: total + 3,
      async onEvent(event) {
        if (event.kind === 'workflow.started') {
          runId ??= event.workflowRunId
          await notify(previous ? 'resume' : 'start')
        }
        if (event.kind === 'workflow.step.finished' && event.step?.kind === 'tool') {
          pending = JSON.parse(event.step.output.content)
        }
        // Omega emits workflow.checkpointed before its sync write. The NEXT node starts
        // after the commit. Only at that point do we acknowledge the previous order.
        if (event.kind === 'workflow.step.started' && pending) {
          processed++
          await notify('checked', { orderId: pending.id, decision: pending.decision })
          pending = undefined
          if (processed === stopAfter) process.exit(73)
        }
      }
    })
    if (run.status !== 'succeeded') fail('WORKFLOW_FAILED', run.output?.error || 'Omega did not complete the batch.')
    runId = run.id
    const packet = collect(run, db, jobId, ledgerHash)
    processed = packet.orders.length
    const text = JSON.stringify(packet, null, 2) + '\n'
    if (!existsSync(packetPath) || readFileSync(packetPath, 'utf8') !== text) {
      // Recover a missing export from Omega, even if killed after its final checkpoint.
      const temp = packetPath + '.tmp'
      writeFileSync(temp, text, { mode: 0o600, flush: true })
      renameSync(temp, packetPath)
    }
    await notify(reused ? 'reused' : 'complete', { packetPath, counts: packet.counts })
    return { jobId, runId, status: 'succeeded', processed, total, packet, packetPath, reused }
  } finally {
    journal?.close()
    store?.close()
    guard.close()
  }
}
