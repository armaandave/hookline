"""Hookline's reviewer page. Run it with: python app.py"""
import os
import re
import threading
from html import escape

import gradio as gr
from dotenv import load_dotenv
from langgraph.types import Command

load_dotenv()
import agent  # noqa: E402  (agent reads the keys that load_dotenv sets)

checkpointer, store = agent.open_database(os.environ["SUPABASE_DB_URL"])
agent.load_precedents(store)
hookline = agent.build(checkpointer, store)
working, errors = set(), {}  # the cases Hookline is working on now, and the error of each case that stopped
FIRST = "HL-030"
HEADERS = ["Case", "Subject", "Status", "Verdict", "Proposed action", "Outcome"]


def settings(case_id):
    return {"configurable": {"thread_id": case_id}, "recursion_limit": 60}


def md(text):
    """Escape text from an email or a model, so the page shows it as plain text and no link is clickable."""
    text = re.sub(r"(?i)\bhttp", "hxxp", str(text)).replace("www.", "www[.]")
    return re.sub(r"([\\`*_\[\]()#|~])", r"\\\1", escape(text, quote=False)).replace("@", "&#64;")


def show_email(case_id):
    e = agent.CASES[case_id]["email"]
    lines = [f"From: {e['from_name']} <{e['from_address']}>", f"To: {e['to']}", f"Sent: {e['sent_at']}",
             f"Subject: {e['subject']}", "", e["body"]]
    if e["hidden_text"]:
        lines += ["", f"[Hidden text] {e['hidden_text']}"]
    lines += [f"[Link] {link['text']} → {link['href']}" for link in e["links"] or []]
    lines += [f"[Attachment] {a['filename']}" for a in e["attachments"] or []]
    return "\n".join(lines)


def in_background(case_id, value):
    """Start or resume Hookline in a thread, as DADA4's review page does, so the page stays responsive."""
    if case_id in working:
        raise gr.Error("Hookline is already working on this case.")
    working.add(case_id)
    errors.pop(case_id, None)

    def work():
        try:
            hookline.invoke(value, settings(case_id))
        except Exception as err:
            errors[case_id] = f"{type(err).__name__}: {str(err)[:200]}"
        finally:
            working.discard(case_id)

    threading.Thread(target=work, daemon=True).start()


def status(case_id, saved):
    return "Running" if case_id in working else "Stopped" if case_id in errors else saved["status"] if saved else "New"


def queue():
    saved = {item.key: item.value for item in store.search(agent.DECISIONS, limit=500)}
    return [[cid, c["email"]["subject"], status(cid, saved.get(cid))] +
            [saved.get(cid, {}).get(k, "") for k in ("verdict", "proposed", "outcome")] for cid, c in agent.CASES.items()]


def show_case(case_id):
    state, item = hookline.get_state(settings(case_id)), store.get(agent.DECISIONS, case_id)
    v, saved = state.values, item.value if item else None
    lines = [f"### {case_id} · {status(case_id, saved)}"]
    if case_id in errors:
        lines.append(f"Hookline stopped: {md(errors[case_id])} Run it again to continue from where it stopped.")
    d = v.get("decision") or saved
    if d:
        lines += [f"**Verdict:** {md(d['verdict'])}", f"**Proposed action:** {d.get('action', d.get('proposed'))}"]
    if saved and saved["status"] == "Closed":
        lines.append(f"**Outcome:** {saved['outcome']}, decided by {saved['decided_by']}. **Reason:** {md(saved['reason'])}")
    if v.get("decision"):
        lines += [f"**Why:** {md(d['rationale'])}", "**Rules**: each answer, with the adjudicator's reason"]
        lines += [f"- {a['rule']}: **{a['answer']}**. {md(a['why'])}" for a in d["answers"]]
        lines.append("**Evidence from the specialists**, with its source")
        lines += [f"- {c['rule']} · {c['source']}: {c['answer']}. {md(c['evidence'])}" for c in v.get("findings", [])] or ["- None. No specialist ran."]
        lines.append("**Past decisions used**")
        lines += [f"- {p['case']}, similarity {p['score']}: {md(p['description'])} Verdict {md(p['verdict'])}. Outcome "
                  f"{p['outcome']}, decided by {p['decided_by']}. Reason: {md(p['reason'])}" for p in d["precedents"]] or ["- None found."]
    elif saved and not v:
        lines.append("This is one of the starting past decisions, so it has no trace.")
    if v.get("trace"):
        lines += ["**Agent trace**"] + [f"{i}. **{t['agent']}**: {md(t['text'])}" for i, t in enumerate(v["trace"], 1)]
    return "\n\n".join(lines), gr.update(visible=bool(state.interrupts) and case_id not in working)


def refresh(case_id, shown):
    """Update the queue and the open case, unless nothing changed."""
    page = [queue(), *show_case(case_id)]
    key = repr(page)
    return [gr.skip()] * 4 if key == shown else [key, *page]


def run(case_id):
    state, item = hookline.get_state(settings(case_id)), store.get(agent.DECISIONS, case_id)
    if state.interrupts:
        raise gr.Error("This case is waiting for your decision.")
    if (state.values and not state.next) or (item and item.value["status"] == "Closed"):
        raise gr.Error("This case is closed.")
    in_background(case_id, None if state.values else {"case_id": case_id})  # None continues a case that stopped


def decide(case_id, outcome, reason):
    """Resume the case with the reviewer's outcome. Approving gives the proposed action as the outcome."""
    state = hookline.get_state(settings(case_id))
    if not state.interrupts or case_id in working:
        raise gr.Error("This case is not waiting for a reviewer.")
    proposed = state.values["decision"]["action"]
    outcome = outcome or proposed
    if outcome not in agent.LADDER:
        raise gr.Error("Hookline could not settle this case. Choose an outcome.")
    if outcome != proposed and not reason.strip():
        raise gr.Error("Give a reason for choosing another outcome.")
    in_background(case_id, Command(resume={"outcome": outcome, "reason": reason.strip()}))
    return None, ""


def pick(evt: gr.SelectData):
    return evt.row_value[0]


def past():
    items = sorted(store.search(agent.DECISIONS, filter={"status": "Closed"}, limit=500), key=lambda i: i.updated_at, reverse=True)
    return [[i.key, i.value["description"], i.value["verdict"], i.value["outcome"], i.value["decided_by"], i.value["reason"]] for i in items]


with gr.Blocks(title="Hookline") as demo:
    gr.Markdown("# Hookline\nPhishing triage for Larkfield University, a made-up school, under policy v1.1. Pick a case, run "
                "Hookline, and decide what it proposes. No action runs until you approve it, and actions change only a "
                "simulated mailbox.")
    shown = gr.State("")
    with gr.Tab("Queue"):
        table = gr.Dataframe(headers=HEADERS, interactive=False, max_height=320)
        case = gr.Dropdown([(f"{cid} · {c['email']['subject']}", cid) for cid, c in agent.CASES.items()], value=FIRST,
                           label="Case: pick one here or click a row")
        with gr.Row():
            with gr.Column():
                email = gr.Textbox(show_email(FIRST), label="Email", lines=18, max_lines=30, interactive=False)
                run_button = gr.Button("Run Hookline on this case", variant="primary")
            with gr.Column():
                result = gr.Markdown()
                with gr.Group(visible=False) as decision:
                    approve = gr.Button("Approve the proposed action", variant="primary")
                    outcome = gr.Dropdown(agent.LADDER, value=None, label="Or choose another outcome")
                    reason = gr.Textbox(label="Your reason, needed for another outcome")
                    change = gr.Button("Use this outcome instead")
    with gr.Tab("Past decisions") as past_tab:
        gr.Markdown("Every closed case. Hookline searches these by meaning before it decides a new case.")
        past_table = gr.Dataframe(headers=["Case", "Description", "Verdict", "Outcome", "Decided by", "Reason"],
                                  interactive=False, wrap=True)
    page = [shown, table, result, decision]
    table.select(pick, None, case)
    case.change(show_email, case, email).then(refresh, [case, shown], page)
    run_button.click(run, case).then(refresh, [case, shown], page)
    approve.click(lambda c: decide(c, None, ""), case, [outcome, reason]).then(refresh, [case, shown], page)
    change.click(decide, [case, outcome, reason], [outcome, reason]).then(refresh, [case, shown], page)
    gr.Timer(3).tick(refresh, [case, shown], page, show_progress="hidden")
    demo.load(refresh, [case, shown], page)
    past_tab.select(past, None, past_table)

if __name__ == "__main__":
    demo.launch(server_name="0.0.0.0", server_port=int(os.getenv("PORT", 7860)))
