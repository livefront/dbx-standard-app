import { useState } from "react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TooltipProvider,
} from "@databricks/appkit-ui/react";
import { KpiStrip } from "./components/KpiStrip";
import { TicketPanel } from "./components/TicketPanel";
import { TicketQueue } from "./components/TicketQueue";
import type { NumLike } from "./lib/api";

export default function App() {
  const [selected, setSelected] = useState<NumLike | null>(null);
  // Bumped after a triage save so the queue refetches (KPIs come from gold, unaffected by triage).
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-7xl space-y-6 p-6">
        <header>
          <h1 className="text-2xl font-semibold">Support Console</h1>
        </header>

        <Tabs defaultValue="queue">
          <TabsList>
            <TabsTrigger value="queue">Queue</TabsTrigger>
            <TabsTrigger value="genie">Genie</TabsTrigger>
          </TabsList>

          <TabsContent value="queue" className="space-y-6 pt-2">
            <KpiStrip />
            <TicketQueue refreshKey={refreshKey} selectedId={selected} onSelect={setSelected} />
          </TabsContent>

          <TabsContent value="genie" className="pt-2">
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Genie is coming soon</EmptyTitle>
                <EmptyDescription>
                  Ask questions about tickets, SLAs and customer health here. This tab is built in a later step.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </TabsContent>
        </Tabs>
      </div>

      <TicketPanel
        ticketId={selected}
        onClose={() => setSelected(null)}
        onChanged={() => setRefreshKey((k) => k + 1)}
      />
    </TooltipProvider>
  );
}
