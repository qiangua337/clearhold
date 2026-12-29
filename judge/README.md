# A synthetic ledger challenge

Run the commands from the repository root with Node.js 24. The generator and verifier use only Node built-ins. The middle two commands use the project's installed Omega dependency.

## Choose the input and interruption

Choose a seed, a fresh output directory and an unused job ID. Keep `truth.json` with the evaluator. Supply only `ledger.csv` to the workflow. Each nonempty seed string reproduces one ledger. Use `--seed=-8` for a leading dash.

```sh
node judge/new.cjs --seed 417 --out .clearhold/blind
node omega/cli.mjs --csv .clearhold/blind/ledger.csv --job blind417 --stop-after 3
```

Run each command separately. The second command deliberately exits with code **73** after the third order's checkpoint. Pick any position from 1 through one less than the printed order count to leave work for the next process. Check the last `checked` event's `runId` and `processed`.

```sh
node omega/cli.mjs --csv .clearhold/blind/ledger.csv --job blind417
node judge/check.cjs .clearhold/blind/truth.json .clearhold/job-blind417/packet.json
```

Look for `resume` with the same run ID and processed count. The next `checked` event should increment the count by one. For seed 417 the verifier reports `"ok":true`, 14 orders, 16 payments and totals of 3 MATCH, 10 HOLD and 1 BLOCK. The generator refuses to reuse any existing output directory, including an empty one.

## Try changing one cent

These commands keep the original packet intact and create a fresh copy. The second command should report `settledCents mismatch` and exit **1**.

```sh
node -e "const fs=require('node:fs'); const p=JSON.parse(fs.readFileSync('.clearhold/job-blind417/packet.json','utf8')); p.orders[0].settledCents++; fs.writeFileSync('.clearhold/blind/altered.json', JSON.stringify(p), {flag:'wx'})"
node judge/check.cjs .clearhold/blind/truth.json .clearhold/blind/altered.json
```

Run `node --test judge/*.test.cjs` for the built-in sample, ten seeds compared against the application engine, malformed packet cases and a CLI round trip.

## Scope

The generator constructs labelled examples directly. The seed varies IDs, amounts, currencies, row order, number of transfers, exception status and note text. Examples cover two equal orders competing for one unassigned payment, split settlement, a pending remainder, a currency mismatch, short and excess payments, missing evidence, a duplicate claim and a buyer instruction on an otherwise settled order.

The verifier regenerates the expected examples from the seed, checks the supplied answer key, and compares the packet against it. It requires the canonical CSV digest, counts, local-only effect, every order and cited payment exactly once in ledger order, integer amounts, currencies, references, candidates, competing orders and exact review text. Only the test file imports the application engine. Changes to packet wording or schema need a matching update to this fixture.

These are public, deterministic synthetic cases. A fresh seed exercises new rows within known scenarios. The result measures agreement with those cases. The evaluator must retain a trusted answer key and check the process events separately. The verifier checks job ID format and a nonempty run ID. It cannot authenticate a bank record, prove that a particular process ran or establish real-world accuracy.
