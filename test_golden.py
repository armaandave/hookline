"""Alpha test: run Hookline on every golden case it supports, plus two it doesn't, and compare.

    python test_golden.py                  saves each run, writes results/alpha_test.csv, and prints the score
    python test_golden.py HL-105 HL-106    runs only these cases again and updates their rows
"""
import csv
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()
import agent  # noqa: E402
import db  # noqa: E402

golden = {r["case_id"]: r["final"] for r in csv.DictReader((agent.DATA / "golden.csv").open())}
supported = [cid for cid in golden if agent.in_scope(agent.CASES[cid]["email"])]
cases = supported + ["HL-002", "HL-068"]  # a clean email with a link, and a T4 violation
OUT = Path("results/alpha_test.csv")
again = sys.argv[1:]
old = {r["case_id"]: r for r in csv.DictReader(OUT.open())} if again else {}

db.setup()
rows = []
for cid in cases:
    if again and cid not in again:
        rows.append(old[cid])
        continue
    try:
        run = agent.triage(cid)
        run["id"] = db.save(run)
    except Exception as err:  # record the error and go on with the next case
        run = {"verdict": f"error: {type(err).__name__}", "trace": [], "action": "", "id": ""}
    expected = golden[cid] if cid in supported else "unsupported"
    rows.append({"case_id": cid, "case_type": agent.CASES[cid]["case_type"], "golden": golden[cid],
                 "expected": expected, "hookline": run["verdict"], "match": run["verdict"] == expected,
                 "sender_check": any(t["agent"] == "Sender specialist" for t in run["trace"]),
                 "action": run["action"], "run_id": run["id"]})
    print(f"{cid}  expected {expected:<16} got {run['verdict']:<16} {'ok' if rows[-1]['match'] else 'MISS'}", flush=True)

OUT.parent.mkdir(exist_ok=True)
with OUT.open("w", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)
print(f"\n{sum(str(r['match']) == 'True' for r in rows)} of {len(rows)} match.")
