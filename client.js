/**
 * dsh-migration-guard — Browser UI (Apple HIG Zero-Downtime Migration Workbench, zero external deps).
 */
window.__ModuleLoader__.load({
  id: "dsh-migration-guard",
  factory: (require) => {
    const React = require("react");
    const { useState, useEffect, useCallback } = React;
    const h = React.createElement;

    const PANEL_ID = "dsh-migration-guard-panel";
    const SIDE_ID = "dsh-migration-guard-side";
    const API_BASE = "/dsh-migration-guard/api";
    const STYLE_ID = "dsh-migration-guard-style";

    const I18N = {
      en: {
        title: "Migration Guard",
        subtitle: "Zero-Downtime DDL · CONCURRENTLY · NOT VALID · Rolling-Deploy Safety & Rewriter",
        findingsTab: "Lock Risks",
        rewriteTab: "Expand-Contract Rewriter",
        filesScanned: "Migrations",
        hits: "Lock Hazards",
        critical: "Critical",
        liveAlerts: "Live Alerts",
        scanBtn: "Audit Migrations",
        scanning: "Auditing...",
        rewriteBtn: "Rewrite to Expand-Contract",
        noScan: "Click Audit Migrations to detect table-locking indexes, NOT NULL additions, and rolling-deploy breaks.",
        cleanMsg: "All SQL and Alembic migrations follow zero-downtime locking practices.",
      },
      zh: {
        title: "Migration Guard 零停机迁移盾",
        subtitle: "无锁 CONCURRENTLY 索引 · NOT VALID 外键 · 滚动发布兼容与 Expand-Contract 改写",
        findingsTab: "锁表风险",
        rewriteTab: "零停机改写",
        filesScanned: "已审迁移文件",
        hits: "锁表/事故隐患",
        critical: "高危",
        liveAlerts: "写入告警",
        scanBtn: "审计数据库迁移",
        scanning: "审计中...",
        rewriteBtn: "转为两阶段无锁 SQL",
        noScan: "点击「审计数据库迁移」，拦住未加 CONCURRENTLY 的索引锁表、无默认值 NOT NULL 与缺 lock_timeout。",
        cleanMsg: "迁移脚本全部符合零停机安全规范，未发现高危锁表或滚动发布破坏项。",
      },
    };

    const CSS = `
.mg-root {
  --mg-bg: #f5f5f7; --mg-surface: #ffffff; --mg-glass: rgba(255,255,255,0.78);
  --mg-fill: rgba(118,118,128,0.12); --mg-border: rgba(60,60,67,0.12);
  --mg-text: #1d1d1f; --mg-text-2: rgba(29,29,31,0.68);
  --mg-blue: #0071e3; --mg-green: #248a3d; --mg-red: #d70015; --mg-red-tint: rgba(255,59,48,0.14);
  --mg-font: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", sans-serif;
  --mg-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-family: var(--mg-font); color: var(--mg-text); background: var(--mg-bg);
  height: 100%; display: flex; flex-direction: column; overflow: hidden; -webkit-font-smoothing: antialiased;
}
html.dark .mg-root, [data-theme="dark"] .mg-root, [data-color-mode="dark"] .mg-root {
  --mg-bg: #000000; --mg-surface: #1c1c1e; --mg-glass: rgba(28,28,30,0.78);
  --mg-fill: rgba(118,118,128,0.24); --mg-border: rgba(255,255,255,0.12);
  --mg-text: #f5f5f7; --mg-text-2: rgba(245,245,247,0.70);
  --mg-blue: #0a84ff; --mg-green: #30d158; --mg-red: #ff453a; --mg-red-tint: rgba(255,69,58,0.18);
}
@media (prefers-color-scheme: dark) {
  .mg-root {
    --mg-bg: #000000; --mg-surface: #1c1c1e; --mg-glass: rgba(28,28,30,0.78);
    --mg-fill: rgba(118,118,128,0.24); --mg-border: rgba(255,255,255,0.12);
    --mg-text: #f5f5f7; --mg-text-2: rgba(245,245,247,0.70);
    --mg-blue: #0a84ff; --mg-green: #30d158; --mg-red: #ff453a; --mg-red-tint: rgba(255,69,58,0.18);
  }
}
.mg-num { font-variant-numeric: tabular-nums; }
.mg-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: var(--mg-glass); backdrop-filter: blur(20px) saturate(180%); border-bottom: 1px solid var(--mg-border); flex-wrap: wrap; }
.mg-seg { display: inline-flex; padding: 2px; gap: 2px; background: var(--mg-fill); border-radius: 10px; }
.mg-seg button { border: 0; background: transparent; color: var(--mg-text-2); font-size: 12px; font-weight: 500; padding: 4px 10px; border-radius: 8px; cursor: pointer; }
.mg-seg button[aria-selected="true"] { background: var(--mg-surface); color: var(--mg-text); box-shadow: 0 1px 3px rgba(0,0,0,0.12); }
.mg-btn { border: 0; border-radius: 9999px; font-size: 12px; font-weight: 500; padding: 6px 13px; cursor: pointer; background: var(--mg-fill); color: var(--mg-text); }
.mg-btn-primary { background: var(--mg-blue); color: #fff; }
.mg-body { flex: 1; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.mg-bento { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 10px; }
.mg-card { background: var(--mg-surface); border: 1px solid var(--mg-border); border-radius: 14px; padding: 13px 15px; }
.mg-kpi-label { font-size: 11px; color: var(--mg-text-2); font-weight: 500; }
.mg-kpi-val { font-size: 21px; font-weight: 600; letter-spacing: -0.025em; margin-top: 3px; }
.mg-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 9999px; font-size: 11px; font-weight: 600; border: 1px solid var(--mg-border); background: var(--mg-fill); cursor: pointer; }
.mg-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600; }
.mg-area { width: 100%; min-height: 110px; box-sizing: border-box; background: var(--mg-fill); border: 1px solid transparent; border-radius: 10px; padding: 9px 11px; color: var(--mg-text); font-family: var(--mg-mono); font-size: 12px; outline: none; resize: vertical; }
`;

    function ensureStyle() {
      if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
      const el = document.createElement("style"); el.id = STYLE_ID; el.textContent = CSS; document.head.appendChild(el);
    }

    function DatabaseLockIcon({ size = 18 }) {
      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" },
        h("ellipse", { cx: 12, cy: 6, rx: 7, ry: 3 }),
        h("path", { d: "M5 6v12c0 1.66 3.13 3 7 3s7-1.34 7-3V6" }),
        h("path", { d: "M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" })
      );
    }

    async function apiFetch(route, opts = {}) {
      const res = await fetch(`${API_BASE}${route}`, { headers: { "Content-Type": "application/json", ...(opts.headers || {}) }, ...opts });
      return res.json();
    }

    class ErrorBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null }; }
      static getDerivedStateFromError(error) { return { error }; }
      render() {
        if (this.state.error) return h("div", { className: "mg-root", style: { padding: 16 } }, String(this.state.error.message || this.state.error));
        return this.props.children;
      }
    }

    function MigrationGuardPanel({ defaultLang = "zh" }) {
      const [lang, setLang] = useState(defaultLang);
      const t = I18N[lang] || I18N.en;
      const [tab, setTab] = useState("findings");
      const [state, setState] = useState(null);
      const [scan, setScan] = useState(null);
      const [sqlIn, setSqlIn] = useState("CREATE INDEX idx_orders_user ON orders(user_id);");
      const [rwRes, setRwRes] = useState(null);
      const [busy, setBusy] = useState(false);

      useEffect(() => { ensureStyle(); }, []);
      const refresh = useCallback(async () => {
        try { const res = await apiFetch("/state"); if (res?.ok) { setState(res); if (res.lastScan) setScan(res.lastScan); } } catch {}
      }, []);
      useEffect(() => { refresh(); }, [refresh]);

      async function runScan() {
        setBusy(true);
        try { const res = await apiFetch("/scan", { method: "POST", body: JSON.stringify({}) }); if (res?.ok) setScan(res); } finally { setBusy(false); }
      }
      async function runRewrite() {
        setBusy(true);
        try { const res = await apiFetch("/rewrite", { method: "POST", body: JSON.stringify({ sql: sqlIn }) }); setRwRes(res); } finally { setBusy(false); }
      }

      return h("div", { className: "mg-root" },
        h("div", { className: "mg-bar" },
          h("div", { style: { display: "flex", alignItems: "center", gap: 10 } },
            h(DatabaseLockIcon, { size: 19 }),
            h("div", null,
              h("div", { style: { fontSize: 14, fontWeight: 600, letterSpacing: "-0.02em" } }, t.title),
              h("div", { style: { fontSize: 11, color: "var(--mg-text-2)" } }, t.subtitle)
            )
          ),
          h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
            h("div", { className: "mg-seg" },
              h("button", { "aria-selected": tab === "findings", onClick: () => setTab("findings") }, t.findingsTab),
              h("button", { "aria-selected": tab === "rewrite", onClick: () => setTab("rewrite") }, t.rewriteTab)
            ),
            h("button", { className: "mg-btn", onClick: () => setLang(lang === "zh" ? "en" : "zh") }, lang === "zh" ? "EN" : "中文"),
            h("button", { className: "mg-btn mg-btn-primary", disabled: busy, onClick: runScan }, busy ? t.scanning : t.scanBtn)
          )
        ),
        h("div", { className: "mg-body" },
          h("div", { className: "mg-bento mg-num" },
            h("div", { className: "mg-card" }, h("div", { className: "mg-kpi-label" }, t.filesScanned), h("div", { className: "mg-kpi-val" }, scan?.filesScanned ?? 0)),
            h("div", { className: "mg-card" }, h("div", { className: "mg-kpi-label" }, t.hits), h("div", { className: "mg-kpi-val", style: { color: (scan?.totalFindings || 0) > 0 ? "var(--mg-red)" : "var(--mg-green)" } }, scan?.totalFindings ?? 0)),
            h("div", { className: "mg-card" }, h("div", { className: "mg-kpi-label" }, t.critical), h("div", { className: "mg-kpi-val", style: { color: (scan?.criticalCount || 0) > 0 ? "var(--mg-red)" : "var(--mg-text)" } }, scan?.criticalCount ?? 0)),
            h("div", { className: "mg-card" }, h("div", { className: "mg-kpi-label" }, t.liveAlerts), h("div", { className: "mg-kpi-val" }, state?.liveAlerts?.length ?? 0))
          ),
          tab === "findings" && (!scan
            ? h("div", { className: "mg-card", style: { color: "var(--mg-text-2)", fontSize: 13 } }, t.noScan)
            : scan.totalFindings === 0
              ? h("div", { className: "mg-card", style: { color: "var(--mg-green)", fontSize: 13, fontWeight: 500 } }, t.cleanMsg)
              : h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
                  ...scan.findings.slice(0, 60).map((f, idx) =>
                    h("div", { key: idx, className: "mg-card" },
                      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 } },
                        h("span", { style: { fontFamily: "var(--mg-mono)", fontWeight: 600, fontSize: 12.5 } }, `${f.file}:${f.line}`),
                        h("span", { className: "mg-badge", style: { background: "var(--mg-red-tint)", color: "var(--mg-red)" } }, `${f.severity} · ${f.ruleId}`)
                      ),
                      h("div", { style: { fontSize: 12, color: "var(--mg-text-2)", marginTop: 4 } }, f.message),
                      h("div", { style: { fontSize: 11.5, color: "var(--mg-green)", marginTop: 4 } }, f.fixHint)
                    )
                  )
                )
          ),
          tab === "rewrite" && h("div", { className: "mg-card", style: { display: "flex", flexDirection: "column", gap: 10 } },
            h("textarea", { className: "mg-area", value: sqlIn, onChange: (e) => setSqlIn(e.target.value) }),
            h("div", null, h("button", { className: "mg-btn mg-btn-primary", disabled: busy, onClick: runRewrite }, t.rewriteBtn)),
            rwRes && h("pre", { style: { fontFamily: "var(--mg-mono)", fontSize: 11.5, background: "var(--mg-fill)", padding: "8px 10px", borderRadius: 10, margin: 0, overflowX: "auto" } }, rwRes.rewrittenSql || JSON.stringify(rwRes, null, 2))
          )
        )
      );
    }

    function HeaderPill({ onClick }) {
      const [scan, setScan] = useState(null);
      useEffect(() => {
        ensureStyle(); let active = true;
        const load = async () => { try { const res = await apiFetch("/state"); if (active && res?.ok) setScan(res.lastScan); } catch {} };
        load(); const timer = setInterval(load, 15000); return () => { active = false; clearInterval(timer); };
      }, []);
      const cnt = scan?.totalFindings ?? 0;
      const dot = !scan ? "#8e8e93" : cnt > 0 ? "#ff3b30" : "#34c759";
      return h("button", { className: "mg-pill hg-num", onClick, title: "Open Migration Guard" },
        h("span", { style: { width: 7, height: 7, borderRadius: "50%", background: dot, display: "inline-block" } }),
        h("span", null, scan ? `DDL · ${cnt} locks` : "DDL · Ready")
      );
    }

    function apply(ctx) {
      const lang = String(ctx?.locale?.current || (typeof navigator !== "undefined" ? navigator.language : "zh")).toLowerCase().startsWith("zh") ? "zh" : "en";
      const wrap = () => () => h(ErrorBoundary, null, h(MigrationGuardPanel, { defaultLang: lang }));
      try {
        ctx.slots?.inject?.("main", function* () { yield ctx.slots.register({ name: "main", key: PANEL_ID }, wrap()); });
        ctx.slots?.inject?.("sidebar.panellist", () => ctx.slots.register({ name: "sidebar.panellist", id: PANEL_ID, order: 62, label: () => "Migration Guard" }, () => h(DatabaseLockIcon, { size: 18 })));
      } catch {}
      try {
        ctx.effect?.(() => ctx.sidebarRightTabs?.register?.({
          id: SIDE_ID, kind: SIDE_ID, priority: "extension", title: () => "Migration Guard",
          guide: [{ id: "migrationguard", order: 52, title: () => "Migration Guard", description: () => "Zero-Downtime DDL & Expand-Contract Rewriter" }],
        }), "dsh-migration-guard: side tab");
        ctx.slots?.inject?.("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: SIDE_ID }, wrap()));
        ctx.slots?.inject?.("conversation.session.header.utilities", () => ctx.slots.register({ name: "conversation.session.header.utilities", id: "dsh-migration-guard-hdr", order: 34 }, () =>
          h(HeaderPill, { onClick: () => ctx.sidebarRight?.open?.({ kind: SIDE_ID }) || ctx.layout?.openPanel?.(PANEL_ID) })
        ));
      } catch {}
    }

    return { apply, inject: ["slots", "locale", "sidebarRightTabs", "sidebarRight", "layout"] };
  },
});
