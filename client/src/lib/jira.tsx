import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type JiraInfo } from "./api";

const JiraContext = createContext<JiraInfo | null>(null);

/** Loads the Jira site/project once so any component can build issue links. */
export function JiraProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<JiraInfo | null>(null);
  useEffect(() => {
    api.jira().then(setInfo, () => setInfo(null));
  }, []);
  return <JiraContext.Provider value={info}>{children}</JiraContext.Provider>;
}

export function useJira() {
  const info = useContext(JiraContext);
  return {
    info,
    issueUrl: (key: string) => (info ? `${info.siteUrl}/browse/${key}` : undefined),
  };
}
