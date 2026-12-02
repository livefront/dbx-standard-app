import type { Application } from "express";
import { z } from "zod";
import type { LakebasePool } from "@databricks/appkit";
import { config } from "../config.ts";
import { route, userEmail } from "./util.ts";
import { jira, jiraConfig, type ActionStatus } from "../jira.ts";

type Query = LakebasePool["query"];

const STATUSES = ["open", "in_progress", "done", "cancelled"] as const;
const SOURCES = ["manual", "genie", "agent"] as const;
const SYNC_STATES = ["not_synced", "pending", "synced", "error"] as const;

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();

const createBody = z.object({
  ticket_id: z.coerce.number().int().positive().nullable().default(null),
  title: z.string().trim().min(1).max(255),
  description: z.string().max(10000).nullable().default(null),
  assignee: z.string().trim().max(200).nullable().default(null),
  due_date: dateString.default(null),
  source: z.enum(SOURCES).default("manual"),
  source_ref: z.string().max(200).nullable().default(null),
});

const updateBody = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().max(10000).nullable(),
  status: z.enum(STATUSES),
  assignee: z.string().trim().max(200).nullable(),
  due_date: dateString,
});

const listParams = z.object({
  status: z.enum([...STATUSES, "active"]).optional(),
  source: z.enum(SOURCES).optional(),
  sync_state: z.enum(SYNC_STATES).optional(),
  ticket_id: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Action row plus the ticket context shown in the list.
const SELECT_ACTIONS = `
  SELECT a.id, a.ticket_id, a.customer_id, a.title, a.description, a.source, a.source_ref,
         a.status, a.assignee, a.due_date::text AS due_date,
         a.jira_key, a.jira_status, a.jira_updated_at, a.sync_state, a.sync_error, a.last_synced_at,
         a.created_by, a.created_at, a.updated_at,
         t.subject AS ticket_subject, t.company_name, t.plan_tier
  FROM app.action_items a
  LEFT JOIN "${config.syncedSchema}".ticket_facts t ON t.ticket_id = a.ticket_id`;

// One push at a time per action, so a double click can't create two Jira issues.
// (Fine for a single app instance; several instances would need a DB-level claim.)
const inFlight = new Set<string>();

export function registerActionRoutes(app: Application, query: Query): void {
  const getAction = async (id: string) => (await query(`${SELECT_ACTIONS} WHERE a.id = $1`, [id])).rows[0];

  /** Create or update the Jira issue for an action, then record the result on the row. */
  async function pushToJira(id: string) {
    if (inFlight.has(id)) return getAction(id);
    inFlight.add(id);
    try {
      const a = await getAction(id);
      if (!a) return undefined;
      const ticketLine = a.ticket_id
        ? `Support ticket #${a.ticket_id}${a.company_name ? ` (${a.company_name}, ${a.plan_tier})` : ""}: ${a.ticket_subject ?? ""}`
        : null;
      const description = [a.description, ticketLine && `----\n${ticketLine}`, "Created from the Support Console."]
        .filter(Boolean)
        .join("\n\n");
      const fields = { summary: a.title, description, dueDate: a.due_date };
      try {
        let key: string = a.jira_key;
        if (!key) {
          key = await jira.createIssue(fields, ["support-console", ...(a.ticket_id ? [`ticket-${a.ticket_id}`] : [])]);
          // Save the key straight away, so a later failure can't lead to a duplicate issue.
          await query("UPDATE app.action_items SET jira_key = $2 WHERE id = $1", [id, key]);
        } else {
          await jira.updateIssue(key, fields);
        }
        await jira.moveToStatus(key, a.status as ActionStatus);
        const state = await jira.getState(key);
        await query(
          `UPDATE app.action_items
           SET jira_key = $2, jira_status = $3, jira_updated_at = $4, sync_state = 'synced',
               sync_error = NULL, last_synced_at = now()
           WHERE id = $1`,
          [id, key, state.status, state.updated],
        );
      } catch (err) {
        console.error(`[jira] push ${id} failed:`, err);
        await query("UPDATE app.action_items SET sync_state = 'error', sync_error = $2 WHERE id = $1", [
          id,
          (err as Error).message.slice(0, 1000),
        ]);
      }
      return getAction(id);
    } finally {
      inFlight.delete(id);
    }
  }

  app.get(
    "/api/actions",
    route(async (req, res) => {
      const parsed = listParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid filters" });
        return;
      }
      const p = parsed.data;
      const where: string[] = [];
      const values: unknown[] = [];
      const add = (clause: string, value: unknown) => {
        values.push(value);
        where.push(clause.replace("?", `$${values.length}`));
      };
      if (p.status === "active") where.push("a.status IN ('open', 'in_progress')");
      else if (p.status) add("a.status = ?", p.status);
      if (p.source) add("a.source = ?", p.source);
      if (p.sync_state) add("a.sync_state = ?", p.sync_state);
      if (p.ticket_id) add("a.ticket_id = ?", p.ticket_id);
      values.push(p.limit, p.offset);
      const { rows } = await query(
        `SELECT *, count(*) OVER ()::int AS total FROM (${SELECT_ACTIONS}
           ${where.length ? `WHERE ${where.join(" AND ")}` : ""}) x
         ORDER BY CASE status WHEN 'in_progress' THEN 1 WHEN 'open' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
                  due_date NULLS LAST, created_at DESC
         LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );
      res.json({ total: rows[0]?.total ?? 0, actions: rows.map(({ total: _t, ...r }) => r) });
    }),
  );

  app.post(
    "/api/actions",
    route(async (req, res) => {
      const parsed = createBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid action", issues: parsed.error.issues });
        return;
      }
      const b = parsed.data;
      let customerId: unknown = null;
      if (b.ticket_id) {
        const t = await query(`SELECT customer_id FROM "${config.syncedSchema}".ticket_facts WHERE ticket_id = $1`, [
          b.ticket_id,
        ]);
        if (t.rowCount === 0) {
          res.status(400).json({ error: `Ticket ${b.ticket_id} not found` });
          return;
        }
        customerId = t.rows[0].customer_id;
      }
      const { rows } = await query(
        `INSERT INTO app.action_items
           (ticket_id, customer_id, title, description, source, source_ref, assignee, due_date, sync_state, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
         RETURNING id`,
        [b.ticket_id, customerId, b.title, b.description || null, b.source, b.source_ref, b.assignee || null, b.due_date, userEmail(req)],
      );
      res.status(201).json(await pushToJira(rows[0].id));
    }),
  );

  app.patch(
    "/api/actions/:id",
    route(async (req, res) => {
      const id = z.string().uuid().safeParse(req.params.id);
      const body = updateBody.safeParse(req.body);
      if (!id.success || !body.success) {
        res.status(400).json({ error: "Invalid action update" });
        return;
      }
      const b = body.data;
      const { rowCount } = await query(
        `UPDATE app.action_items
         SET title = $2, description = $3, status = $4, assignee = $5, due_date = $6, sync_state = 'pending'
         WHERE id = $1`,
        [id.data, b.title, b.description || null, b.status, b.assignee || null, b.due_date],
      );
      if (rowCount === 0) {
        res.status(404).json({ error: "Action not found" });
        return;
      }
      res.json(await pushToJira(id.data));
    }),
  );

  // Retry a failed push, or send an action that was never synced (e.g. seed data).
  app.post(
    "/api/actions/:id/sync",
    route(async (req, res) => {
      const id = z.string().uuid().safeParse(req.params.id);
      if (!id.success) {
        res.status(400).json({ error: "Invalid action id" });
        return;
      }
      const action = await pushToJira(id.data);
      if (!action) {
        res.status(404).json({ error: "Action not found" });
        return;
      }
      res.json(action);
    }),
  );

  app.get("/api/jira", (_req, res) => {
    res.json({ siteUrl: jiraConfig.siteUrl, projectKey: jiraConfig.projectKey, issueType: jiraConfig.issueType });
  });
}
