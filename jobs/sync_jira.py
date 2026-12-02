"""Pull Jira status changes back into the app's action items (Jira -> Lakebase).

The app pushes its own changes to Jira immediately (server/routes/actions.ts); this job
covers the other direction: someone moves or edits the Story in Jira.

Conflict rule: the most recent change wins. If the Jira issue changed after the app's
last edit to the action, the action takes Jira's status; otherwise the app's status
stands (and the app already pushed it). Jira has no "cancelled", so a Done issue leaves
a cancelled action cancelled.
"""

import argparse
import json
from datetime import datetime

import psycopg
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.serving import ExternalFunctionRequestHttpMethod

parser = argparse.ArgumentParser()
parser.add_argument("--endpoint", required=True, help="projects/<p>/branches/<b>/endpoints/<e>")
parser.add_argument("--connection", required=True, help="UC HTTP connection to Jira")
args = parser.parse_args()

w = WorkspaceClient()

STATUS_FOR_CATEGORY = {"new": "open", "indeterminate": "in_progress", "done": "done"}


def jira_search(keys: list[str]) -> dict[str, dict]:
    """Current status and update time for the given issue keys, via the UC connection."""
    found: dict[str, dict] = {}
    for i in range(0, len(keys), 50):
        batch = keys[i : i + 50]
        resp = w.serving_endpoints.http_request(
            conn=args.connection,
            method=ExternalFunctionRequestHttpMethod.POST,
            path="/search/jql",
            json={"jql": f"key in ({','.join(batch)})", "fields": ["status", "updated"], "maxResults": 100},
        )
        body = resp.contents.read() if hasattr(resp, "contents") and resp.contents else resp.text
        for issue in json.loads(body).get("issues", []):
            status = issue["fields"]["status"]
            found[issue["key"]] = {
                "name": status["name"],
                "category": status["statusCategory"]["key"],
                # Jira format: 2026-12-01T10:15:30.123-0600
                "updated": datetime.strptime(issue["fields"]["updated"], "%Y-%m-%dT%H:%M:%S.%f%z"),
            }
    return found


endpoint = w.postgres.get_endpoint(name=args.endpoint)
token = w.postgres.generate_database_credential(endpoint=args.endpoint).token

with psycopg.connect(
    host=endpoint.status.hosts.host,
    dbname="databricks_postgres",
    user=w.current_user.me().user_name,
    password=token,
    sslmode="require",
    autocommit=True,
) as conn:
    rows = conn.execute(
        """SELECT id, jira_key, status, jira_updated_at, updated_at
           FROM app.action_items WHERE jira_key IS NOT NULL"""
    ).fetchall()
    issues = jira_search([r[1] for r in rows]) if rows else {}

    changed = missing = 0
    for action_id, key, status, jira_updated_at, updated_at in rows:
        issue = issues.get(key)
        if issue is None:
            conn.execute(
                "UPDATE app.action_items SET sync_state = 'error', sync_error = %s WHERE id = %s AND sync_state <> 'error'",
                (f"{key} was not found in Jira (deleted or moved?)", action_id),
            )
            missing += 1
            continue
        if jira_updated_at is not None and issue["updated"] <= jira_updated_at:
            continue  # nothing new in Jira
        new_status = status
        if issue["updated"] > updated_at:  # Jira changed after the app's last edit: Jira wins
            new_status = STATUS_FOR_CATEGORY.get(issue["category"], status)
            if new_status == "done" and status == "cancelled":
                new_status = "cancelled"
        conn.execute(
            """UPDATE app.action_items
               SET status = %s, jira_status = %s, jira_updated_at = %s,
                   sync_state = 'synced', sync_error = NULL, last_synced_at = now()
               WHERE id = %s""",
            (new_status, issue["name"], issue["updated"], action_id),
        )
        changed += 1

    print(f"Checked {len(rows)} actions linked to Jira: {changed} updated from Jira, {missing} missing in Jira.")
