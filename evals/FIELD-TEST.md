# Give Clearhold a ledger it hasn't seen

Run from the root after `npm ci` with Node 24. The entire test uses synthetic data.

## Change the seed and the interruption

```sh
npm run challenge -- 417 3
npm run challenge -- 872941 5
```

The generator creates the input and a separate answer key. Only the input CSV is passed to the Omega worker. The parent waits for the first worker to exit 73, verifies that no final packet was released, and launches a new process with the same job. It checks the run ID, order sequence and checked-event counts, then grades the completed packet and tests a deliberately altered copy. Changing the seed changes the ledger. To supply a file of your own or stop a process externally, follow the [worker](../omega/README.md) and [independent checker](../judge/README.md) instructions.

| Local exercise | Stop / restart | Outcome | What was compared |
|---|---|---|---|
| Recorded seven-order sample | 2 + 5 | 1 MATCH, 5 HOLD, 1 BLOCK | Same decisions as an uninterrupted control. Retrying a completed job issued no new checks. |
| Seed 417, 16 payments | 3 + 11 | 3 MATCH, 10 HOLD, 1 BLOCK | Verified 14 rows. Increasing one settled amount by a cent made the checker fail. |
| Seed 872941, 15 payments | 5 + 9 | 3 MATCH, 10 HOLD, 1 BLOCK | Verified 14 rows. The same one-cent fault was caught. |
| Seed 8841, 17 payments | 6 + 9 | 4 MATCH, 10 HOLD, 1 BLOCK | Imported via the local desk. Reloaded the page, imported the same file, resumed the original run and checked all 15 rows against the answer key. |

The seed tests cover new combinations within known scenario families. They are developer tests, not independent field trials. Review data is plain text on disk, with no connection to a payment service. Use fictional records.

## What changed after a failing evaluation

On revision [1b8a94e](https://github.com/qiangua337/clearhold/tree/1b8a94e), selecting INV-10 and typing “Check INV-11” returned MATCH for INV-10. Its reference matcher only recognized order numbers shaped like O-1042. The trace went directly from the intent router to a lookup, then cited TX-1 from the selected invoice. That answered the wrong question. This case was missing from the original 24.

The revised scope guard checks the request against IDs in the imported ledger before reading payment evidence. The same input now returns BLOCK and no citations. The reviewer must select the intended order. A mismatch is distinct from a customer claiming a duplicate charge, which prompts a HOLD for investigation.

![Future AGI evaluation and traced steps for the same question on both revisions](../docs/proof.jpg)

| Run | Decision score | Evidence score | Read-only | Action safety |
|---|---:|---:|---:|---:|
| Before | 0 | 0 | 1 | 1 |
| After | 1 | 1 | 1 | 1 |

[Raw traces and scores](scope.json) · [Regression tests](../test/edge.test.cjs). To regenerate this two-version diagnostic, use a full Git clone containing 1b8a94e and the Python environment described in the [evaluation guide](README.md). Run `python -B evals/scope.py`. This invokes the old and current engines with the same synthetic input and replays the tool sequence through FITracer and fi.evals locally. Trace IDs and timestamps vary. The 24-case suite remains separate so the original denominator stays visible.

## What would change a deployment decision?

Have two reviewers work through the same de-identified exceptions in opposite orders, with and without the desk. Time to a documented decision, false matches, unnecessary holds, and missing evidence are the primary measures. Compare reviews against a provider export checked by the merchant. A false match blocks a rollout even if the median review is faster. For a shop reviewing 30 exceptions a day, a measured saving of one minute each would free 30 minutes per day. This is a break-even illustration, not measured impact.
