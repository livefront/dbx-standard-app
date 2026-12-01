import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription, Card, CardContent, Skeleton, useAnalyticsQuery } from "@databricks/appkit-ui/react";
import type { QueryRegistry } from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { api } from "../lib/api";
import { minutes, num } from "../lib/format";

// KPIs are aggregations over the full ticket history, so they run on the SQL
// warehouse (config/queries/support_kpis.sql), not Lakebase.

// Row type generated from config/queries/support_kpis.sql (npm run typegen).
type KpiRow = QueryRegistry["support_kpis"]["result"][number];

interface Tile {
  label: string;
  value: string;
  detail: string;
  /** Change vs the prior 30 days; lower is better for every KPI here. */
  delta?: { text: string; better: boolean };
  alert?: boolean;
}

function delta(current: number | null, prior: number | null, fmt: (d: number) => string) {
  if (current === null || prior === null) return undefined;
  const d = current - prior;
  return { text: `${fmt(d)} vs prior 30d`, better: d <= 0 };
}

function tiles(k: KpiRow): Tile[] {
  const breachRate = num(k.breach_rate_pct);
  const frt = num(k.median_frt_min);
  const openBreaching = num(k.open_breaching) ?? 0;
  return [
    { label: "Open tickets", value: String(num(k.open_tickets) ?? "—"), detail: `${num(k.open_urgent) ?? 0} urgent` },
    {
      label: "Open tickets breaching SLA",
      value: String(openBreaching),
      detail: "First response over target",
      alert: openBreaching > 0,
    },
    {
      label: "SLA breach rate",
      value: breachRate === null ? "—" : `${breachRate}%`,
      detail: "Last 30 days",
      delta: delta(breachRate, num(k.breach_rate_prior_pct), (d) => `${d > 0 ? "+" : ""}${d.toFixed(1)} pts`),
    },
    {
      label: "Median first response",
      value: minutes(frt),
      detail: "Last 30 days",
      delta: delta(frt, num(k.median_frt_prior_min), (d) => `${d > 0 ? "+" : "−"}${minutes(Math.abs(d))}`),
    },
  ];
}

function KpiCards({ table }: { table: string }) {
  // New object each render would re-run the query, so memoize the parameters.
  const params = useMemo(() => ({ ticket_facts_table: sql.string(table) }), [table]);
  const { data, loading, error, warehouseStatus } = useAnalyticsQuery("support_kpis", params);
  const row = data?.[0];

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Couldn't load KPIs: {error}</AlertDescription>
      </Alert>
    );
  }

  return (
    <section aria-label="Key metrics" className="space-y-2">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {row && !loading
          ? tiles(row).map((t) => (
              <Card key={t.label} className="py-4">
                <CardContent className="space-y-1 px-4">
                  <p className="text-sm text-muted-foreground">{t.label}</p>
                  <p className={`text-3xl font-semibold tabular-nums ${t.alert ? "text-destructive" : ""}`}>
                    {t.value}
                  </p>
                  <p className="text-xs text-muted-foreground">{t.detail}</p>
                  {t.delta && (
                    <p className={`flex items-center gap-1 text-xs ${t.delta.better ? "text-success" : "text-destructive"}`}>
                      {t.delta.better ? <ArrowDownRight className="size-3" /> : <ArrowUpRight className="size-3" />}
                      {t.delta.text}
                    </p>
                  )}
                </CardContent>
              </Card>
            ))
          : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[118px] rounded-xl" />)}
      </div>
      {loading && warehouseStatus && warehouseStatus.state !== "RUNNING" && (
        <p className="text-xs text-muted-foreground">
          Starting the SQL warehouse ({Math.round(warehouseStatus.elapsedMs / 1000)}s)…
        </p>
      )}
    </section>
  );
}

export function KpiStrip() {
  const [table, setTable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.config().then((c) => setTable(c.goldTicketFacts), (e: Error) => setError(e.message));
  }, []);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Couldn't load app config: {error}</AlertDescription>
      </Alert>
    );
  }
  if (!table) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[118px] rounded-xl" />
        ))}
      </div>
    );
  }
  return <KpiCards table={table} />;
}
