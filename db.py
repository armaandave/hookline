"""Saves every run in Postgres, so reviewers can open past cases."""
import os

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

COLUMNS = "id, created_at, case_id, subject, verdict, action, rules, evidence, rationale, trace"


def connect():
    return psycopg.connect(os.environ["SUPABASE_DB_URL"], autocommit=True, prepare_threshold=None, row_factory=dict_row)


def setup():
    with connect() as conn:
        conn.execute("""create table if not exists hookline_cases (
            id bigserial primary key,
            created_at timestamptz not null default now(),
            case_id text not null,
            subject text not null,
            verdict text not null,
            action text not null,
            rules jsonb not null,
            evidence jsonb not null,
            rationale text not null,
            trace jsonb not null)""")


def save(run):
    with connect() as conn:
        return conn.execute(
            "insert into hookline_cases (case_id, subject, verdict, action, rules, evidence, rationale, trace) "
            "values (%s, %s, %s, %s, %s, %s, %s, %s) returning id",
            (run["case_id"], run["subject"], run["verdict"], run["action"], Jsonb(run["rules"]),
             Jsonb(run["evidence"]), run["rationale"], Jsonb(run["trace"]))).fetchone()["id"]


def recent(limit=200):
    with connect() as conn:
        return conn.execute(f"select {COLUMNS} from hookline_cases order by id desc limit %s", (limit,)).fetchall()


def get(run_id):
    with connect() as conn:
        return conn.execute(f"select {COLUMNS} from hookline_cases where id = %s", (run_id,)).fetchone()
