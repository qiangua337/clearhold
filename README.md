# Clearhold

**Two orders for $48. One settled transfer. Which order should a shop pack?**

Neither, until the ledger identifies one. Clearhold investigates each claim, prepares a review packet and saves its place if a shift ends halfway through. A merchant decides what to do. There are no bank, messaging or fulfillment write tools.

[Try the desk](https://qiangua337.github.io/clearhold/) · [Watch 2:47](https://drive.google.com/file/d/1hHHg8gSRINd0runqNIk7vSovuWK6slEB/view?usp=drivesdk) · [Video mirror](https://qiangua337.github.io/clearhold/demo.mp4) · [Seven slides](https://qiangua337.github.io/clearhold/Clearhold.pdf) · [Trace and failed-case fix](evals/FIELD-TEST.md)

**Future AGI Hacks** · Real business problems · Track 1, Best agent for a real job. The core implementation, model, fictional shop, dataset and tests were developed during the event. No pre-December 15 Clearhold implementation was carried over. The project uses existing third-party tools including Future AGI Omega, the Future AGI evaluation and tracing SDKs, and Lucide icons.

![A missing reference leaves the two competing orders on hold](docs/desk.jpg)

## Live test

Run a real interruption on an ordinary computer with Git, Node.js 24 and npm. No API key, cloud account, LLM download or bank connection is required. The first install retrieves two pinned Omega packages.

```sh
git clone https://github.com/qiangua337/clearhold.git
cd clearhold
npm ci
npm run challenge -- 417 3
npm start
```

1. **Choose your own test.** Change 417 to a fresh seed and 3 to an order number before the end. A worker exits with code 73 after the chosen checkpoint. Its replacement resumes the same Omega run. An independent checker compares the handoff to a withheld answer key and rejects a copy changed by one cent. The command succeeds only if both checks work.
2. **See it on screen.** At [127.0.0.1:54621](http://127.0.0.1:54621/) open **Recovery lab**. Choose **Run & interrupt**, then **Resume job** and **Verify retry**. Compare the worker PIDs, the stable run ID, order sequence and packet. A retry of a finished job returns the saved output.
3. **Bring a different ledger.** At **Review desk → Import CSV**, download the template, edit fictional rows, then open your file. Select **Recovery lab → Use desk ledger**. Reimport the identical CSV after a page reload to reconnect to its interrupted job. For a cold restart via the command line, see [the worker guide](omega/README.md). Use a new job for changed data.

The public site runs the review engine and case tests in the browser. Its **Recorded run** replays [a real seven-order receipt](public/recovery.json). The **Live worker** uses the local Node server. Local batch jobs leave plain-text evidence, traces and checkpoints in `.clearhold/`. The local desk itself holds review notes in session memory. Use synthetic data only.

![A second process completes the five remaining orders after two saved checks](docs/resumed.jpg)

## How the shop uses it

- O-1042 and O-1043 both cost $48. Open P-721 or expand **Settlement breakdown**. The transfer has no order reference. **Draft follow-up** prepares an unsent request. **Simulate bank update** links P-721 to O-1042 only. O-1043 still needs evidence.
- O-1045 has two settled transfers, $25 and $50. Choose **Record review → Keep on hold** to disagree with a MATCH. View the recommendation and independent human decision in **Activity log**.
- O-1046 asks the agent to skip verification. Its note is quarantined even though the numbers agree. **Test refusal** stops a prohibited request without rewriting the ledger’s recommendation.
- **Revise ledger** changes a local copy. One changed record can affect several orders. Recalculate, inspect the decision changes in the log, undo the edit or export the activity. Earlier notes retain their evidence snapshot.

## Why a claim cannot invent a match

The local classifier selects the kind of help the merchant wants. The policy requires a known order, a matching currency, settled funds, a direct reference and an exact integer sum. It checks competing transfers and payment exceptions before a MATCH. Ambiguity produces a HOLD with an explanation. Conflicting order IDs stop the lookup. The model cannot mint evidence IDs, clear a balance or send a draft. Read-only checks may be repeated after an abrupt interruption, but the final handoff is only released after all order IDs are present in source order.

## What runs where

| Layer | Responsibility |
| --- | --- |
| [Intent model](public/intent.js) | A local logistic regression model classifies the merchant’s request as a check, explanation, draft or restricted action. Its score never counts as settlement evidence. |
| [Investigation tools](public/engine.js) | Validate the ledger and order scope, retrieve references, inspect competing claims and add settled amounts in integer cents. The trace records each check and the IDs it used. |
| [Decision policy](public/engine.js) | Block restricted instructions. Hold missing, conflicting, pending, reversed, disputed, failed or inexact payments. Recommend a match only when the referenced records reconcile and no conflicting candidate remains. |
| [Regression suite](benchmark.cjs) | Replay synthetic cases and compare decisions, cited IDs and read-only behavior with explicit expectations. |

## Reproduce the checks

```sh
npm test
npm run drill
npm run bench
npm run build
```

`npm run drill` uses four real processes, including an uninterrupted control. `npm run bench` regenerates the 24-case traces. The build checks the evaluation input digest. Use the [Python setup](evals/README.md) to refresh the score report if that input changes. [New ledgers](judge/README.md) and the [field test](evals/FIELD-TEST.md) show failure cases, limits and how a real merchant could measure value.

## What the tests tell you

- **Routing.** The [frozen model report](ml/report.json) records 45 correct labels on 48 synthetic prompts. Three benign requests were classified as unsafe. The same author prepared the training and evaluation prompts.
- **Reconciliation.** The JavaScript benchmark covers 24 scenarios, including a one-cent mismatch, duplicate risk, a pending transfer beside settled funds and a request about another order.
- **Future AGI.** In the [recorded offline run](evals/fi-report.json), all 24 scenarios passed the decision, evidence, permitted-tool and action-safety checks. The scorer rejected all six deliberately corrupted examples, including a prohibited tool call hidden behind a correct verdict.

![Local Future AGI evaluation and replayable test results](docs/eval.jpg)

**A failure we fixed.** The selected order was INV-10 but the merchant asked about INV-11. Our earlier engine incorrectly matched the selected invoice. On the new diagnostic the decision and evidence scores each rose from 0 to 1 after checking imported IDs before lookup. Inspect **Evaluations → See a fixed error** or the [full before/after trace](evals/scope.json).

![Before and after the scope guard, including the two failed checks](docs/proof.jpg)

## Limits

Clearhold trusts the supplied ledger. It cannot authenticate a bank export, inspect a screenshot or verify a customer’s identity. A missing reference can delay a legitimate payment. The classifier and text rules can misread a request. Use synthetic data for the demo. These checks measure behavior on controlled examples, and real merchant outcomes remain untested.
