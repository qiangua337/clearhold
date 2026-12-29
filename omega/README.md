# Recover a payment review

Run from the repository root with Node.js 22.18 or newer. Install the pinned dependencies once with `npm ci`. The batch then runs locally without model keys. Use a private state directory on a local disk.

## Interrupt a fresh job

The built-in seven-order ledger makes the first run reproducible. Run the commands individually. The first command intentionally exits with code 73.

```sh
node omega/cli.mjs --job shift-01 --stop-after 3
node omega/cli.mjs --job shift-01
node omega/cli.mjs --job shift-01
```

1. Find three `checked` events in standard output. The process dies after the third SQLite checkpoint. There is no completed packet yet.
2. The second command prints `resume` with the same `runId` and `processed: 3`. Checks continue with the fourth order. The `complete` event gives the packet path and decision totals.
3. The third command prints `reused`. It reads the successful run and leaves its packet and trace unchanged.

## Try a different ledger

Export a CSV from the desk or make one using its nine-column template. Reuse that input and the same state directory on restart. For a one-order file use `--stop-after 1`. For larger files, choose any order number or interrupt the process yourself.

```sh
node omega/cli.mjs --csv ledger.csv --job new-42 --dir .clearhold --stop-after 1
node omega/cli.mjs --csv ledger.csv --job new-42 --dir .clearhold
```

Each command parses and validates the ledger again. The job is bound to a SHA-256 digest of the normalized ledger, including payment statuses and order sequence. Use a fresh job ID to evaluate changed records. A mismatch gives `JOB_CONFLICT` and leaves the original run intact. A second worker trying to use an active job gets `JOB_BUSY`.

## Inspect the evidence

For the first example, open `.clearhold/job-shift-01/`.

| File | Contents |
| --- | --- |
| `packet.json` | One row per order in source order, counts, expected and settled minor units, decision, explanation, references and any unsent draft in `ask`. The `payments` array holds the cited provider records once each. |
| `trace.json` | Future AGI Omega's `FileTraceSink` event array. Look for `workflow.step.finished` events where `data.toolName` is `investigate_order` and `data.toolOk` is true. |
| `omega.sqlite` | Omega workflow checkpoints and durable tool journal. |
| `manifest.sqlite` | The job's input fingerprint and exclusive worker lock. |

`MATCH` still requires human review. `HOLD` calls for further evidence or a provider check. `BLOCK` quarantines a restricted instruction. The worker cannot settle orders, release goods or contact buyers. Its local files contain sensitive evidence in plain text. Keep them out of source control and public directories.

## Recovery model

[Future AGI Omega](https://github.com/future-agi/omega) runs a linear graph with one read-only tool step per order. Each tool calls the desk's local classifier and settlement rules against the validated snapshot. The runtime uses [synchronous workflow checkpoints](https://docs.futureagi.com/docs/omega/how-to/workflows/keep-workflow-state-on-a-thread) and a [durable tool journal](https://docs.futureagi.com/docs/omega/concepts/durability). Environment-driven trace export is disabled.

A crash can interrupt an in-flight read. Omega can safely repeat that read. Only committed orders generate progress acknowledgements. The final packet is built from the successful workflow, checked against the complete order sequence, then atomically renamed into place. A restart after the final checkpoint can rebuild a missing packet from SQLite. Keep the job directory and the original ledger together for recovery.

Run `node --test omega/runner.test.mjs` to exercise independent processes, input changes, packet recovery and competing workers with fresh synthetic records.
