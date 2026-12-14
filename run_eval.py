"""Run Hookline and the baseline three times on every case in golden.csv. Saves one row per run in results/runs.csv.

    python run_eval.py       runs the runs that are not saved yet, 8 at a time, so it continues where it stopped

Each Hookline run gets its own in-memory checkpointer and store, loaded with the starting past decisions, so one
case's decision never affects another and the app's database is not touched. A run ends when the case closes or
waits for a reviewer. No one answers the reviewer, so no action runs.
"""
import csv
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv
from langchain_core.callbacks import BaseCallbackHandler
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

load_dotenv()
import agent  # noqa: E402

OUT = Path(__file__).parent / "results" / "runs.csv"
FIELDS = ["case_id", "system", "run", "model", "verdict", "rules", "sent_to_reviewer", "actions_run", "tokens", "seconds", "error"]
BASELINE = f"""You are a phishing triage assistant for Larkfield University.
Decide which rules of the policy below this email breaks, from the email and the lookup results that come with it.
Answer all twelve rules, R1.1 to R4.3, in order. For each one, first give the words that decide it, then answer
yes (broken), no, or unclear if the evidence does not settle it.
{agent.DATA_NOTE}

<policy>
{agent.POLICY}
</policy>"""


class CallCounter(BaseCallbackHandler):
    """Counts tokens and notes the model's name, as DADA4's CallCounter does."""

    def __init__(self):
        self.tokens, self.model = 0, ""

    def on_llm_end(self, response, **kwargs):
        for generations in response.generations:
            for g in generations:
                self.tokens += (g.message.usage_metadata or {}).get("total_tokens", 0)
                self.model = g.message.response_metadata.get("model_name", self.model)


def baseline(case_id, config):
    """One model call with the policy, the email and its lookup results. No tools, other agents or past decisions."""
    case = agent.CASES[case_id]
    lookups = json.dumps(case["evidence"], indent=1, ensure_ascii=False)
    out = agent.ask(agent.Verdict, [("system", BASELINE), ("human", (
        f"{agent.email_text(case['email'])}\n\n<lookups>\n{lookups}\n</lookups>"))], config)
    verdict, rules = agent.verdict_of({a.rule: a.answer for a in out.answers})
    return {"verdict": verdict, "rules": " ".join(rules)}


def hookline(case_id, config):
    store = InMemoryStore(index=agent.INDEX)
    agent.load_precedents(store)
    out = agent.build(InMemorySaver(), store).invoke(
        {"case_id": case_id}, {**config, "configurable": {"thread_id": case_id}, "recursion_limit": 60})
    return {"verdict": out["decision"]["verdict"], "rules": " ".join(out["decision"]["rules"]),
            "sent_to_reviewer": "__interrupt__" in out, "actions_run": len(store.search(agent.MAILBOX))}


SYSTEMS = {"baseline": baseline, "hookline": hookline}
lock = threading.Lock()


def run(job):
    system, case_id, n = job
    counter, start = CallCounter(), time.time()
    try:
        row = SYSTEMS[system](case_id, {"callbacks": [counter]})
    except Exception as err:  # a failed run is saved, and counts as incorrect
        row = {"verdict": "error", "error": f"{type(err).__name__}: {str(err)[:200]}"}
    row.update(case_id=case_id, system=system, run=n, model=counter.model, tokens=counter.tokens,
               seconds=round(time.time() - start, 1))
    with lock:
        new = not OUT.exists()
        with OUT.open("a", newline="") as f:
            writer = csv.DictWriter(f, FIELDS)
            if new:
                writer.writeheader()
            writer.writerow(row)
    print(f"{system:9} run {n} {case_id} {row['verdict']}", flush=True)


if __name__ == "__main__":
    ids = [r["case_id"] for r in csv.DictReader((agent.DATA / "golden.csv").open())]  # the ids only, never the labels
    done = {(r["system"], r["case_id"], r["run"]) for r in csv.DictReader(OUT.open())} if OUT.exists() else set()
    OUT.parent.mkdir(exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(run, [(s, c, str(n)) for n in (1, 2, 3) for s in SYSTEMS for c in ids if (s, c, str(n)) not in done]))
