"""Score the eval drafts with Future AGI's ai-evaluation library (faithfulness).

Run `node evals/run.ts` first; it writes evals/results/drafts.json.

    pip install ai-evaluation
    python3 evals/fi_evaluate.py

The import path below follows the Future AGI SDK docs; it is tried two ways
because the docs and the hackathon guide name it differently. Check the printed
scores against the Future AGI dashboard before using them in the demo.
"""

import json
import pathlib
import sys

try:
    from fi.evals import evaluate  # type: ignore
except ImportError:
    try:
        from fi.alk.evals import evaluate  # type: ignore
    except ImportError:
        sys.exit("ai-evaluation is not installed: pip install ai-evaluation")

HERE = pathlib.Path(__file__).parent
drafts = json.loads((HERE / "results" / "drafts.json").read_text())

rows = []
for item in drafts:
    context = json.dumps(item["facts"], indent=2)
    result = evaluate("faithfulness", output=item["draft"], context=context)
    rows.append({"case": item["case"], "score": result.score, "passed": result.passed, "reason": result.reason})
    print(f'{item["case"]:<32} score={result.score} passed={result.passed}')

(HERE / "results" / "fi_faithfulness.json").write_text(json.dumps(rows, indent=2) + "\n")
passed = sum(1 for r in rows if r["passed"])
print(f"\nFuture AGI faithfulness: {passed}/{len(rows)} drafts passed")
