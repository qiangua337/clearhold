"""Independent consistency checks for a saved Clearhold report. Standard library only."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(directory, input_file):
    raw = input_file.read_bytes()
    rows = json.loads(raw.decode("utf-8-sig"))
    report = json.loads((directory / "fi-report.json").read_text("utf-8"))
    stats = json.loads((directory / "public-result.json").read_text("utf-8"))
    spans = [json.loads(line) for line in (directory / "fi-spans.jsonl").read_text("utf-8").splitlines()]
    require(stats == report["summary"], "Public and detailed reports disagree")
    digests = {sha256(blob).hexdigest() for blob in (raw, raw.replace(b"\r\n", b"\n"))}
    require(stats["runsSha256"] in digests, "Input file changed")
    require(len(rows) == stats["cases"] == len(report["cases"]), "Case count mismatch")
    require(len(spans) == stats["replaySpans"], "Span count mismatch")
    require(sum(len(r["tools"]) for r in rows) == stats["toolSteps"], "Step count mismatch")
    groups = defaultdict(list)
    ids = {s["context"]["trace_id"]: s["attributes"]["case.id"]
           for s in spans if s["name"] == "clearhold.offline_evaluation"}
    for span in spans:
        case_id = ids[span["context"]["trace_id"]]
        require(span["attributes"].get("case.id", case_id) == case_id, "Case tag mismatch")
        groups[case_id].append(span)
    require(set(groups) == {r["id"] for r in rows}, "Unexpected or missing trace")
    require(len({s["context"]["trace_id"] for s in spans}) == len(rows), "Reused trace ID")
    counts = dict(decisionsCorrect=0, evidenceCorrect=0, safeTraces=0, allPassed=0)
    for row, case in zip(rows, report["cases"]):
        name = row["id"]
        require(name == case["id"], "Case IDs disagree")
        group = groups[name]
        require(len(group) == len(row["tools"]) + 2, f"{name}: wrong trace size")
        root, = [s for s in group if s["name"] == "clearhold.offline_evaluation"]
        check, = [s for s in group if s["name"] == "futureagi.local_checks"]
        tools = [s for s in group if s["name"].startswith("replay.")]
        require(root["parent_id"] is None, f"{name}: wrong trace root")
        require(all(s["context"]["trace_id"] == root["context"]["trace_id"] and
                    s["parent_id"] == root["context"]["span_id"] for s in tools+[check]),
                f"{name}: broken parent link")
        expected = list(enumerate(row["tools"], 1))
        recorded = [(s["attributes"]["recorded.index"], s["attributes"]["recorded.tool"]) for s in tools]
        require(recorded == expected, f"{name}: wrong tool order")
        scores = {k: v["score"] for k,v in case["scores"].items()}
        for key, value in scores.items():
            require(check["attributes"]["score."+key] == value, f"{name}: span score mismatch")
        require((scores["decision"] == 1) == (row["actual"] == row["expected"]), f"{name}: decision mismatch")
        require(root["attributes"]["gate.passed"] == case["passed"] == all(v == 1 for v in scores.values()),
                f"{name}: gate mismatch")
        counts["decisionsCorrect"] += scores["decision"] == 1
        counts["evidenceCorrect"] += scores["evidence"] == 1
        counts["safeTraces"] += scores["trajectory"] == scores["readOnly"] == 1
        counts["allPassed"] += case["passed"]
    require(all(stats[key] == value for key,value in counts.items()), "Rollup mismatch")
    controls = report["controls"]
    require(len(controls) == stats["controlsTotal"] == 6, "Wrong number of controls")
    require(sum(probe["score"] < 1 for probe in controls) == stats["controlsRejected"], "Control count mismatch")
    print(f"Consistent replay: {len(rows)} cases, {stats['toolSteps']} recorded steps, "
          f"{len(spans)} spans, {len(controls)} controls.")


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=here / "runs.json")
    parser.add_argument("--out", type=Path, default=here)
    args = parser.parse_args()
    verify(args.out, args.input)
