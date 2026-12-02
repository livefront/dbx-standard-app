import { useEffect, useState } from "react";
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
import { ActionsPage } from "./components/actions/ActionsPage";
import { KpiStrip } from "./components/KpiStrip";
import { TicketPanel } from "./components/TicketPanel";
import { TicketQueue } from "./components/TicketQueue";
import type { NumLike } from "./lib/api";
import { JiraProvider } from "./lib/jira";

type Page = "console" | "actions";

/** The two pages, addressable as #/ and #/actions so they can be linked and survive a refresh. */
function usePage(): [Page, (p: Page) => void] {
  const read = (): Page => (window.location.hash === "#/actions" ? "actions" : "console");
  const [page, setPage] = useState<Page>(read);
  useEffect(() => {
    const onHash = () => setPage(read());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return [page, (p) => (window.location.hash = p === "actions" ? "#/actions" : "#/")];
}

function Nav({ page, go }: { page: Page; go: (p: Page) => void }) {
  const item = (p: Page, text: string) => (
    <a
      href={p === "actions" ? "#/actions" : "#/"}
      aria-current={page === p ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        go(p);
      }}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${
        page === p ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {text}
    </a>
  );
  return (
    <nav className="flex gap-1">
      {item("console", "Console")}
      {item("actions", "Actions")}
    </nav>
  );
}

export default function App() {
  const [page, go] = usePage();
  const [selected, setSelected] = useState<NumLike | null>(null);
  // Bumped after a triage or action change so the queue refetches (KPIs come from gold, unaffected).
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <TooltipProvider>
      <JiraProvider>
        <div className="mx-auto max-w-7xl space-y-6 p-6">
          <header className="flex items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold">{page === "actions" ? "Action Items" : "Support Console"}</h1>
            <Nav page={page} go={go} />
          </header>

          {page === "console" ? (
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
          ) : (
            <ActionsPage />
          )}
        </div>

        <TicketPanel
          ticketId={page === "console" ? selected : null}
          onClose={() => setSelected(null)}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      </JiraProvider>
    </TooltipProvider>
  );
}
