import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@databricks/appkit-ui/react";
import { Plus, Sparkles } from "lucide-react";
import { ActionSheet, type ActionSheetMode } from "./actions/ActionSheet";
import { JiraStatus } from "./actions/JiraStatus";
import { api, PRIORITIES, TRIAGE_STATUSES, type NumLike, type TicketDetail, type Triage } from "../lib/api";
import { dateTime, label, minutes, money, num, priorityVariant } from "../lib/format";

const NO_OVERRIDE = "none";

function Fact({ name, value, alert }: { name: string; value: string; alert?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className={`tabular-nums ${alert ? "font-medium text-destructive" : ""}`}>{value}</dd>
    </div>
  );
}

function TriageForm({ ticket, onSaved }: { ticket: TicketDetail; onSaved: () => void }) {
  const initial: Triage = ticket.triage ?? {
    assignee: null,
    triage_status: "new",
    priority_override: null,
    notes: null,
  };
  const [form, setForm] = useState<Triage>(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await api.saveTriage(ticket.ticket_id, form);
      setMessage({ ok: true, text: "Saved" });
      onSaved();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 flex flex-col gap-1">
          <Label htmlFor="t-assignee">Assignee</Label>
          <Input
            id="t-assignee"
            placeholder="name@company.com"
            value={form.assignee ?? ""}
            onChange={(e) => setForm({ ...form, assignee: e.target.value || null })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="t-status">Triage status</Label>
          <Select
            value={form.triage_status}
            onValueChange={(v) => setForm({ ...form, triage_status: v as Triage["triage_status"] })}
          >
            <SelectTrigger id="t-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRIAGE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {label(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="t-priority">Priority override</Label>
          <Select
            value={form.priority_override ?? NO_OVERRIDE}
            onValueChange={(v) =>
              setForm({ ...form, priority_override: v === NO_OVERRIDE ? null : (v as Triage["priority_override"]) })
            }
          >
            <SelectTrigger id="t-priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_OVERRIDE}>None (keep {ticket.priority})</SelectItem>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {label(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 flex flex-col gap-1">
          <Label htmlFor="t-notes">Notes</Label>
          <Textarea
            id="t-notes"
            rows={3}
            value={form.notes ?? ""}
            onChange={(e) => setForm({ ...form, notes: e.target.value || null })}
          />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save triage"}
        </Button>
        {message && (
          <span className={`text-sm ${message.ok ? "text-success" : "text-destructive"}`}>{message.text}</span>
        )}
        {ticket.triage?.updated_by && !message && (
          <span className="text-xs text-muted-foreground">
            Last updated by {ticket.triage.updated_by}
            {ticket.triage.updated_at && `, ${dateTime(ticket.triage.updated_at)}`}
          </span>
        )}
      </div>
    </form>
  );
}

export function TicketPanel(props: { ticketId: NumLike | null; onClose: () => void; onChanged: () => void }) {
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [actionSheet, setActionSheet] = useState<ActionSheetMode>(null);
  const actionsChanged = () => {
    setVersion((v) => v + 1);
    props.onChanged();
  };

  useEffect(() => {
    if (props.ticketId === null) return;
    setError(null);
    api.ticket(props.ticketId).then(setTicket, (e: Error) => setError(e.message));
  }, [props.ticketId, version]);

  const current = ticket && String(ticket.ticket_id) === String(props.ticketId) ? ticket : null;
  const c = current?.customer;

  return (
    <Sheet open={props.ticketId !== null} onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {error && (
          <Alert variant="destructive" className="mt-12">
            <AlertDescription>Couldn't load ticket: {error}</AlertDescription>
          </Alert>
        )}
        {!error && !current && (
          <div className="space-y-3 p-4 pt-12">
            <SheetTitle className="sr-only">Loading ticket</SheetTitle>
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        )}
        {current && (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={priorityVariant(current.triage?.priority_override ?? current.priority)}>
                  {label(current.triage?.priority_override ?? current.priority)}
                </Badge>
                {current.triage?.priority_override && (
                  <span className="text-xs text-muted-foreground">originally {current.priority}</span>
                )}
                {current.sla_breached && <Badge variant="destructive">SLA breached</Badge>}
                <Badge variant="outline">{label(current.status)}</Badge>
              </div>
              <SheetTitle>{current.subject}</SheetTitle>
              <SheetDescription>
                #{String(current.ticket_id)} · {label(current.category)} · opened {dateTime(current.created_at)}
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-5 px-4 pb-6">
              <p className="whitespace-pre-wrap text-sm">{current.description}</p>

              <dl className="grid grid-cols-3 gap-3 text-sm">
                <Fact
                  name="First response"
                  value={`${minutes(current.first_response_minutes)} / ${minutes(current.sla_target_minutes)} target`}
                  alert={current.sla_breached ?? false}
                />
                <Fact name="Errors 24h before" value={String(num(current.errors_24h_before) ?? "—")} />
                <Fact name="Resolved" value={current.resolved_at ? dateTime(current.resolved_at) : "—"} />
              </dl>

              <Separator />

              <section className="space-y-2">
                <h3 className="font-medium">
                  {current.company_name}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {current.plan_tier} · {current.region} · {current.industry}
                  </span>
                </h3>
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <Fact name="MRR" value={money(current.mrr)} />
                  <Fact name="Seats" value={String(num(current.seats) ?? "—")} />
                  <Fact name="Open tickets" value={String(num(c?.open_tickets) ?? "—")} />
                  <Fact name="Tickets, 30d" value={String(num(c?.tickets_30d) ?? "—")} />
                  <Fact name="Urgent, 30d" value={String(num(c?.urgent_tickets_30d) ?? "—")} />
                  <Fact name="Errors, 7d" value={String(num(c?.errors_7d) ?? "—")} />
                </dl>
              </section>

              <Separator />

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">Triage</h3>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      {/* span keeps the tooltip working on a disabled button */}
                      <span tabIndex={0}>
                        <Button variant="outline" size="sm" disabled>
                          <Sparkles className="size-4" /> Suggest
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>The triage agent arrives in a later step.</TooltipContent>
                  </Tooltip>
                </div>
                <TriageForm
                  key={String(current.ticket_id)}
                  ticket={current}
                  onSaved={() => {
                    setVersion((v) => v + 1);
                    props.onChanged();
                  }}
                />
              </section>

              <Separator />

              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">Action items</h3>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActionSheet({ kind: "create", ticketId: current.ticket_id })}
                  >
                    <Plus className="size-4" /> Add action
                  </Button>
                </div>
                {current.actions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No action items for this ticket yet.</p>
                ) : (
                  <ul className="divide-y rounded-md border text-sm">
                    {current.actions.map((a) => (
                      <li
                        key={a.id}
                        className="flex cursor-pointer items-start justify-between gap-3 p-3 hover:bg-muted/50"
                        tabIndex={0}
                        onClick={() => setActionSheet({ kind: "edit", action: a })}
                        onKeyDown={(e) => e.key === "Enter" && setActionSheet({ kind: "edit", action: a })}
                      >
                        <div>
                          <div className="font-medium">{a.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {label(a.source)} · {a.assignee ?? "Unassigned"} · {label(a.status)}
                          </div>
                        </div>
                        <div className="shrink-0">
                          <JiraStatus action={a} onChange={actionsChanged} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
      <ActionSheet mode={actionSheet} onClose={() => setActionSheet(null)} onSaved={actionsChanged} />
    </Sheet>
  );
}
