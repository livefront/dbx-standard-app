-- KPI strip for the Support Console. Runs on the SQL warehouse via the AppKit
-- analytics plugin, as the app's service principal.
-- SLA columns are computed in gold_ticket_facts from the same definition Genie uses.
-- 30-day windows are anchored to the latest ticket date, matching the Genie space.
-- The table name differs per bundle target, so the app passes it in (GOLD_TICKET_FACTS).
-- @param ticket_facts_table STRING = dev_sridderhoff_dbx_std_app.dev_sam_ridderhoff_gold.gold_ticket_facts
WITH tickets AS (
  SELECT * FROM IDENTIFIER(:ticket_facts_table)
),
anchor AS (
  SELECT MAX(created_date) AS d FROM tickets
),
flagged AS (
  SELECT
    t.*,
    CASE WHEN t.sla_breached THEN 1 ELSE 0 END AS breached,
    CASE
      WHEN t.created_date > a.d - INTERVAL 30 DAYS THEN 'current'
      WHEN t.created_date > a.d - INTERVAL 60 DAYS THEN 'prior'
    END AS period
  FROM tickets t CROSS JOIN anchor a
)
SELECT
  COUNT_IF(status = 'open') AS open_tickets,
  COUNT_IF(status = 'open' AND priority = 'urgent') AS open_urgent,
  COUNT_IF(status = 'open' AND sla_breached) AS open_breaching,
  ROUND(100.0 * AVG(CASE WHEN period = 'current' THEN breached END), 1) AS breach_rate_pct,
  ROUND(100.0 * AVG(CASE WHEN period = 'prior' THEN breached END), 1) AS breach_rate_prior_pct,
  CAST(MEDIAN(CASE WHEN period = 'current' THEN first_response_minutes END) AS DOUBLE) AS median_frt_min,
  CAST(MEDIAN(CASE WHEN period = 'prior' THEN first_response_minutes END) AS DOUBLE) AS median_frt_prior_min,
  CAST((SELECT d FROM anchor) AS STRING) AS window_end,
  CAST(MAX(created_at) AS STRING) AS data_through
FROM flagged
