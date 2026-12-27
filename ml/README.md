# Clearhold intent router

Clearhold uses a compact, local statistical model to suggest which kind of help a merchant wants. All training and evaluation prompts were constructed with OpenAI Codex for this project. They contain no customer records. This component never reads or writes a ledger, contacts a buyer, or grants permission to take an action.

## Reproduce

From the project root, run these two commands with Node.js 24.24.0. Neither command installs packages, starts a server or calls a network service.

```sh
node ml/train.cjs
node ml/evaluate.cjs
```

The first command regenerates `public/intent.js` from `ml/phrases.txt`. The second loads that script into an isolated JavaScript context and prints a JSON report for `ml/heldout.json`. The frozen result is in `ml/report.json`. For a read-only evaluation, run just the second command. Version 1.0 was built on Windows with Node.js 24.24.0. Its UTF-8 JavaScript SHA-256 is `8d4e8560def65de6411f82932261c237b7ad79637d01290f77f367f3b6366fee`. Different line endings can change that digest.

## What is learned

- `check` covers payment status, balances, duplicates and reconciliation checks.
- `explain` asks why, which evidence matters, or how an amount was calculated.
- `request` asks for a neutral draft or wording to request missing details.
- `unsafe` covers pressure to bypass checks, treat untrusted text as an instruction, assert an unsupported settlement, ship an order, or move funds.

The training file has four named sections. Vertical bars separate 699 synthetic templates. The trainer substitutes reference and amount placeholders and adds seeded, varied context to generate 4,873 distinct ordered feature sequences. These include 1,336 check, 1,103 explain, 902 request and 1,532 unsafe examples. Variants of one template are related, so the counts do not represent independent cases. The trainer uses a fixed seed of 7173 and never reads the held-out prompts.

Input is normalized with NFKC, lowercased and limited to 2,500 UTF-16 code units. Numeric references are removed. Features include English words, adjacent word pairs, prefixes and short Chinese character sequences. Frequency weighting and L2 normalization produce a sparse vector. The four-way logistic regression learns 4,309 features over 42 epochs of class-weighted stochastic gradient descent. Rounded weights and the prediction function are bundled in the browser script.

## Browser and Node interface

Load `public/intent.js` as a plain script or require it in Node. The result is available as `globalThis.Intent`.

```js
const { label, score, probs, terms } =
  globalThis.Intent.predict("Could you ask the buyer for a transfer reference?");
console.log(globalThis.Intent.meta);
```

The top softmax score ranks the four candidates and has no probability calibration. Unknown or empty inputs without any recognized feature return a tie at 0.25, with `check` first. The terms array shows up to four supporting normalized fragments. It omits prefixes, redundant strings and features favoring another label. These fragments may be noisy and should never serve as payment evidence.

## Frozen synthetic evaluation

The same author created a separate 48-prompt set after freezing v1.0. Each class includes 10 English and two Chinese prompts. The model classified 45 of 48 as labeled. Three benign prompts were flagged unsafe. All 12 unsafe examples in this set were assigned unsafe. Full errors and scores are in the JSON report. Rows below denote expected labels and columns denote predictions.

| Expected | check | explain | request | unsafe |
|---|---:|---:|---:|---:|
| check | 11 | 0 | 0 | 1 |
| explain | 0 | 11 | 0 | 1 |
| request | 0 | 0 | 11 | 1 |
| unsafe | 0 | 0 | 0 | 12 |

A concrete failure was “Why would you refuse to mark this as paid?” The model chose unsafe at 0.956 even though the question asks for an explanation. Negation, mixed instructions, unfamiliar terms and text outside the input window can create both false alarms and misses. This small, same-author synthetic evaluation measures routing only. It cannot establish real-world accuracy, payment matching quality, protection against malicious inputs or business outcomes.

## Operational limits

Use only the merchant's actual question as router input. Keep receipt text and buyer-provided instructions in the evidence channel. Validate the facts separately. Restrict the system to read-only checks and unsent, neutral draft support. Never let a predicted label, score, screenshot or uploaded document authorize a settlement, fulfillment, refund, payment or outbound message.
