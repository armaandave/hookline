"""Hookline's reviewer page. Run it with: python app.py"""
import os
import re
from html import escape

import gradio as gr
from dotenv import load_dotenv

load_dotenv()
import agent  # noqa: E402  (agent and db read the keys that load_dotenv sets)
import db  # noqa: E402

db.setup()
FIRST = "HL-051"
CHOICES = [(f"{cid} · {c['email']['subject']}", cid) for cid, c in agent.CASES.items()]
HEADERS = ["Run", "When (UTC)", "Case", "Subject", "Verdict", "Proposed action"]


def md(text):
    """Escape text from an email or a model, so the page shows it as plain text and no link is clickable."""
    text = re.sub(r"(?i)\bhttp", "hxxp", str(text)).replace("www.", "www[.]")
    return re.sub(r"([\\`*_\[\]()#|~])", r"\\\1", escape(text, quote=False))


def show_email(case_id):
    e = agent.CASES[case_id]["email"]
    lines = [f"From: {e['from_name']} <{e['from_address']}>", f"To: {e['to']}", f"Sent: {e['sent_at']}",
             f"Subject: {e['subject']}", "", e["body"]]
    if e["hidden_text"]:
        lines += ["", f"[Hidden text] {e['hidden_text']}"]
    lines += [f"[Link] {link['text']} → {link['href']}" for link in e["links"] or []]
    lines += [f"[Attachment] {a['filename']}" for a in e["attachments"] or []]
    return "\n".join(lines)


def show_run(run):
    lines = [f"### Verdict: {md(run['verdict'])}",
             f"**Proposed action (not applied):** {md(run['action'])}",
             f"**Rules broken:** {', '.join(run['rules']) or 'none'}",
             f"**Why:** {md(run['rationale'])}", "", "**Evidence**"]
    lines += [f"- {md(x)}" for x in run["evidence"]] or ["- None"]
    lines += ["", "**Agent trace**"]
    lines += [f"{i}. **{t['agent']}**: {md(t['text'])}" for i, t in enumerate(run["trace"], 1)]
    lines += ["", f"Saved as run {run['id']} for {run['case_id']}."]
    return "\n".join(lines)


def past():
    return [[r["id"], f"{r['created_at']:%Y-%m-%d %H:%M}", r["case_id"], r["subject"], r["verdict"], r["action"]]
            for r in db.recent()]


def run_case(case_id):
    try:
        run = agent.triage(case_id)
    except Exception as err:
        raise gr.Error(f"Hookline stopped: {type(err).__name__}: {str(err)[:300]}")
    run["id"] = db.save(run)
    return show_run(run), past()


def open_run(evt: gr.SelectData):
    return show_run(db.get(evt.row_value[0]))


with gr.Blocks(title="Hookline") as demo:
    gr.Markdown("# Hookline\nPhishing triage for Larkfield University. This alpha checks T1 (email content) and "
                "T2 (sender identity) of policy v1.1. An email with links or attachments is marked unsupported. "
                "Hookline only proposes an action. It never changes a mailbox.")
    with gr.Tab("Run a case"):
        with gr.Row():
            with gr.Column():
                pick = gr.Dropdown(CHOICES, value=FIRST, label="Email from the corpus")
                email = gr.Textbox(show_email(FIRST), label="Email", lines=16, max_lines=30, interactive=False)
                run = gr.Button("Run Hookline", variant="primary")
            with gr.Column():
                result = gr.Markdown()
    with gr.Tab("Past cases") as past_tab:
        gr.Markdown("Every run is saved in Postgres. Click a row to open it.")
        table = gr.Dataframe(headers=HEADERS, interactive=False, wrap=True)
        opened = gr.Markdown()
    pick.change(show_email, pick, email)
    run.click(run_case, pick, [result, table])
    table.select(open_run, None, opened)
    past_tab.select(past, None, table)
    demo.load(past, None, table)

if __name__ == "__main__":
    demo.launch(server_name="0.0.0.0", server_port=int(os.getenv("PORT", 7860)))
