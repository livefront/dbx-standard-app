import type { Application, Request, RequestHandler } from "express";
import { z } from "zod";
import type { LakebasePool } from "@databricks/appkit";
import { config } from "../config.ts";

type Query = LakebasePool["query"];

const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const TRIAGE_STATUSES = ["new", "in_progress", "waiting", "done"] as const;

// Synced gold tickets. sla_target_minutes / sla_breached are computed in the gold
// layer from the same definition the Genie space uses.
const TICKETS_CTE = `
  tickets AS (
    SELECT * FROM "${config.syncedSchema}".ticket_facts
  )`;

/** Express 4 doesn't catch rejected promises; turn them into a 500 instead of a crash. */
function route(handler: RequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err: unknown) => {
      console.error(`[api] ${req.method} ${req.path} failed:`, err);
      if (!res.headersSent) res.status(500).json({ error: "Internal error" });
    });
  };
}

function userEmail(req: Request): string {
  return req.header("x-forwarded-email") ?? "local-dev@example.com";
}

const listParams = z.object({
  status: z.enum(["open", "resolved", "all"]).default("open"),
  priority: z.enum(PRIORITIES).optional(),
  plan_tier: z.enum(["Basic", "Pro", "Enterprise"]).optional(),
  triage_status: z.enum(TRIAGE_STATUSES).optional(),
  assignee: z.string().max(200).optional(),
  breaching: z.enum(["true"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const triageBody = z.object({
  assignee: z.string().trim().max(200).nullable(),
  triage_status: z.enum(TRIAGE_STATUSES),
  priority_override: z.enum(PRIORITIES).nullable(),
  notes: z.string().max(5000).nullable(),
});

export function registerConsoleRoutes(app: Application, query: Query): void {
  app.get("/api/me", (req, res) => {
    res.json({ email: userEmail(req) });
  });

  // Values the client passes to analytics queries (config/queries/*.sql).
  app.get("/api/config", (_req, res) => {
    res.json({ goldTicketFacts: config.goldTicketFacts });
  });

  // Ticket queue: synced gold tickets + the team's triage overlay.
  // Sorted most severe first, SLA breaches first within a priority, then oldest.
  app.get("/api/tickets", route(async (req, res) => {
    const parsed = listParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid filters", issues: parsed.error.issues });
      return;
    }
    const p = parsed.data;
    const where: string[] = [];
    const values: unknown[] = [];
    const add = (clause: string, value: unknown) => {
      values.push(value);
      where.push(clause.replace("?", `$${values.length}`));
    };
    if (p.status !== "all") add("t.status = ?", p.status);
    if (p.priority) add("coalesce(tr.priority_override, t.priority) = ?", p.priority);
    if (p.plan_tier) add("t.plan_tier = ?", p.plan_tier);
    if (p.triage_status) add("coalesce(tr.triage_status, 'new') = ?", p.triage_status);
    if (p.assignee === "unassigned") where.push("tr.assignee IS NULL");
    else if (p.assignee) add("tr.assignee = ?", p.assignee);
    if (p.breaching) where.push("t.sla_breached");
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    values.push(p.limit, p.offset);
    const { rows } = await query(
      `
      WITH ${TICKETS_CTE}
      SELECT t.ticket_id, t.customer_id, t.company_name, t.plan_tier, t.category, t.subject,
             t.priority, tr.priority_override,
             coalesce(tr.priority_override, t.priority) AS effective_priority,
             t.status, t.created_at, t.first_response_minutes, t.sla_target_minutes,
             t.sla_breached,
             tr.assignee, coalesce(tr.triage_status, 'new') AS triage_status,
             (SELECT count(*)::int FROM app.action_items a WHERE a.ticket_id = t.ticket_id) AS action_count,
             count(*) OVER ()::int AS total
      FROM tickets t
      LEFT JOIN app.ticket_triage tr ON tr.ticket_id = t.ticket_id
      ${whereSql}
      ORDER BY array_position(ARRAY['urgent','high','medium','low'], coalesce(tr.priority_override, t.priority)),
               t.sla_breached DESC NULLS LAST,
               t.created_at
      LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const { rows: assignees } = await query(
      "SELECT DISTINCT assignee FROM app.ticket_triage WHERE assignee IS NOT NULL ORDER BY 1",
    );
    res.json({
      total: rows[0]?.total ?? 0,
      tickets: rows.map(({ total: _total, ...r }) => r),
      assignees: assignees.map((a) => a.assignee as string),
    });
  }));

  // Side panel: one ticket with customer context, triage and its action items.
  app.get("/api/tickets/:id", route(async (req, res) => {
    const id = z.coerce.number().int().positive().safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "Invalid ticket id" });
      return;
    }
    const { rows } = await query(
      `
      WITH ${TICKETS_CTE}
      SELECT t.*,
             to_jsonb(c) - 'customer_id' - 'company_name' - 'plan_tier' - 'region' - 'industry'
               - 'seats' - 'mrr' AS customer,
             to_jsonb(tr) AS triage
      FROM tickets t
      LEFT JOIN "${config.syncedSchema}".customer_features c ON c.customer_id = t.customer_id
      LEFT JOIN app.ticket_triage tr ON tr.ticket_id = t.ticket_id
      WHERE t.ticket_id = $1`,
      [id.data],
    );
    if (rows.length === 0) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const { rows: actions } = await query(
      `SELECT id, title, status, source, assignee, due_date::text, jira_key, jira_status, sync_state, created_at
       FROM app.action_items WHERE ticket_id = $1 ORDER BY created_at DESC`,
      [id.data],
    );
    res.json({ ...rows[0], actions });
  }));

  app.patch("/api/tickets/:id/triage", route(async (req, res) => {
    const id = z.coerce.number().int().positive().safeParse(req.params.id);
    const body = triageBody.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(400).json({ error: "Invalid triage update" });
      return;
    }
    const exists = await query(
      `SELECT 1 FROM "${config.syncedSchema}".ticket_facts WHERE ticket_id = $1`,
      [id.data],
    );
    if (exists.rowCount === 0) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const b = body.data;
    const { rows } = await query(
      `INSERT INTO app.ticket_triage (ticket_id, assignee, triage_status, priority_override, notes, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (ticket_id) DO UPDATE SET
         assignee = EXCLUDED.assignee, triage_status = EXCLUDED.triage_status,
         priority_override = EXCLUDED.priority_override, notes = EXCLUDED.notes,
         updated_by = EXCLUDED.updated_by
       RETURNING *`,
      [id.data, b.assignee || null, b.triage_status, b.priority_override, b.notes || null, userEmail(req)],
    );
    res.json(rows[0]);
  }));
}
