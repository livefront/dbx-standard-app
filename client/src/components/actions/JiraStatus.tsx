import { useState } from "react";
import { Badge, Button, Tooltip, TooltipContent, TooltipTrigger } from "@databricks/appkit-ui/react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { api, type ActionItem } from "../../lib/api";
import { useJira } from "../../lib/jira";

/**
 * Jira side of an action: the linked issue and its status, or why it isn't in Jira yet,
 * with a button to send / retry.
 */
export function JiraStatus({ action, onChange }: { action: ActionItem; onChange: (a: ActionItem) => void }) {
  const { issueUrl } = useJira();
  const [busy, setBusy] = useState(false);

  const sync = async (e: React.MouseEvent) => {
    e.stopPropagation(); // don't open the row's editor
    setBusy(true);
    try {
      onChange(await api.syncAction(action.id));
    } finally {
      setBusy(false);
    }
  };

  const retry = (label: string) => (
    <Button variant="outline" size="sm" disabled={busy} onClick={sync}>
      <RefreshCw className={`size-3 ${busy ? "animate-spin" : ""}`} /> {busy ? "Sending…" : label}
    </Button>
  );

  return (
    <div className="flex flex-col items-start gap-1" onClick={(e) => e.stopPropagation()}>
      {action.jira_key && (
        <a
          href={issueUrl(action.jira_key)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
        >
          {action.jira_key} <ExternalLink className="size-3" />
        </a>
      )}
      {action.sync_state === "synced" && action.jira_status && (
        <span className="text-xs text-muted-foreground">{action.jira_status}</span>
      )}
      {action.sync_state === "pending" && <span className="text-xs text-muted-foreground">Syncing…</span>}
      {action.sync_state === "not_synced" && retry("Send to Jira")}
      {action.sync_state === "error" && (
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="destructive">Sync failed</Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm">{action.sync_error ?? "Unknown error"}</TooltipContent>
          </Tooltip>
          {retry("Retry")}
        </div>
      )}
    </div>
  );
}
