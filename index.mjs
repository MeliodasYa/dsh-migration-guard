/**
 * dsh-migration-guard — Host Entry (Cordis plugin).
 * Zero-downtime SQL & Alembic lock auditor + Expand-Contract SQL rewriter.
 */
import { ownerAdmission, sendJson } from "./server/auth.mjs";
import { createMigrationGuardService } from "./server/service.mjs";

export const name = "dsh-migration-guard";

const API_PREFIX = "/dsh-migration-guard/api";

export function apply(ctx) {
  const service = createMigrationGuardService({ ctx });

  ctx.on?.("fs/write-intent", (payload) => {
    try {
      const target = payload?.path || payload?.filePath || "";
      const content = payload?.content || payload?.new_content || "";
      if (target && content) service.observeWriteIntent(target, content);
    } catch { /* ignore */ }
  });

  ctx.inject?.(["tools"], (toolCtx) => {
    const tools = toolCtx?.tools;
    if (!tools?.register) return;

    tools.register({
      name: "migration_guard_scan",
      description: "Scan .sql (Prisma/Drizzle/Knex/raw SQL) and Alembic .py migrations for table-locking CREATE INDEX without CONCURRENTLY, NOT NULL without DEFAULT, full-table ALTER TYPE, locking FKs without NOT VALID, destructive rolling-deploy DROP/RENAME, unbounded UPDATEs, and missing SET lock_timeout.",
      parameters: {
        type: "object",
        properties: { files: { type: "array", items: { type: "string" } } },
      },
      output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: String(value) }] },
      async execute(args = {}) {
        return JSON.stringify(service.scanWorkspace(args), null, 2);
      },
    });

    tools.register({
      name: "migration_guard_rewrite_sql",
      description: "Rewrite blocking DDL SQL statements into lock_timeout-guarded two-phase Expand-Contract SQL (CONCURRENTLY + NOT VALID / VALIDATE CONSTRAINT).",
      parameters: {
        type: "object",
        properties: { sql: { type: "string", description: "Unsafe SQL DDL statements to rewrite." } },
        required: ["sql"],
      },
      output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: String(value) }] },
      async execute(args = {}) {
        return JSON.stringify(service.rewriteSql(args.sql || ""), null, 2);
      },
    });
  });

  ctx.inject?.(["connection", "webServer"], (webCtx) => {
    const registerFn = () =>
      webCtx.webServer.register({
        kind: "prefix",
        path: API_PREFIX,
        auth: "required",
        handler: async (req, res, peer) => {
          const admission = ownerAdmission(webCtx.connection, req, peer);
          if (!admission.ok) { sendJson(res, admission.status, { ok: false, error: "unauthorized" }); return; }
          let url;
          try { url = new URL(req.url || "/", "http://localhost"); }
          catch { sendJson(res, 400, { ok: false, error: "invalid-url" }); return; }
          const route = url.pathname.slice(API_PREFIX.length) || "/";
          try { await service.handleHttp(req, res, { route, url, method: req.method || "GET" }); }
          catch (error) {
            ctx.logger?.warn?.(`[dsh-migration-guard] API error: ${String(error?.message || error)}`);
            sendJson(res, 500, { ok: false, error: "internal", message: String(error?.message || error) });
          }
        },
      });
    if (typeof webCtx.effect === "function") webCtx.effect(registerFn, "dsh-migration-guard: API routes");
    else registerFn();
  });
}

export default { name, apply };
