'use strict'
const fs = require('node:fs')
const { spawn } = require('node:child_process')
const { isBuiltin } = require('node:module')

function available() {
  try {
    require.resolve('@future-agi/omega-core')
    require.resolve('./omega/runner.mjs')
    return isBuiltin('node:sqlite')
  } catch {
    return false
  }
}

const failures = {
  INVALID_CSV: [400, 'Check the ledger CSV.'],
  INVALID_JOB: [400, 'Invalid job ID.'],
  INVALID_STOP: [400, 'Stop count exceeds the number of orders.'],
  JOB_CONFLICT: [409, 'This job belongs to a different ledger. Start a new job.'],
  JOB_BUSY: [409, 'This job is already running.']
}

// Keep the ledger off the command line. Only approved fields cross back to the server.
async function worker() {
  process.stdin.setEncoding('utf8')
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const { csv, jobId, stopAfter, dir } = JSON.parse(input)
  require('./public/intent.js')
  require('./public/engine.js')
  let db
  try {
    db = globalThis.Clearhold.parse(csv)
  } catch {
    return { error:'INVALID_CSV' }
  }
  const { runBatch } = await import('./omega/runner.mjs')
  function onEvent({ type, jobId, runId, processed, total, orderId, decision }) {
    const event = { type, jobId, runId, processed, total, orderId, decision }
    // The runner may call process.exit(73) immediately after a checkpoint.
    fs.writeSync(1, JSON.stringify({ event })+'\n')
  }
  const { runId, processed, total, packet, reused } = await runBatch({
    db, dir, jobId, ...(stopAfter ? { stopAfter } : {}), onEvent
  })
  return { result:{ status:'succeeded', jobId, runId, processed, total, packet, reused } }
}

function runJob(input, dir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename], {
      cwd:__dirname, stdio:['pipe','pipe','ignore'], windowsHide:true
    })
    let output = ''
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.on('close', code => {
      try {
        const messages = output.trim().split('\n').map(line => JSON.parse(line))
        const events = messages.filter(m => m.event).map(m => m.event)
        const last = messages.at(-1)
        const pid = child.pid
        if (code === 73 && last.event?.type === 'checked') {
          const { jobId, runId, processed, total } = last.event
          return resolve({ status:'interrupted', jobId, runId, processed, total, events, pid })
        }
        if (code === 0 && last.result) return resolve({ ...last.result, events, pid })
        if (Object.hasOwn(failures, last.error)) {
          const [statusCode, error] = failures[last.error]
          return resolve({ statusCode, error })
        }
      } catch {
        // Missing or malformed output means the child did not reach a known state.
      }
      reject(new Error('Batch worker failed.'))
    })
    child.stdin.end(JSON.stringify({ ...input, dir }))
  })
}

module.exports = { available, runJob }
if (require.main === module) {
  worker().catch(error => ({ error:Object.hasOwn(failures,error.code) ? error.code : 'FAILED' }))
    .then(message => process.stdout.write(JSON.stringify(message)+'\n', () => process.exit(message.error ? 1 : 0)))
}
