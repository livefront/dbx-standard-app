import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@databricks/appkit-ui/react";
import { Plus } from "lucide-react";
import { ACTION_SOURCES, ACTION_STATUSES, SYNC_STATES, api, type ActionItem, type ActionsResponse } from "../../lib/api";
import { label } from "../../lib/format";
import { ActionSheet, type ActionSheetMode } from "./ActionSheet";
import { JiraStatus } from "./JiraStatus";

const PAGE_SIZE = 25;
const ALL = "all";

interface Filters {
  status: string;
  source: string;
  sync_state: string;
}
const DEFAULT_FILTERS: Filters = { status: "active", source: ALL, sync_state: ALL };

function statusVariant(s: ActionItem["status"]): "default" | "secondary" | "outline" {
  return s === "in_progress" ? "default" : s === "open" ? "secondary" : "outline";
}

function FilterSelect(props: {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={props.id} className="text-xs text-muted-foreground">
        {props.label}
      </Label>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger id={props.id} className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function ActionsPage() {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<ActionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState<ActionSheetMode>(null);
  const [version, setVersion] = useState(0);

  const setFilter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
  };

  useEffect(() => {
    const params: Record<string, string> = { limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) };
    if (filters.status !== ALL) params.status = filters.status;
    if (filters.source !== ALL) params.source = filters.source;
    if (filters.sync_state !== ALL) params.sync_state = filters.sync_state;
    setLoading(true);
    api
      .actions(params)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [filters, page, version]);

  // Update one row in place (e.g. after a Jira retry) without refetching the page.
  const replace = (a: ActionItem) =>
    setData((d) => (d ? { ...d, actions: d.actions.map((x) => (x.id === a.id ? a : x)) } : d));

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section aria-label="Action items" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          id="af-status"
          label="Status"
          value={filters.status}
          options={[
            { value: "active", label: "Open or in progress" },
            { value: ALL, label: "All" },
            ...ACTION_STATUSES.map((s) => ({ value: s, label: label(s) })),
          ]}
          onChange={(v) => setFilter({ status: v })}
        />
        <FilterSelect
          id="af-source"
          label="Source"
          value={filters.source}
          options={[{ value: ALL, label: "All" }, ...ACTION_SOURCES.map((s) => ({ value: s, label: label(s) }))]}
          onChange={(v) => setFilter({ source: v })}
        />
        <FilterSelect
          id="af-sync"
          label="Jira sync"
          value={filters.sync_state}
          options={[{ value: ALL, label: "All" }, ...SYNC_STATES.map((s) => ({ value: s, label: label(s) }))]}
          onChange={(v) => setFilter({ sync_state: v })}
        />
        <Button className="mb-0.5 ml-auto" onClick={() => setSheet({ kind: "create" })}>
          <Plus className="size-4" /> New action
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>Couldn't load action items: {error}</AlertDescription>
        </Alert>
      )}

      {!error && loading && !data && (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      )}

      {!error && data && data.actions.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No action items match these filters</EmptyTitle>
            <EmptyDescription>Create one here, or from a ticket in the Console.</EmptyDescription>
          </EmptyHeader>
          <Button onClick={() => setSheet({ kind: "create" })}>
            <Plus className="size-4" /> New action
          </Button>
        </Empty>
      )}

      {!error && data && data.actions.length > 0 && (
        <div className={`rounded-md border ${loading ? "opacity-60" : ""}`}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Action</TableHead>
                <TableHead>Ticket</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Jira</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.actions.map((a) => (
                <TableRow
                  key={a.id}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => setSheet({ kind: "edit", action: a })}
                  onKeyDown={(e) => e.key === "Enter" && setSheet({ kind: "edit", action: a })}
                >
                  <TableCell className="max-w-80">
                    <div className="truncate font-medium">{a.title}</div>
                    <div className="text-xs text-muted-foreground">{label(a.source)}</div>
                  </TableCell>
                  <TableCell className="max-w-64">
                    {a.ticket_id ? (
                      <>
                        <div className="truncate">{a.company_name ?? "—"}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          #{String(a.ticket_id)} · {a.ticket_subject}
                        </div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(a.status)}>{label(a.status)}</Badge>
                  </TableCell>
                  <TableCell className={a.assignee ? "" : "text-muted-foreground"}>{a.assignee ?? "Unassigned"}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{a.due_date ?? "—"}</TableCell>
                  <TableCell>
                    <JiraStatus action={a} onChange={replace} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {data && total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} action{total === 1 ? "" : "s"}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>
                Page {page + 1} of {pages}
              </span>
              <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <ActionSheet mode={sheet} onClose={() => setSheet(null)} onSaved={() => setVersion((v) => v + 1)} />
    </section>
  );
}
