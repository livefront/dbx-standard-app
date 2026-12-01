"""Refresh the Lakebase synced tables after the support pipeline, then re-grant the app.

Synced tables use SNAPSHOT mode (their sources are materialized views), so they only
change when their sync pipeline runs. This starts each one, waits for it, then grants
the app's service principal read access on the synced schema. The grant must be
re-applied because the sync pipeline's role creates the tables, so default privileges
set by anyone else don't cover them.
"""

import argparse
import time

import psycopg
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.pipelines import UpdateInfoState

parser = argparse.ArgumentParser()
parser.add_argument("--synced-tables", required=True, help="Comma-separated UC names of synced tables")
parser.add_argument("--endpoint", required=True, help="projects/<p>/branches/<b>/endpoints/<e>")
parser.add_argument("--app-sp", required=True, help="App service principal client ID")
args = parser.parse_args()

w = WorkspaceClient()
tables = [t.strip() for t in args.synced_tables.split(",") if t.strip()]


def refresh(table: str) -> None:
    synced = w.postgres.get_synced_table(name=f"synced_tables/{table}")
    pipeline_id = synced.status.pipeline_id
    update_id = w.pipelines.start_update(pipeline_id=pipeline_id).update_id
    print(f"{table}: started update {update_id} on pipeline {pipeline_id}")
    while True:
        state = w.pipelines.get_update(pipeline_id=pipeline_id, update_id=update_id).update.state
        if state == UpdateInfoState.COMPLETED:
            print(f"{table}: refreshed")
            return
        if state in (UpdateInfoState.FAILED, UpdateInfoState.CANCELED):
            raise RuntimeError(f"{table}: sync pipeline update {update_id} ended {state}")
        time.sleep(15)


for t in tables:
    refresh(t)

# Every synced table on a branch lands in the Postgres schema named after its UC schema.
schemas = sorted({t.split(".")[1] for t in tables})
endpoint = w.postgres.get_endpoint(name=args.endpoint)
token = w.postgres.generate_database_credential(endpoint=args.endpoint).token
user = w.current_user.me().user_name

with psycopg.connect(
    host=endpoint.status.hosts.host,
    dbname="databricks_postgres",
    user=user,
    password=token,
    sslmode="require",
    autocommit=True,
) as conn:
    for schema in schemas:
        conn.execute(f'GRANT USAGE ON SCHEMA "{schema}" TO "{args.app_sp}"')
        conn.execute(f'GRANT SELECT ON ALL TABLES IN SCHEMA "{schema}" TO "{args.app_sp}"')
        print(f"Granted {args.app_sp} read on schema {schema}")
