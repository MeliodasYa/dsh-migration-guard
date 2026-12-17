/**
 * Stateful migration audit & Expand-Contract rewrite service for dsh-migration-guard.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeMigrationText, isEligibleMigrationFile } from "./analyzer.mjs";
import { readJsonBody, sendJson } from "./auth.mjs";
import { rewriteToExpandContract } from "./rewriter.mjs";

export function getDefaultStorageDir() {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  const dir = path.join(dshHome, "dsh-migration-guard");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function walkMigrationFiles(rootDir, maxFiles = 300) {
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > 6 || out.length >= maxFiles) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".") || ["node_modules", "dist", "build", ".venv", "venv"].includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (isEligibleMigrationFile(full)) out.push(full);
    }
  };
  walk(rootDir, 0);
  return out;
}

export function createMigrationGuardService({ storageDir = getDefaultStorageDir(), defaultCwd = process.cwd() } = {}) {
  const reportPath = path.join(storageDir, "last-audit.json");
  const liveAlerts = [];

  function loadLastScan() {
    try { if (fs.existsSync(reportPath)) return JSON.parse(fs.readFileSync(reportPath, "utf8")); } catch { /* ignore */ }
    return null;
  }

  function observeWriteIntent(targetPath, content) {
    if (!targetPath || !content || !isEligibleMigrationFile(targetPath)) return [];
    const findings = analyzeMigrationText(content, targetPath);
    if (findings.length > 0) {
      liveAlerts.unshift({ timestamp: new Date().toISOString(), file: targetPath, count: findings.length, findings: findings.slice(0, 8) });
      if (liveAlerts.length > 20) liveAlerts.length = 20;
    }
    return findings;
  }

  function scanWorkspace({ cwd = defaultCwd, files = [] } = {}) {
    const targetRoot = path.resolve(defaultCwd, cwd);
    const targetFiles = Array.isArray(files) && files.length > 0
      ? files.map((f) => path.resolve(targetRoot, f)).filter((f) => fs.existsSync(f) && isEligibleMigrationFile(f))
      : walkMigrationFiles(targetRoot);

    const findings = [];
    for (const f of targetFiles) {
      try {
        const text = fs.readFileSync(f, "utf8");
        const rel = path.relative(targetRoot, f).replace(/\\/g, "/") || path.basename(f);
        findings.push(...analyzeMigrationText(text, rel));
      } catch { /* ignore */ }
    }

    const report = {
      ok: true,
      timestamp: new Date().toISOString(),
      cwd: targetRoot,
      filesScanned: targetFiles.length,
      totalFindings: findings.length,
      criticalCount: findings.filter((f) => f.severity === "CRITICAL").length,
      findings,
    };
    try { fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8"); } catch { /* ignore */ }
    return report;
  }

  async function handleHttp(req, res, { route, method }) {
    if (method === "GET" && route === "/state") {
      sendJson(res, 200, { ok: true, liveAlerts, lastScan: loadLastScan() });
      return;
    }
    if (method === "POST" && route === "/scan") {
      const body = await readJsonBody(req);
      sendJson(res, 200, scanWorkspace(body));
      return;
    }
    if (method === "POST" && route === "/rewrite") {
      const body = await readJsonBody(req);
      sendJson(res, 200, rewriteToExpandContract(body?.sql || ""));
      return;
    }
    sendJson(res, 404, { ok: false, error: "not-found" });
  }

  return { observeWriteIntent, scanWorkspace, rewriteSql: rewriteToExpandContract, handleHttp };
}
