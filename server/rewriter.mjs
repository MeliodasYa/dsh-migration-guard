/**
 * Expand-Contract SQL zero-downtime rewriter (zero dependencies).
 */

export function rewriteToExpandContract(rawSql) {
  const input = String(rawSql || "").trim();
  if (!input) return { ok: false, error: "SQL input is empty" };

  const phase1 = ["-- Phase 1 (Expand): Non-blocking / lock-timeout guarded", "SET lock_timeout = '3s';"];
  const phase2 = ["-- Phase 2 (Validate / Finalize after backfill): Run outside long transactions"];
  const transformed = [];

  const stmts = input.split(";").map((s) => s.trim()).filter(Boolean);
  for (const sql of stmts) {
    if (/^SET\s+(?:LOCAL\s+)?lock_timeout/i.test(sql)) continue;

    // 1. Non-concurrent CREATE INDEX -> CREATE INDEX CONCURRENTLY (autocommit friendly)
    if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(sql) && !/\bCONCURRENTLY\b/i.test(sql)) {
      const fixed = sql.replace(/^(CREATE\s+(?:UNIQUE\s+)?INDEX)\b/i, "$1 CONCURRENTLY");
      phase1.push(`${fixed};`);
      transformed.push("Added CONCURRENTLY to index creation");
      continue;
    }

    // 2. Locking FOREIGN KEY / CHECK -> NOT VALID + VALIDATE CONSTRAINT
    const fkM = sql.match(/^ALTER\s+TABLE\s+(\S+)\s+ADD\s+CONSTRAINT\s+(\S+)\s+((?:FOREIGN\s+KEY|CHECK)[\s\S]+)$/i);
    if (fkM && !/\bNOT\s+VALID\b/i.test(sql)) {
      const [, tbl, cname, rest] = fkM;
      phase1.push(`ALTER TABLE ${tbl} ADD CONSTRAINT ${cname} ${rest} NOT VALID;`);
      phase2.push(`ALTER TABLE ${tbl} VALIDATE CONSTRAINT ${cname};`);
      transformed.push(`Split constraint '${cname}' into NOT VALID + VALIDATE CONSTRAINT`);
      continue;
    }

    // 3. ADD COLUMN ... NOT NULL without DEFAULT -> Expand nullable + NOT VALID check + validate
    const notNullM = sql.match(/^ALTER\s+TABLE\s+(\S+)\s+ADD\s+(?:COLUMN\s+)?(\S+)\s+([\s\S]+?)\s+NOT\s+NULL\s*$/i);
    if (notNullM && !/\bDEFAULT\b/i.test(sql)) {
      const [, tbl, col, dtype] = notNullM;
      const chkName = `chk_${tbl.replace(/[^A-Za-z0-9_]/g, "_")}_${col}_not_null`;
      phase1.push(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${dtype};`);
      phase2.push(`-- After batch backfill of ${tbl}.${col}:`);
      phase2.push(`ALTER TABLE ${tbl} ADD CONSTRAINT ${chkName} CHECK (${col} IS NOT NULL) NOT VALID;`);
      phase2.push(`ALTER TABLE ${tbl} VALIDATE CONSTRAINT ${chkName};`);
      transformed.push(`Expanded NOT NULL column '${col}' into nullable + NOT VALID check + VALIDATE`);
      continue;
    }

    phase1.push(`${sql};`);
  }

  const outputSql = phase2.length > 1
    ? `${phase1.join("\n")}\n\n${phase2.join("\n")}\n`
    : `${phase1.join("\n")}\n`;

  return { ok: true, transformations: transformed, rewrittenSql: outputSql };
}
