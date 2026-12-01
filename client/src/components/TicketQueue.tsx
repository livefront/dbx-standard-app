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
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@databricks/appkit-ui/react";
import { api, PLAN_TIERS, PRIORITIES, TRIAGE_STATUSES, type NumLike, type QueueResponse } from "../lib/api";
import { dateTime, label, minutes, priorityVariant } from "../lib/format";

const PAGE_SIZE = 25;
const ALL = "all"; // SelectItem can't use "" as a value

export interface Filters {
  priority: string;
  plan_tier: string;
  triage_status: string;
  assignee: string;
  breaching: boolean;
}

export const EMPTY_FILTERS: Filters = {
  priority: ALL,
  plan_tier: ALL,
  triage_status: ALL,
  assignee: ALL,
  breaching: false,
};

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
          <SelectItem value={ALL}>All</SelectItem>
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

export function TicketQueue(props: {
  refreshKey: number;
  selectedId: NumLike | null;
  onSelect: (id: NumLike) => void;
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<QueueResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const setFilter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
  };

  useEffect(() => {
    const params: Record<string, string> = {
      status: "open",
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    };
    for (const key of ["priority", "plan_tier", "triage_status", "assignee"] as const) {
      if (filters[key] !== ALL) params[key] = filters[key];
    }
    if (filters.breaching) params.breaching = "true";
    setLoading(true);
    api
      .tickets(params)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [filters, page, props.refreshKey]);

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section aria-label="Open ticket queue" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          id="f-priority"
          label="Priority"
          value={filters.priority}
          options={PRIORITIES.map((p) => ({ value: p, label: label(p) }))}
          onChange={(v) => setFilter({ priority: v })}
        />
        <FilterSelect
          id="f-tier"
          label="Plan tier"
          value={filters.plan_tier}
          options={PLAN_TIERS.map((t) => ({ value: t, label: t }))}
          onChange={(v) => setFilter({ plan_tier: v })}
        />
        <FilterSelect
          id="f-triage"
          label="Triage status"
          value={filters.triage_status}
          options={TRIAGE_STATUSES.map((s) => ({ value: s, label: label(s) }))}
          onChange={(v) => setFilter({ triage_status: v })}
        />
        <FilterSelect
          id="f-assignee"
          label="Assignee"
          value={filters.assignee}
          options={[
            { value: "unassigned", label: "Unassigned" },
            ...(data?.assignees ?? []).map((a) => ({ value: a, label: a })),
          ]}
          onChange={(v) => setFilter({ assignee: v })}
        />
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="f-breaching"
            checked={filters.breaching}
            onCheckedChange={(c) => setFilter({ breaching: c })}
          />
          <Label htmlFor="f-breaching">Breaching SLA only</Label>
        </div>
        {JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS) && (
          <Button variant="ghost" size="sm" className="mb-1" onClick={() => setFilter(EMPTY_FILTERS)}>
            Clear filters
          </Button>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>Couldn't load tickets: {error}</AlertDescription>
        </Alert>
      )}

      {!error && loading && !data && (
        <div className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      )}

      {!error && data && data.tickets.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No open tickets match these filters</EmptyTitle>
            <EmptyDescription>Clear a filter to see more of the queue.</EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" onClick={() => setFilter(EMPTY_FILTERS)}>
            Clear filters
          </Button>
        </Empty>
      )}

      {!error && data && data.tickets.length > 0 && (
        <div className={`rounded-md border ${loading ? "opacity-60" : ""}`}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Priority</TableHead>
                <TableHead>Ticket</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Opened</TableHead>
                <TableHead className="text-right">First response / SLA</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead>Triage</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.tickets.map((t) => (
                <TableRow
                  key={String(t.ticket_id)}
                  data-state={String(t.ticket_id) === String(props.selectedId) ? "selected" : undefined}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => props.onSelect(t.ticket_id)}
                  onKeyDown={(e) => e.key === "Enter" && props.onSelect(t.ticket_id)}
                >
                  <TableCell>
                    <Badge
                      variant={priorityVariant(t.effective_priority)}
                      title={t.priority_override ? `Priority overridden by the team (originally ${t.priority})` : undefined}
                    >
                      {label(t.effective_priority)}
                      {t.priority_override && " *"}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-72">
                    <div className="truncate font-medium">{t.subject}</div>
                    <div className="text-xs text-muted-foreground">
                      #{String(t.ticket_id)} · {label(t.category)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div>{t.company_name}</div>
                    <div className="text-xs text-muted-foreground">{t.plan_tier}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{dateTime(t.created_at)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    <span className={t.sla_breached ? "font-medium text-destructive" : ""}>
                      {minutes(t.first_response_minutes)}
                    </span>
                    <span className="text-muted-foreground"> / {minutes(t.sla_target_minutes)}</span>
                  </TableCell>
                  <TableCell className={t.assignee ? "" : "text-muted-foreground"}>
                    {t.assignee ?? "Unassigned"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{label(t.triage_status)}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{t.action_count || ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {data && total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} open ticket{total === 1 ? "" : "s"}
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
    </section>
  );
}
