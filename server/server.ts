import { analytics, createApp, lakebase, server } from "@databricks/appkit";
import express from "express";
import { migrate } from "./db/migrate.ts";
import { registerActionRoutes } from "./routes/actions.ts";
import { registerConsoleRoutes } from "./routes/console.ts";

await createApp({
  // analytics: KPI queries on the SQL warehouse (config/queries/*.sql).
  // lakebase: operational reads/writes (queue, side panel, triage, actions).
  plugins: [server(), analytics({}), lakebase({ pool: { max: 20 } })],
  // Runs before the server starts listening, so requests never see an unmigrated schema.
  async onPluginsReady(appkit) {
    await migrate(appkit.lakebase.pool);
    const query = appkit.lakebase.query;
    appkit.server.extend((app) => {
      app.use("/api", express.json());
      registerConsoleRoutes(app, query);
      registerActionRoutes(app, query);
    });
  },
});
