// Types and fetch helpers for the app's own API (server/routes/console.ts).
// BIGINT columns arrive as strings from Postgres, so ids/minutes are typed loosely.

export type Priority = "low" | "medium" | "high" | "urgent";
export type TriageStatus = "new" | "in_progress" | "waiting" | "done";
export type NumLike = number | string;

export const PRIORITIES: Priority[] = ["urgent", "high", "medium", "low"];
export const TRIAGE_STATUSES: TriageStatus[] = ["new", "in_progress", "waiting", "done"];
export const PLAN_TIERS = ["Enterprise", "Pro", "Basic"] as const;

export interface QueueTicket {
  ticket_id: NumLike;
  customer_id: NumLike;
  company_name: string;
  plan_tier: string;
  category: string;
  subject: string;
  priority: Priority;
  priority_override: Priority | null;
  effective_priority: Priority;
  status: "open" | "resolved";
  created_at: string;
  first_response_minutes: NumLike | null;
  sla_target_minutes: number | null;
  sla_breached: boolean | null;
  assignee: string | null;
  triage_status: TriageStatus;
  action_count: number;
}

export interface QueueResponse {
  total: number;
  tickets: QueueTicket[];
  assignees: string[];
}

export interface Triage {
  assignee: string | null;
  triage_status: TriageStatus;
  priority_override: Priority | null;
  notes: string | null;
  updated_by?: string;
  updated_at?: string;
}

export interface ActionItem {
  id: string;
  title: string;
  status: string;
  source: string;
  assignee: string | null;
  due_date: string | null;
  jira_key: string | null;
  jira_status: string | null;
  sync_state: string;
  created_at: string;
}

export interface TicketDetail extends Omit<QueueTicket, "priority_override" | "effective_priority" | "assignee" | "triage_status" | "action_count"> {
  description: string;
  region: string;
  industry: string;
  seats: NumLike;
  mrr: NumLike;
  resolved_at: string | null;
  errors_24h_before: NumLike;
  customer: {
    account_age_days: number;
    tickets_total: NumLike;
    tickets_30d: NumLike;
    urgent_tickets_30d: NumLike;
    open_tickets: NumLike;
    avg_first_response_minutes: number | null;
    events_7d: NumLike;
    errors_7d: NumLike;
  } | null;
  triage: Triage | null;
  actions: ActionItem[];
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  me: () => request<{ email: string }>("/api/me"),
  config: () => request<{ goldTicketFacts: string }>("/api/config"),
  tickets: (params: Record<string, string>) =>
    request<QueueResponse>(`/api/tickets?${new URLSearchParams(params)}`),
  ticket: (id: NumLike) => request<TicketDetail>(`/api/tickets/${id}`),
  saveTriage: (id: NumLike, triage: Triage) =>
    request<Triage>(`/api/tickets/${id}/triage`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(triage),
    }),
};
