import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
} from "@databricks/appkit-ui/react";
import { ACTION_STATUSES, api, type ActionItem, type ActionStatus, type NumLike } from "../../lib/api";
import { label } from "../../lib/format";
import { useJira } from "../../lib/jira";
import { JiraStatus } from "./JiraStatus";

/** What the sheet is doing: creating (optionally for a ticket) or editing an action. */
export type ActionSheetMode = { kind: "create"; ticketId?: NumLike } | { kind: "edit"; action: ActionItem } | null;

interface Form {
  title: string;
  description: string;
  ticketId: string;
  assignee: string;
  dueDate: string;
  status: ActionStatus;
}

function initialForm(mode: NonNullable<ActionSheetMode>): Form {
  if (mode.kind === "edit") {
    const a = mode.action;
    return {
      title: a.title,
      description: a.description ?? "",
      ticketId: a.ticket_id ? String(a.ticket_id) : "",
      assignee: a.assignee ?? "",
      dueDate: a.due_date ?? "",
      status: a.status,
    };
  }
  return {
    title: "",
    description: "",
    ticketId: mode.ticketId ? String(mode.ticketId) : "",
    assignee: "",
    dueDate: "",
    status: "open",
  };
}

export function ActionSheet(props: { mode: ActionSheetMode; onClose: () => void; onSaved: (a: ActionItem) => void }) {
  const { info } = useJira();
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<ActionItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(props.mode ? initialForm(props.mode) : null);
    setSaved(props.mode?.kind === "edit" ? props.mode.action : null);
    setError(null);
  }, [props.mode]);

  if (!props.mode || !form) return null;
  // Once saved (or when editing), further saves update that action instead of creating another.
  const editing = saved !== null;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const common = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        assignee: form.assignee.trim() || null,
        due_date: form.dueDate || null,
      };
      const result = saved
        ? await api.updateAction(saved.id, { ...common, status: form.status })
        : await api.createAction({ ...common, ticket_id: form.ticketId ? Number(form.ticketId) : null });
      setSaved(result);
      props.onSaved(result);
      // Close on success; stay open on a Jira failure so the error and Retry are visible.
      if (result.sync_state === "synced") props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{editing ? "Edit action" : "New action"}</SheetTitle>
          <SheetDescription>
            {info
              ? `Saving ${editing ? "updates" : "creates"} a ${info.issueType} in Jira project ${info.projectKey}.`
              : "Saving syncs this action to Jira."}
          </SheetDescription>
        </SheetHeader>
        <form
          className="space-y-4 px-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="a-title">Title</Label>
            <Input id="a-title" required maxLength={255} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="a-description">Description</Label>
            <Textarea
              id="a-description"
              rows={5}
              value={form.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="a-ticket">Ticket #</Label>
              <Input
                id="a-ticket"
                inputMode="numeric"
                placeholder="Optional"
                disabled={editing}
                value={form.ticketId}
                onChange={(e) => set({ ticketId: e.target.value.replace(/\D/g, "") })}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="a-due">Due date</Label>
              <Input id="a-due" type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="a-assignee">Assignee</Label>
              <Input
                id="a-assignee"
                placeholder="name@company.com"
                value={form.assignee}
                onChange={(e) => set({ assignee: e.target.value })}
              />
            </div>
            {editing && (
              <div className="flex flex-col gap-1">
                <Label htmlFor="a-status">Status</Label>
                <Select value={form.status} onValueChange={(v) => set({ status: v as ActionStatus })}>
                  <SelectTrigger id="a-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTION_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {label(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            The assignee is tracked in this app only; it isn't set on the Jira issue.
          </p>

          {saved && (
            <div className="space-y-1">
              <p className="text-sm font-medium">Jira</p>
              <JiraStatus
                action={saved}
                onChange={(a) => {
                  setSaved(a);
                  props.onSaved(a);
                }}
              />
            </div>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <SheetFooter className="flex-row justify-end gap-2 px-0">
            <Button type="button" variant="outline" onClick={props.onClose}>
              {saved?.sync_state === "error" ? "Close" : "Cancel"}
            </Button>
            <Button type="submit" disabled={saving || !form.title.trim()}>
              {saving ? "Saving…" : editing ? "Save" : "Create action"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
