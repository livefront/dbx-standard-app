#!/usr/bin/env node
// Seed demo rows into the app's Lakebase tables, as you (not the app).
//
//   npm run seed -- --profile <databricks-profile> [--branch dev] [--project dbx-std-app]
//
// Needs the app deployed first (it creates the `app` schema) and your user in
// databricks_superuser on the project (true for the project's creator).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import pg from "pg";

const { values: args } = parseArgs({
  options: {
    profile: { type: "string" },
    branch: { type: "string", default: "dev" },
    project: { type: "string", default: "dbx-std-app" },
  },
});
if (!args.profile) {
  console.error("Usage: npm run seed -- --profile <databricks-profile> [--branch dev]");
  process.exit(1);
}

const cli = (...a) =>
  JSON.parse(execFileSync("databricks", [...a, "--profile", args.profile, "-o", "json"], { encoding: "utf8" }));

const endpoint = `projects/${args.project}/branches/${args.branch}/endpoints/primary`;
const host = cli("postgres", "get-endpoint", endpoint).status.hosts.host;
const { token } = cli("postgres", "generate-database-credential", endpoint);
const { userName } = cli("current-user", "me");

const client = new pg.Client({ host, user: userName, password: token, database: "databricks_postgres", ssl: true });
await client.connect();
try {
  // The synced schema name differs per target (dev mode prefixes it); find it by its table.
  const { rows } = await client.query(
    `SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'ticket_facts' AND table_schema <> 'app'`,
  );
  if (rows.length !== 1) throw new Error(`Expected one synced ticket_facts table, found ${rows.length}`);
  const synced = rows[0].table_schema;

  const sql = readFileSync(new URL("../server/db/seed.sql", import.meta.url), "utf8").replaceAll("{{SYNCED}}", synced);
  await client.query("BEGIN");
  await client.query(sql);
  await client.query("COMMIT");

  const counts = await client.query(
    `SELECT (SELECT count(*) FROM app.ticket_triage)::int AS triage, (SELECT count(*) FROM app.action_items)::int AS actions`,
  );
  console.log(`Seeded ${args.branch} (synced schema ${synced}):`, counts.rows[0]);
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  throw err;
} finally {
  await client.end();
}
