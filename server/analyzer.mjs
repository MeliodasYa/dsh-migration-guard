/**
 * Zero-downtime SQL & Alembic migration analyzer (zero external dependencies).
 */
import path from "node:path";

export function isEligibleMigrationFile(filePath) {
  const norm = String(filePath || "").replace(/\\/g, "/").toLowerCase();
  if (norm.endsWith(".sql")) return true;
  if (norm.endsWith(".py") && (norm.includes("migration") || norm.includes("alembic") || norm.includes("versions/"))) return true;
  return false;
}

function splitSqlStatementsWithLines(rawSql) {
  const lines = String(rawSql || "").split(/\r?\n/);
  const stmts = [];
  let buf = "";
  let startLine = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/--.*$/, "");
    if (!buf.trim() && !line.trim()) continue;
    if (!buf.trim()) startLine = i + 1;
    buf += `${line}\n`;
    if (line.includes(";")) {
      const parts = buf.split(";");
      for (let j = 0; j < parts.length - 1; j += 1) {
        const text = parts[j].trim();
        if (text) stmts.push({ text, line: startLine });
        startLine = i + 1;
      }
      buf = parts[parts.length - 1];
    }
  }
  if (buf.trim()) stmts.push({ text: buf.trim(), line: startLine });
  return stmts;
}

export function analyzeMigrationText(rawText, fileLabel = "migrations/001_init.sql") {
  const text = String(rawText || "");
  const isPython = fileLabel.toLowerCase().endsWith(".py");
  const findings = [];
  const allowDestructive = /--\s*migration-guard:allow-destructive|#\s*migration-guard:allow-destructive/i.test(text);

  const pushFinding = ({ ruleId, severity, line, snippet, message, fixHint }) => {
    findings.push({
      ruleId,
      severity,
      file: fileLabel,
      line,
      snippet: String(snippet || "").replace(/\s+/g, " ").trim().slice(0, 140),
      message,
      fixHint,
    });
  };

  if (isPython) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineNum = i + 1;
      const line = lines[i];
      if (/op\.create_index\s*\(/.test(line) && !/postgresql_concurrently\s*=\s*True/i.test(line)) {
        pushFinding({
          ruleId: "NON_CONCURRENT_INDEX_LOCK",
          severity: "CRITICAL",
          line: lineNum,
          snippet: line,
          message: "Alembic op.create_index() missing postgresql_concurrently=True acquires write-blocking table lock.",
          fixHint: "Add `postgresql_concurrently=True` inside `with op.get_context().autocommit_block():`.",
        });
      }
      if (/op\.add_column\s*\(/.test(line) && /nullable\s*=\s*False/i.test(line) && !/server_default\s*=/.test(line)) {
        pushFinding({
          ruleId: "NOT_NULL_WITHOUT_SAFE_DEFAULT",
          severity: "CRITICAL",
          line: lineNum,
          snippet: line,
          message: "op.add_column(..., nullable=False) without server_default fails on non-empty tables.",
          fixHint: "Add column nullable=True first, backfill rows, then enforce NOT NULL via NOT VALID check constraint.",
        });
      }
      if (!allowDestructive && /op\.(?:drop_column|drop_table|alter_column.*new_column_name)\s*\(/.test(line)) {
        pushFinding({
          ruleId: "ROLLING_DEPLOY_DROP_OR_RENAME",
          severity: "HIGH",
          line: lineNum,
          snippet: line,
          message: "Destructive Alembic drop/rename breaks running pods during zero-downtime rolling deploys.",
          fixHint: "Use Expand-Contract: stop reading/writing the column in app code before dropping in a follow-up migration.",
        });
      }
    }
    return findings;
  }

  const stmts = splitSqlStatementsWithLines(text);
  const hasLockTimeout = /\bSET\s+(?:LOCAL\s+)?lock_timeout\b/i.test(text);
  const hasExplicitTx = stmts.some((s) => /^(?:BEGIN|START\s+TRANSACTION)\b/i.test(s.text));
  let firstDdlLine = null;

  for (const s of stmts) {
    const sql = s.text;
    const isDdl = /^\s*(?:CREATE|ALTER|DROP|TRUNCATE)\b/i.test(sql);
    if (isDdl && firstDdlLine === null) firstDdlLine = s.line;

    // 1. CREATE / DROP INDEX without CONCURRENTLY, or CONCURRENTLY inside BEGIN tx
    if (/^\s*(?:CREATE\s+(?:UNIQUE\s+)?INDEX|DROP\s+INDEX)\b/i.test(sql)) {
      if (!/\bCONCURRENTLY\b/i.test(sql)) {
        pushFinding({
          ruleId: "NON_CONCURRENT_INDEX_LOCK",
          severity: "CRITICAL",
          line: s.line,
          snippet: sql,
          message: "Index creation/drop without CONCURRENTLY blocks all table writes/reads until completion.",
          fixHint: "Use `CREATE INDEX CONCURRENTLY ...` (outside explicit BEGIN/COMMIT blocks).",
        });
      } else if (hasExplicitTx) {
        pushFinding({
          ruleId: "NON_CONCURRENT_INDEX_LOCK",
          severity: "CRITICAL",
          line: s.line,
          snippet: sql,
          message: "CONCURRENTLY cannot run inside an explicit BEGIN...COMMIT transaction block (fails at runtime).",
          fixHint: "Move `CREATE INDEX CONCURRENTLY` to an autocommit migration without BEGIN/COMMIT.",
        });
      }
    }

    // 2. ALTER TABLE ... ADD COLUMN ... NOT NULL without DEFAULT
    if (/\bALTER\s+TABLE\b/i.test(sql) && /\bADD\s+(?:COLUMN\s+)?/i.test(sql) && /\bNOT\s+NULL\b/i.test(sql) && !/\bDEFAULT\b/i.test(sql)) {
      pushFinding({
        ruleId: "NOT_NULL_WITHOUT_SAFE_DEFAULT",
        severity: "CRITICAL",
        line: s.line,
        snippet: sql,
        message: "Adding a NOT NULL column without DEFAULT immediately fails on non-empty production tables or locks.",
        fixHint: "Add column nullable -> backfill in batches -> ADD CHECK (col IS NOT NULL) NOT VALID -> VALIDATE CONSTRAINT.",
      });
    }

    // 3. ALTER COLUMN TYPE / MODIFY COLUMN full table rewrite
    if (/\bALTER\s+TABLE\b/i.test(sql) && /\b(?:ALTER\s+COLUMN\s+\S+\s+(?:SET\s+DATA\s+)?TYPE|MODIFY\s+COLUMN)\b/i.test(sql)) {
      pushFinding({
        ruleId: "FULL_TABLE_REWRITE_ALTER_TYPE",
        severity: "HIGH",
        line: s.line,
        snippet: sql,
        message: "Altering column data type acquires ACCESS EXCLUSIVE lock and rewrites the entire heap table.",
        fixHint: "Expand with a new column + dual-write trigger/app backfill, then swap.",
      });
    }

    // 4. ADD CONSTRAINT FOREIGN KEY / CHECK without NOT VALID
    if (/\bALTER\s+TABLE\b/i.test(sql) && /\bADD\s+CONSTRAINT\b/i.test(sql) && /\b(?:FOREIGN\s+KEY|CHECK)\b/i.test(sql) && !/\bNOT\s+VALID\b/i.test(sql)) {
      pushFinding({
        ruleId: "LOCKING_FOREIGN_KEY_OR_CHECK",
        severity: "HIGH",
        line: s.line,
        snippet: sql,
        message: "Adding validated FOREIGN KEY or CHECK constraint scans the entire table under SHARE/ACCESS EXCLUSIVE locks.",
        fixHint: "Append `NOT VALID` first, then run `ALTER TABLE ... VALIDATE CONSTRAINT ...;` (uses non-blocking SHARE UPDATE EXCLUSIVE).",
      });
    }

    // 5. Destructive DROP / RENAME during rolling deploy
    if (!allowDestructive && (/\bDROP\s+(?:COLUMN|TABLE)\b/i.test(sql) || /\bRENAME\s+(?:COLUMN|TO)\b/i.test(sql))) {
      pushFinding({
        ruleId: "ROLLING_DEPLOY_DROP_OR_RENAME",
        severity: "HIGH",
        line: s.line,
        snippet: sql,
        message: "Single-step DROP/RENAME breaks in-flight queries from previous-version containers during rolling deployment.",
        fixHint: "Retire references first, then apply destructive contract migration (annotate `-- migration-guard:allow-destructive` once safe).",
      });
    }

    // 6. Unbounded backfill UPDATE without WHERE batching
    if (/^\s*UPDATE\s+[A-Za-z0-9_."]+\s+SET\b/i.test(sql) && !/\bWHERE\b/i.test(sql)) {
      pushFinding({
        ruleId: "UNBOUNDED_BACKFILL_UPDATE",
        severity: "MEDIUM",
        line: s.line,
        snippet: sql,
        message: "Full-table UPDATE without WHERE generates dead tuples, lock contention, and replication lag.",
        fixHint: "Chunk backfills with `WHERE id BETWEEN ... AND ...` across separate transactions.",
      });
    }
  }

  // 7. DDL migration missing SET lock_timeout guard
  if (firstDdlLine !== null && !hasLockTimeout) {
    pushFinding({
      ruleId: "MISSING_LOCK_TIMEOUT_GUARD",
      severity: "MEDIUM",
      line: firstDdlLine,
      snippet: "DDL statements without SET lock_timeout",
      message: "DDL migration omits `SET lock_timeout`: a stalled lock queue will pile up and block all normal SELECT/INSERT traffic.",
      fixHint: "Add `SET lock_timeout = '3s';` at the top of the migration.",
    });
  }

  return findings;
}
