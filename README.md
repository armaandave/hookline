# Hookline

Hookline triages phishing email for Larkfield University, a made-up school, against the policy in
`data/policy.md`. A supervisor sends each email to the specialists it needs. An adjudicator decides the
verdict with similar past decisions in hand. A reviewer approves or changes every action before the
action agent applies it to a simulated mailbox.

Live app: https://hookline-8i2r.onrender.com

## Files

- `agent.py`: the agents, tools, graph and database setup
- `app.py`: the reviewer page's server. It runs the agents and writes the short note that explains each verdict
- `web/`: the reviewer page, written in HTML, CSS and Preact with no build step
- `run_eval.py` and `score_eval.py`: the evaluation
- `data/`: the policy, the corpus, the golden set, and `precedents.json`, the starting past decisions,
  made on the ten corpus cases outside the golden set
- `results/`: `runs.csv`, with one row per evaluation run, and `scores.md`, with the tables

## Setup

You need Python 3.13, a DeepSeek API key for the model, a Google AI Studio API key for the embeddings,
and a Postgres connection string, such as Supabase's session pooler string. The dependencies are in
`requirements.txt`.

```
pip install -r requirements.txt
cp .env.example .env         # then fill in the three values
python app.py                # then open http://localhost:7860
```

The first time it starts, the app creates its tables, turns on pgvector, and saves the starting past
decisions.

## Evaluation

```
python run_eval.py           # runs Hookline and the baseline 3 times on every golden case
python score_eval.py         # computes the tables from results/runs.csv, with no model calls
```

`run_eval.py` reads only the case ids from `golden.csv`. If it stops, run it again and it continues
where it stopped. Each run gets an in-memory store with the starting past decisions, so the evaluation
never touches the app's database.

## Deploy

`render.yaml` deploys the app as a Render Blueprint. Enter `DEEPSEEK_API_KEY`, `GOOGLE_API_KEY` and
`SUPABASE_DB_URL` when Render asks for them.
