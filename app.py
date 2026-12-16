"""Hookline's reviewer page: a small API over the agents, and the page itself in web/. Run it with: python app.py"""
import os
import re
import threading
from pathlib import Path
from typing import Literal

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from langgraph.types import Command
from pydantic import BaseModel, Field

load_dotenv()
import agent  # noqa: E402  (agent reads the keys that load_dotenv sets)

checkpointer, store = agent.open_database(os.environ["SUPABASE_DB_URL"])
agent.load_precedents(store)
hookline = agent.build(checkpointer, store)
working, errors = set(), {}  # the cases Hookline is working on now, and the error of each case that stopped
NOTES = ("hookline", "notes")
TITLES = dict(re.findall(r"^(?:### |\*\*)([TR][\d.]+) · (.+?)(?:\.\*\*.*)?$", agent.POLICY, re.M))  # each tier's and rule's title
CaseId = Literal[tuple(agent.CASES)]
app = FastAPI(title="Hookline")


class Choice(BaseModel):
    outcome: Literal[tuple(agent.LADDER)]
    reason: str = ""


def settings(case_id):
    return {"configurable": {"thread_id": case_id}, "recursion_limit": 60}


class Point(BaseModel):
    rule: agent.Rule
    note: str = Field(description="The fact that proves it, as one full sentence of at most 14 words.")
    quote: str = Field(description="The words in the email's subject or body that this is about, copied exactly. "
                                   "Empty if it is about an address, a link or a file.")


class Note(BaseModel):  # the points come first, so the summary can leave them out
    points: list[Point] = Field(description="One for each rule listed as broken or unclear, in the same order. Empty if none is.")
    summary: str = Field(description="What this email is, and what it wants from the student or why it is fine. One or two "
                                     "short sentences, 20 words at most, that add to the points and don't repeat them.")


COLLEAGUE = f"""You and a colleague review suspicious email at Larkfield University. You have looked into the email below and
the decision is made. Your colleague glances over and asks "what's this one?" Answer the way people talk, in short sentences
with contractions and no jargon. These summaries sound right:
- This isn't the library. Someone copied its sign-in page to collect passwords.
- This one's fine. It's the real box office, selling tickets on its own site.
- This is a listed coach, but they want the student to wire $300 for jerseys.
- This is a nanny job from a family nobody can find. It wants the student's bank details.
The proof goes in the points, so the summary doesn't repeat it: who the directory lists, the site a link opens, what a form
asks for, how many days old a domain is. These points sound right:
- The link opens libary-renew.net, which the library doesn't own.
- The directory lists the real coach at t.moss@larkfield.edu.
Also:
- Say a sender is real only if a lookup confirmed it. Otherwise say who they claim to be. A real address can be hacked.
- If a rule is unclear, say what was found and what is still unknown.
- Whoever got the email is "the student". Everyone else is "they", even if the facts below say he or she.
- Write dates like Oct 21, with no year.
- Leave out rule numbers, tool names, what checked out fine, and advice. Use only the facts below.
{agent.DATA_NOTE}"""


def write_note(case_id):
    """Explain a decision the way a colleague would. It comes after the verdict and only the reviewer reads it, so it never
    changes what Hookline decides. If it fails, the page shows the adjudicator's reasons instead."""
    state = hookline.get_state(settings(case_id)).values
    d, found = state["decision"], {f["rule"]: f["evidence"] for f in state["findings"]}
    facts = "\n".join(f"{a['rule']} {TITLES[a['rule']]}: {a['answer']}. {found.get(a['rule']) or a['why']}" for a in d["answers"])
    note = agent.ask(Note, [("system", COLLEAGUE), ("human", (
        f"{agent.email_text(agent.CASES[case_id]['email'])}\n\nWhat was checked, where yes means the rule is broken:\n{facts}\n\n"
        f"Decision: {d['verdict']}. {d['rationale']}"))])
    store.put(NOTES, case_id, note.model_dump(), index=False)


def in_background(case_id, value):
    """Start or resume Hookline in a thread, as DADA4's review page does, so the page stays responsive."""
    if case_id in working:
        raise HTTPException(409, "Hookline is already working on this case.")
    working.add(case_id)
    errors.pop(case_id, None)

    def work():
        try:
            hookline.invoke(value, settings(case_id))
        except Exception as err:
            errors[case_id] = f"{type(err).__name__}: {str(err)[:200]}"
        else:
            if store.get(NOTES, case_id) is None:
                write_note(case_id)
        finally:
            working.discard(case_id)

    threading.Thread(target=work, daemon=True).start()


def status(case_id, saved):
    return "Running" if case_id in working else "Stopped" if case_id in errors else saved["status"] if saved else "New"


@app.middleware("http")
async def check_for_changes(request, call_next):
    """Have browsers check for a newer page each time, so a deploy shows up at once."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/cases")
def cases():
    """The emails and the policy's titles. They never change, so the page asks for them once."""
    return {"titles": TITLES, "ladder": agent.LADDER, "emails": {cid: c["email"] for cid, c in agent.CASES.items()}}


@app.get("/api/cases/{case_id}")
def show_case(case_id: CaseId):
    """The status of every case, and everything Hookline has found so far on this one."""
    state = hookline.get_state(settings(case_id))
    saved = {item.key: item.value for item in store.search(agent.DECISIONS, limit=500)}
    notes = {item.key: item.value for item in store.search(NOTES, limit=500)}
    queue = {cid: {"status": status(cid, saved.get(cid)), "summary": notes.get(cid, {}).get("summary", ""),
                   **{k: saved.get(cid, {}).get(k, "") for k in ("verdict", "proposed", "outcome")}} for cid in agent.CASES}
    return {"queue": queue, "case": {
        **{k: state.values.get(k) or [] for k in ("checks", "findings", "trace")}, "decision": state.values.get("decision"),
        "next": state.next, "note": notes.get(case_id), "saved": saved.get(case_id), "error": errors.get(case_id)}}


@app.post("/api/cases/{case_id}/run")
def run(case_id: CaseId):
    state, item = hookline.get_state(settings(case_id)), store.get(agent.DECISIONS, case_id)
    if state.interrupts:
        raise HTTPException(409, "This case is waiting for your decision.")
    if (state.values and not state.next) or (item and item.value["status"] == "Closed"):
        raise HTTPException(409, "This case is closed.")
    in_background(case_id, None if state.values else {"case_id": case_id})  # None continues a case that stopped


@app.post("/api/cases/{case_id}/decide")
def decide(case_id: CaseId, choice: Choice):
    """Resume the case with the reviewer's outcome. Approving sends the proposed action as the outcome."""
    state = hookline.get_state(settings(case_id))
    if not state.interrupts or case_id in working:
        raise HTTPException(409, "This case is not waiting for a reviewer.")
    if choice.outcome != state.values["decision"]["action"] and not choice.reason.strip():
        raise HTTPException(422, "Give a reason for choosing another outcome.")
    in_background(case_id, Command(resume={"outcome": choice.outcome, "reason": choice.reason.strip()}))


app.mount("/", StaticFiles(directory=Path(__file__).parent / "web", html=True))

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", 7860)))
