// Runtime config injected by the bundle (databricks.yml -> apps.config.env).

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const TABLE_FQN = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/;

function required(name: string, pattern: RegExp, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value || !pattern.test(value)) throw new Error(`Invalid or missing ${name}: ${value}`);
  return value;
}

export const config = {
  /** Postgres schema holding the Lakebase synced copies of the gold tables. */
  syncedSchema: required("SYNCED_SCHEMA", IDENTIFIER, "synced"),
  /** UC name of gold_ticket_facts for warehouse (analytics) queries; differs per target. */
  goldTicketFacts: required("GOLD_TICKET_FACTS", TABLE_FQN),
};
