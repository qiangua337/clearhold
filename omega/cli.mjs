import { readFileSync, writeSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { runBatch } from './runner.mjs'

try {
  const { values } = parseArgs({ options: {
    csv: { type: 'string' }, job: { type: 'string', default: 'sample' },
    dir: { type: 'string', default: '.clearhold' }, 'stop-after': { type: 'string' },
    help: { type: 'boolean', short: 'h' }
  } })
  if (values.help) {
    console.log('node omega/cli.mjs [--csv ledger.csv] [--job sample] [--dir .clearhold] [--stop-after N]')
    console.log('To resume, repeat the same command without --stop-after.')
  } else {
    const db = values.csv === undefined ? Clearhold.sample() : Clearhold.parse(readFileSync(values.csv, 'utf8'))
    await runBatch({
      db, dir: values.dir, jobId: values.job,
      stopAfter: values['stop-after'] === undefined ? undefined : Number(values['stop-after']),
      onEvent: event => writeSync(1, JSON.stringify(event) + '\n')
    })
  }
} catch (error) {
  console.error(JSON.stringify({ code: error.code ?? 'BATCH_ERROR', message: error.message }))
  process.exitCode = 1
}
