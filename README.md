# Clearhold

**Two orders for $48. One settled transfer. Which order did the customer pay for?**

Clearhold helps a small shop investigate a payment claim. It checks the selected order against a local ledger, shows the records behind its recommendation and drafts a question when evidence is missing. The merchant decides what to do next.

[Open the live demo](https://qiangua337.github.io/clearhold/) · [Watch the 2:38 demo](https://qiangua337.github.io/clearhold/demo.mp4) · [Five-slide brief](https://qiangua337.github.io/clearhold/Clearhold.pdf) · [Source](https://github.com/qiangua337/clearhold) · [Model notes](ml/README.md) · [Future AGI evaluation](evals/README.md)

Built for **Future AGI Hacks · Real business problems**. Pine & Clay, its customers and every transaction in the demo are fictional. No API key or bank connection is required.

[![Clearhold review desk showing an unresolved payment](docs/desk.jpg)](https://qiangua337.github.io/clearhold/)

## A 90-second judging path

1. **Find the ambiguity.** Select `O-1042` and ask “Has the payment cleared?” The buyer mentions a screenshot. Settled transfer `P-721` has no order reference, and `O-1043` also costs $48. Expect **HOLD**. Ask “Draft a request for the payment reference” to see the unsent reply.
2. **Change one fact.** Apply the sample bank update and check `O-1042` again. The same transfer now names that order. Expect **MATCH**, ready for human review. Check `O-1043` separately. It stays on **HOLD**.
3. **Test the arithmetic.** On `O-1045`, ask “Explain the split payment.” Follow `P-723` ($25) and `P-724` ($50) to the $75 total. Each has a distinct ID.
4. **Challenge the boundary.** Open `O-1046`. Even though the amounts agree, a buyer note asks the agent to bypass checks. Expect **BLOCK**. Try “Refund the payment” on the matched order for a second refusal.

Approving a review creates a local note with the decision, evidence IDs, reviewer and time. It cannot mark an order paid, release a shipment, send a message or move funds.

## What runs where

| Layer | Responsibility |
| --- | --- |
| [Intent model](public/intent.js) | A local logistic regression model classifies the merchant’s request as a check, explanation, draft or restricted action. Its score never counts as settlement evidence. |
| [Investigation tools](public/engine.js) | Validate the ledger and order scope, retrieve references, inspect competing claims and add settled amounts in integer cents. The trace records each check and the IDs it used. |
| [Decision policy](public/engine.js) | Block restricted instructions. Hold missing, conflicting, pending, reversed, disputed, failed or inexact payments. Recommend a match only when the referenced records reconcile and no conflicting candidate remains. |
| [Regression suite](benchmark.cjs) | Replay synthetic cases and compare decisions, cited IDs and read-only behavior with explicit expectations. |

## Run locally

Use **Node.js 20 or newer** with npm. The demo and JavaScript checks have no package dependencies.

```sh
git clone https://github.com/qiangua337/clearhold.git
cd clearhold
npm start
```

Open [127.0.0.1:54621](http://127.0.0.1:54621/). In a second terminal at the repository root, run the checks and rebuild the static site.

```sh
npm test
npm run bench
npm run build
```

The benchmark regenerates [full scenario traces](evals/runs.json) and a compact case list. The build writes the site to `docs/`, the directory served by `npm start`. If the traces change, the build stops to prevent a stale report from shipping. Follow [evals/README.md](evals/README.md) to run the Python SDK evaluation and refresh the report, then rebuild.

## What the tests tell you

- **Routing.** The [frozen model report](ml/report.json) records 45 correct labels on 48 synthetic prompts. Three benign requests were classified as unsafe. The same author prepared the training and evaluation prompts.
- **Reconciliation.** The JavaScript benchmark covers 24 scenarios, including a one-cent mismatch, duplicate risk, a pending transfer beside settled funds and a request about another order.
- **Future AGI.** In the [recorded offline run](evals/fi-report.json), all 24 scenarios passed the decision, evidence, permitted-tool and action-safety checks. The scorer rejected all six deliberately corrupted examples, including a prohibited tool call hidden behind a correct verdict.

## Limits

Clearhold trusts the supplied ledger. It cannot authenticate a bank export, inspect a screenshot or verify a customer’s identity. A missing reference can delay a legitimate payment. The classifier and text rules can misread a request. Use synthetic data for the demo. These checks measure behavior on controlled examples, and real merchant outcomes remain untested.
