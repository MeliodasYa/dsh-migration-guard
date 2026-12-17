import assert from "node:assert/strict";
import test from "node:test";
import { apply as applyPlugin } from "../index.mjs";
import { analyzeMigrationText } from "../server/analyzer.mjs";
import { rewriteToExpandContract } from "../server/rewriter.mjs";

test("Detects all 7 zero-downtime SQL migration defects and Alembic issues", () => {
  const unsafeSql = `
CREATE INDEX idx_orders_user ON orders(user_id);
ALTER TABLE orders ADD COLUMN tenant_id BIGINT NOT NULL;
ALTER TABLE orders ALTER COLUMN amount TYPE NUMERIC(19,4);
ALTER TABLE orders ADD CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE orders DROP COLUMN legacy_flag;
UPDATE orders SET status = 'ok';
`;
  const hits = analyzeMigrationText(unsafeSql, "migrations/002_unsafe.sql");
  const rules = new Set(hits.map((h) => h.ruleId));
  assert.ok(rules.has("NON_CONCURRENT_INDEX_LOCK"));
  assert.ok(rules.has("NOT_NULL_WITHOUT_SAFE_DEFAULT"));
  assert.ok(rules.has("FULL_TABLE_REWRITE_ALTER_TYPE"));
  assert.ok(rules.has("LOCKING_FOREIGN_KEY_OR_CHECK"));
  assert.ok(rules.has("ROLLING_DEPLOY_DROP_OR_RENAME"));
  assert.ok(rules.has("UNBOUNDED_BACKFILL_UPDATE"));
  assert.ok(rules.has("MISSING_LOCK_TIMEOUT_GUARD"));

  const pyHits = analyzeMigrationText("op.create_index('ix', 't', ['c'])\nop.add_column('t', sa.Column('x', sa.Int(), nullable=False))", "alembic/versions/01_rev.py");
  assert.ok(pyHits.some((h) => h.ruleId === "NON_CONCURRENT_INDEX_LOCK"));
  assert.ok(pyHits.some((h) => h.ruleId === "NOT_NULL_WITHOUT_SAFE_DEFAULT"));
});

test("Rewrites unsafe DDL into lock_timeout-guarded Expand-Contract SQL that passes re-audit", () => {
  const raw = `
CREATE INDEX idx_email ON users(email);
ALTER TABLE orders ADD CONSTRAINT fk_u FOREIGN KEY (user_id) REFERENCES users(id);
`;
  const rw = rewriteToExpandContract(raw);
  assert.equal(rw.ok, true);
  assert.ok(rw.rewrittenSql.includes("SET lock_timeout = '3s';"));
  assert.ok(rw.rewrittenSql.includes("CONCURRENTLY"));
  assert.ok(rw.rewrittenSql.includes("NOT VALID"));
  assert.ok(rw.rewrittenSql.includes("VALIDATE CONSTRAINT fk_u"));

  const recheck = analyzeMigrationText(rw.rewrittenSql, "migrations/003_safe.sql");
  assert.equal(recheck.length, 0);
});

test("Cordis plugin registration enforces ownerAdmission 403/200", async () => {
  const routes = []; const tools = [];
  applyPlugin({
    inject(deps, fn) {
      if (deps.includes("tools")) fn({ tools: { register: (t) => tools.push(t) } });
      if (deps.includes("webServer")) fn({ connection: { admit: () => ({ peer: { principal: { kind: "owner" } } }) }, webServer: { register: (r) => routes.push(r) } });
    },
  });
  assert.equal(tools.length, 2);
  assert.equal(routes.length, 1);

  let status = 0;
  const mockRes = { headersSent: false, writeHead(s) { status = s; }, end() {} };
  await routes[0].handler({ url: "/dsh-migration-guard/api/state", method: "GET" }, mockRes, { principal: { kind: "guest" } });
  assert.equal(status, 403);
  await routes[0].handler({ url: "/dsh-migration-guard/api/state", method: "GET" }, mockRes, { principal: { kind: "owner" } });
  assert.equal(status, 200);
});
