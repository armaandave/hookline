# Hookline alpha

Hookline triages phishing email for Larkfield University, a made-up school. It checks each email against
the Larkfield Student Mail Safety Policy v1.1 in `data/policy.md`.

Live app: https://hookline-8i2r.onrender.com

## What the alpha does

- **Supervisor.** An email with links or attachments is marked unsupported, because the link (T3) and
  attachment (T4) specialists come in FP4. For any other email, the supervisor decides whether the sender
  needs checking before the adjudicator decides.
- **Sender specialist.** Checks T2 (sender identity) with three tools: `lookup_directory`,
  `lookup_registry` and `whois_domain`. They answer from the simulated lookup data in the corpus.
- **Adjudicator.** Judges T1 (email content) and T2, cites the rules broken, gives the evidence and a
  rationale, and proposes an action: Allow, Warn or Quarantine.
- **Storage.** Every run is saved in Postgres, in the `hookline_cases` table, and listed on the Past cases tab.
- **Safety.** Hookline only proposes an action. It has no tool that changes a mailbox.

## Files

| File | What it is |
|---|---|
| `app.py` | The reviewer page, built with Gradio |
| `agent.py` | The LangGraph agents, tools and prompts |
| `db.py` | Saves and loads runs in Postgres |
| `test_golden.py` | Runs the golden cases the alpha supports, plus two it doesn't, and compares the verdicts with the final labels |
| `data/` | The FP2 policy, corpus and golden set |
| `results/` | Results of `test_golden.py` |

## Run it on your computer

You need Python 3.13, a Google AI Studio API key, and a Postgres connection string, such as Supabase's
session pooler string. The dependencies are in `requirements.txt`.

```
pip install -r requirements.txt
cp example.env .env          # then fill in the two values
python app.py                # then open http://localhost:7860
```

The app creates its table the first time it starts. To run the alpha test, use `python test_golden.py`.
It saves every run and writes `results/alpha_test.csv`.

## Deploy

`render.yaml` is a Render Blueprint. In Render, choose New > Blueprint, pick this repository, and enter
`GOOGLE_API_KEY` and `SUPABASE_DB_URL`. A free Render app sleeps after 15 minutes without traffic and
takes about a minute to wake up.
