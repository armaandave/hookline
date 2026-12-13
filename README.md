# Hookline alpha

Hookline triages phishing email for Larkfield University, a made-up school, against the policy in
`data/policy.md`. The alpha checks T1 and T2 and marks an email with links or attachments unsupported.

Live app: https://hookline-8i2r.onrender.com

## Setup

You need Python 3.13, a Google AI Studio API key, and a Postgres connection string, such as Supabase's
session pooler string. The dependencies are in `requirements.txt`.

```
pip install -r requirements.txt
cp example.env .env          # then fill in the two values
python app.py                # then open http://localhost:7860
```

The app creates its table the first time it starts. `python test_golden.py` runs the alpha test and
writes `results/alpha_test.csv`.

`render.yaml` deploys the app as a Render Blueprint. Enter `GOOGLE_API_KEY` and `SUPABASE_DB_URL` when
Render asks for them.
