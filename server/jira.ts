// Jira REST v2 calls through the Unity Catalog HTTP connection (JIRA_CONNECTION).
// Requests go to Databricks' external-function API, which attaches the connection's
// OAuth credentials, so the app never holds a Jira token. The connection uses
// OAuth U2M Shared, so issues are created and changed as the person who signed in
// when the connection was set up.
import { createWorkspaceClient } from "@databricks/appkit";

const IDENTIFIER = /^[A-Za-z0-9_]+$/;

function env(name: string, pattern: RegExp = /.+/): string {
  const value = process.env[name];
  if (!value || !pattern.test(value)) throw new Error(`Invalid or missing ${name}: ${value}`);
  return value;
}

export const jiraConfig = {
  connection: env("JIRA_CONNECTION", IDENTIFIER),
  projectKey: env("JIRA_PROJECT_KEY", IDENTIFIER),
  issueType: env("JIRA_ISSUE_TYPE"),
  siteUrl: env("JIRA_SITE_URL", /^https:\/\//).replace(/\/$/, ""),
};

export type ActionStatus = "open" | "in_progress" | "done" | "cancelled";
type StatusCategory = "new" | "indeterminate" | "done";

/** App status -> Jira status category. Jira has no "cancelled", so it maps to Done. */
const CATEGORY_FOR: Record<ActionStatus, StatusCategory> = {
  open: "new",
  in_progress: "indeterminate",
  done: "done",
  cancelled: "done",
};

export class JiraError extends Error {}

let client: ReturnType<typeof createWorkspaceClient> | null = null;

// Query parameters must go in `params`: a "?" inside `path` gets URL-encoded and breaks the route.
async function call<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
  params?: Record<string, string>,
): Promise<T | null> {
  client ??= createWorkspaceClient({});
  try {
    const res = await client.modelServing.httpRequest({
      connectionName: jiraConfig.connection,
      method,
      path,
      json: body === undefined ? undefined : JSON.stringify(body),
      params: params ? JSON.stringify(params) : undefined,
    });
    const text = res.contents ? await new Response(res.contents).text() : "";
    return text ? (JSON.parse(text) as T) : null;
  } catch (err) {
    const detail = (err as Error).message?.trim();
    throw new JiraError(`Jira ${method} ${path} failed${detail ? `: ${detail}` : ""}`);
  }
}

export interface IssueFields {
  summary: string;
  description: string | null;
  dueDate: string | null; // YYYY-MM-DD
}

export interface JiraIssueState {
  key: string;
  status: string;
  updated: string;
}

function fieldsFor(f: IssueFields) {
  return {
    summary: f.summary,
    description: f.description ?? "",
    duedate: f.dueDate,
  };
}

export const jira = {
  async createIssue(f: IssueFields, labels: string[]): Promise<string> {
    const res = await call<{ key: string }>("POST", "/issue", {
      fields: {
        project: { key: jiraConfig.projectKey },
        issuetype: { name: jiraConfig.issueType },
        labels,
        ...fieldsFor(f),
      },
    });
    if (!res?.key) throw new JiraError("Jira did not return an issue key");
    return res.key;
  },

  async updateIssue(key: string, f: IssueFields): Promise<void> {
    await call("PUT", `/issue/${encodeURIComponent(key)}`, { fields: fieldsFor(f) });
  },

  /** Move the issue to the first workflow status in the target category, if it isn't there already. */
  async moveToStatus(key: string, status: ActionStatus): Promise<void> {
    const target = CATEGORY_FOR[status];
    const issue = await call<{ fields: { status: { statusCategory: { key: string } } } }>(
      "GET",
      `/issue/${encodeURIComponent(key)}`,
      undefined,
      { fields: "status" },
    );
    if (issue?.fields.status.statusCategory.key === target) return;
    const res = await call<{ transitions: { id: string; to: { statusCategory: { key: string } } }[] }>(
      "GET",
      `/issue/${encodeURIComponent(key)}/transitions`,
    );
    const transition = res?.transitions.find((t) => t.to.statusCategory.key === target);
    if (!transition) throw new JiraError(`No Jira transition from ${key}'s current status to "${target}"`);
    await call("POST", `/issue/${encodeURIComponent(key)}/transitions`, { transition: { id: transition.id } });
  },

  async getState(key: string): Promise<JiraIssueState> {
    const issue = await call<{ key: string; fields: { status: { name: string }; updated: string } }>(
      "GET",
      `/issue/${encodeURIComponent(key)}`,
      undefined,
      { fields: "status,updated" },
    );
    if (!issue) throw new JiraError(`Jira returned nothing for ${key}`);
    return { key: issue.key, status: issue.fields.status.name, updated: issue.fields.updated };
  },
};
