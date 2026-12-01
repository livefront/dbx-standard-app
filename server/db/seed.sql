-- Demo data for the app-owned tables so the console doesn't start empty.
-- Idempotent: re-running adds nothing. Run with `npm run seed` (see scripts/seed.mjs).
-- {{SYNCED}} is replaced with the synced-tables schema for the branch.

-- Triage on the first 15 open tickets: a mix of assignees, statuses, a few
-- priority overrides (bumped one level) and notes.
WITH open_tickets AS (
  SELECT ticket_id, priority, row_number() OVER (ORDER BY ticket_id) AS n
  FROM "{{SYNCED}}".ticket_facts
  WHERE status = 'open'
)
INSERT INTO app.ticket_triage (ticket_id, assignee, triage_status, priority_override, notes, updated_by)
SELECT
  ticket_id,
  (ARRAY['alex.kim@example.com', 'priya.shah@example.com', 'jordan.lee@example.com', NULL])[1 + n % 4],
  (ARRAY['new', 'in_progress', 'waiting', 'in_progress', 'done'])[1 + n % 5],
  CASE WHEN n % 6 = 0 AND priority <> 'urgent' THEN
    CASE priority WHEN 'low' THEN 'medium' WHEN 'medium' THEN 'high' ELSE 'urgent' END
  END,
  CASE n % 3
    WHEN 0 THEN 'Customer confirmed impact; waiting on logs.'
    WHEN 1 THEN 'Reproduced in staging.'
  END,
  'seed'
FROM open_tickets
WHERE n <= 15
ON CONFLICT (ticket_id) DO NOTHING;

-- Six action items on open tickets, not yet synced to Jira.
WITH open_tickets AS (
  SELECT ticket_id, customer_id, category, company_name, row_number() OVER (ORDER BY ticket_id) AS n
  FROM "{{SYNCED}}".ticket_facts
  WHERE status = 'open'
)
INSERT INTO app.action_items (ticket_id, customer_id, title, description, source, source_ref, status, assignee, created_by)
SELECT
  ticket_id,
  customer_id,
  CASE category
    WHEN 'billing' THEN 'Review invoice and issue credit if warranted'
    WHEN 'bug' THEN 'Reproduce and file an engineering bug'
    WHEN 'integration' THEN 'Check integration logs for failed syncs'
    WHEN 'access' THEN 'Restore user access and audit SSO config'
    ELSE 'Send how-to guide and offer a walkthrough'
  END,
  'Follow-up for ' || company_name || ' (ticket #' || ticket_id || ').',
  CASE WHEN n % 2 = 0 THEN 'genie' ELSE 'manual' END,
  'seed:' || ticket_id,
  CASE WHEN n % 3 = 0 THEN 'in_progress' ELSE 'open' END,
  (ARRAY['alex.kim@example.com', 'priya.shah@example.com', 'jordan.lee@example.com'])[1 + n % 3],
  'seed'
FROM open_tickets o
WHERE n IN (1, 2, 4, 7, 9, 12)
  AND NOT EXISTS (SELECT 1 FROM app.action_items a WHERE a.source_ref = 'seed:' || o.ticket_id);
